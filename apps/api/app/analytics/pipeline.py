"""End-to-end analysis pipeline: load -> train -> classify incidents -> KPI."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Literal

import pandas as pd

from ..settings import settings
from .csv_load import load_dataset
from .incidents import IncidentSegment, build_incidents
from .kpi import KPIResult, compute_kpi
from .model import ModelMetrics, train_and_predict

DatasetName = Literal["ovrednoteni_podatki", "vsi_podatki"]

_RESULT_FILE = "result.json"
_READINGS_FILE = "readings.json"


@dataclass
class AnalysisResult:
    dataset: DatasetName
    kpi: KPIResult
    model_metrics: ModelMetrics
    incidents: list[IncidentSegment]
    message: str
    readings_df: pd.DataFrame = field(default_factory=pd.DataFrame)


_cache: AnalysisResult | None = None


def get_cached() -> AnalysisResult | None:
    global _cache
    if _cache is None:
        _cache = load_from_disk()
    return _cache


def set_cached(result: AnalysisResult | None) -> None:
    global _cache
    _cache = result


def save_to_disk(result: AnalysisResult) -> None:
    """Persist an AnalysisResult to settings.cache_dir as JSON files."""
    cache_dir: Path = settings.cache_dir
    cache_dir.mkdir(parents=True, exist_ok=True)

    incidents_data = [
        {
            "meter_id": inc.meter_id,
            "start_ts": inc.start_ts.isoformat(),
            "end_ts": inc.end_ts.isoformat(),
            "duration_hours": inc.duration_hours,
            "max_confidence": inc.max_confidence,
            "kind": inc.kind,
            "peak_grid_fraction": inc.peak_grid_fraction,
        }
        for inc in result.incidents
    ]

    meta = {
        "dataset": result.dataset,
        "message": result.message,
        "kpi": {
            "saidi_hours": result.kpi.saidi_hours,
            "saifi": result.kpi.saifi,
            "n_meters": result.kpi.n_meters,
            "n_incidents_total": result.kpi.n_incidents_total,
            "n_outage_events": result.kpi.n_outage_events,
            "n_comms_events": result.kpi.n_comms_events,
            "n_other_events": result.kpi.n_other_events,
            "n_dead_meter_events": result.kpi.n_dead_meter_events,
        },
        "model_metrics": {
            "accuracy": result.model_metrics.accuracy,
            "f1_anomaly": result.model_metrics.f1_anomaly,
            "precision_anomaly": result.model_metrics.precision_anomaly,
            "recall_anomaly": result.model_metrics.recall_anomaly,
        },
        "incidents": incidents_data,
    }

    (cache_dir / _RESULT_FILE).write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    result.readings_df.to_json(
        cache_dir / _READINGS_FILE,
        orient="records",
        date_format="iso",
        force_ascii=False,
    )
    export_df = result.readings_df.sort_values(["meter_id", "ts"]).copy()
    export_df["time"] = pd.to_datetime(export_df["ts"]).dt.strftime("%d.%m %H:%M")
    export_df["anomaly"] = pd.to_numeric(export_df["anomaly"]).fillna(0).astype(int)
    export_df[["meter_id", "time", "value", "anomaly"]].to_csv(
        cache_dir / f"predictions_{result.dataset}_no_header.csv",
        index=False,
        header=False,
    )
    print(f"[cache] Saved to {cache_dir}")


def load_from_disk() -> AnalysisResult | None:
    """Load a previously saved AnalysisResult from settings.cache_dir."""
    cache_dir: Path = settings.cache_dir
    result_path = cache_dir / _RESULT_FILE
    readings_path = cache_dir / _READINGS_FILE

    if not result_path.exists() or not readings_path.exists():
        return None

    try:
        meta = json.loads(result_path.read_text(encoding="utf-8"))

        kpi = KPIResult(
            saidi_hours=meta["kpi"]["saidi_hours"],
            saifi=meta["kpi"]["saifi"],
            n_meters=meta["kpi"]["n_meters"],
            n_incidents_total=meta["kpi"]["n_incidents_total"],
            n_outage_events=meta["kpi"]["n_outage_events"],
            n_comms_events=meta["kpi"]["n_comms_events"],
            n_other_events=meta["kpi"]["n_other_events"],
            n_dead_meter_events=meta["kpi"].get("n_dead_meter_events", 0),
        )
        model_metrics = ModelMetrics(**meta["model_metrics"])

        incidents = [
            IncidentSegment(
                meter_id=inc["meter_id"],
                start_ts=datetime.fromisoformat(inc["start_ts"]),
                end_ts=datetime.fromisoformat(inc["end_ts"]),
                duration_hours=inc["duration_hours"],
                max_confidence=inc["max_confidence"],
                kind=inc["kind"],
                peak_grid_fraction=inc["peak_grid_fraction"],
            )
            for inc in meta["incidents"]
        ]

        readings_df = pd.read_json(readings_path, orient="records")
        if not readings_df.empty and "ts" in readings_df.columns:
            readings_df["ts"] = pd.to_datetime(readings_df["ts"])
        if not readings_df.empty and "meter_id" in readings_df.columns:
            readings_df["meter_id"] = readings_df["meter_id"].astype(str)

        print(f"[cache] Loaded from {cache_dir}")
        return AnalysisResult(
            dataset=meta["dataset"],
            kpi=kpi,
            model_metrics=model_metrics,
            incidents=incidents,
            message=meta["message"],
            readings_df=readings_df,
        )
    except Exception as exc:
        print(f"[cache] Failed to load from disk: {exc}")
        return None


def run_full_analysis(dataset: DatasetName) -> AnalysisResult:
    existing = get_cached()
    if existing and existing.dataset == dataset:
        return existing

    root = settings.podatki_root
    year = settings.data_year

    print("[pipeline] Loading labelled training data")
    train_df = load_dataset(root / "ovrednoteni_podatki", year)
    train_df = train_df[train_df["label"].notna()].copy()
    train_df["label"] = train_df["label"].astype(int)
    train_df = train_df.sort_values(["meter_id", "ts"]).reset_index(drop=True)

    print(f"[pipeline] Loading target dataset: {dataset}")
    target_df = load_dataset(root / dataset, year)
    target_df = target_df.sort_values(["meter_id", "ts"]).reset_index(drop=True)
    n_meters = target_df["meter_id"].nunique()

    print("[pipeline] Training RandomForest and generating predictions")
    if dataset == "ovrednoteni_podatki":
        _, _, metrics = train_and_predict(train_df, train_df)
        predictions = train_df["label"].to_numpy(copy=True)
        probabilities = train_df["label"].astype(float).to_numpy(copy=True)
        inc_df = train_df[["meter_id", "ts", "value", "label"]].copy()
    else:
        predictions, probabilities, metrics = train_and_predict(train_df, target_df)
        inc_df = target_df[["meter_id", "ts", "value"]].copy()

    print("[pipeline] Classifying incidents and computing KPI")
    incidents, readings_df = build_incidents(inc_df, predictions, probabilities)
    kpi = compute_kpi(incidents, n_meters)

    msg = (
        f"Analiza koncana: {n_meters} merilnikov, "
        f"{len(incidents)} dogodkov, "
        f"SAIDI = {kpi.saidi_hours:.2f} h, SAIFI = {kpi.saifi:.2f}. "
        f"Natancnost modela (CV): {metrics.accuracy:.1%}, "
        f"F1 (anomalija): {metrics.f1_anomaly:.1%}."
    )

    result = AnalysisResult(
        dataset=dataset,
        kpi=kpi,
        model_metrics=metrics,
        incidents=incidents,
        message=msg,
        readings_df=readings_df,
    )
    set_cached(result)
    return result
