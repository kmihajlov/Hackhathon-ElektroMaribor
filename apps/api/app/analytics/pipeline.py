"""End-to-end analysis pipeline: load → features → train → predict → incidents → KPI."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

import pandas as pd

from ..settings import settings
from .csv_load import load_dataset
from .incidents import IncidentSegment, build_incidents
from .kpi import KPIResult, compute_kpi
from .model import ModelMetrics, train_and_predict

DatasetName = Literal["ovrednoteni_podatki", "vsi_podatki"]


@dataclass
class AnalysisResult:
    dataset: DatasetName
    kpi: KPIResult
    model_metrics: ModelMetrics
    incidents: list[IncidentSegment]
    message: str
    readings_df: pd.DataFrame = field(default_factory=pd.DataFrame)


# ---- in-memory cache (single-user hackathon app) ----
_cache: AnalysisResult | None = None


def get_cached() -> AnalysisResult | None:
    return _cache


def set_cached(result: AnalysisResult | None) -> None:
    global _cache
    _cache = result


def run_full_analysis(dataset: DatasetName) -> AnalysisResult:
    existing = get_cached()
    if existing and existing.dataset == dataset:
        return existing

    root = settings.podatki_root
    year = settings.data_year

    # 1. Load labelled training data
    train_df = load_dataset(root / "ovrednoteni_podatki", year)
    train_df = train_df[train_df["label"].notna()].copy()
    train_df["label"] = train_df["label"].astype(int)

    # 2. Load target data
    target_df = load_dataset(root / dataset, year)
    n_meters = target_df["meter_id"].nunique()

    # 3. Train model (CV on labelled data) + predict
    if dataset == "ovrednoteni_podatki":
        # Report CV accuracy but use ground-truth labels for incidents
        predictions, probabilities, metrics = train_and_predict(train_df, train_df)
        predictions = train_df["label"].values.copy()
        probabilities = train_df["label"].values.astype(float)
        inc_df = train_df
    else:
        predictions, probabilities, metrics = train_and_predict(train_df, target_df)
        inc_df = target_df

    # 4. Build incident segments + classify
    incidents = build_incidents(
        inc_df,
        predictions,
        probabilities,
        grid_threshold=settings.grid_outage_min_fraction,
    )

    # 4b. Tag each row with its incident kind for per-meter detail endpoint
    inc_df = inc_df.copy()
    inc_df["anomaly"] = predictions.astype(int)
    inc_df["confidence"] = probabilities

    # build a lookup: (meter_id, ts) → incident kind
    kind_map: dict[tuple, str] = {}
    for seg in incidents:
        cur = seg.start_ts
        from datetime import timedelta
        while cur <= seg.end_ts:
            kind_map[(seg.meter_id, pd.Timestamp(cur))] = seg.kind
            cur += timedelta(hours=1)

    inc_df["kind"] = inc_df.apply(
        lambda r: kind_map.get((str(r["meter_id"]), r["ts"]), "normal"), axis=1
    )

    # 5. KPI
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
        readings_df=inc_df,
    )
    set_cached(result)
    return result
