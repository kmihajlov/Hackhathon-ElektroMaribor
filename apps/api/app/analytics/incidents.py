"""Build incident segments from per-row predictions and classify them."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

MIN_NETWORK_OUTAGE_HOURS = 1
MAX_NETWORK_OUTAGE_HOURS = 24
MIN_NETWORK_OUTAGE_METERS_FLOOR = 3
MIN_NETWORK_OUTAGE_SHARE = 0.05
OUTAGE_RELATIVE_THRESHOLD = 0.20
OUTAGE_ABSOLUTE_NEAR_ZERO = 1.0

MIN_COMM_FLAT_HOURS = 4
MIN_INACTIVE_ZERO_HOURS = 24 * 7


@dataclass
class IncidentSegment:
    meter_id: str
    start_ts: datetime
    end_ts: datetime
    duration_hours: int
    max_confidence: float
    kind: str  # "outage" | "comms" | "other" | "dead_meter"
    peak_grid_fraction: float


def _append_segments(
    work: pd.DataFrame,
    selection_mask: pd.Series,
    kind: str,
    incidents: list[IncidentSegment],
    peak_grid_fraction: float = 0.0,
) -> None:
    if not selection_mask.any():
        return
    work.loc[selection_mask, "kind"] = kind
    work.loc[selection_mask, "anomaly"] = 1

    selected = work.loc[selection_mask].copy()
    for meter_id, meter_df in selected.groupby("meter_id", sort=False):
        meter_df = meter_df.sort_values("ts")
        groups = meter_df["ts"].diff().ne(pd.Timedelta(hours=1)).cumsum()
        for _, seg_df in meter_df.groupby(groups, sort=False):
            incidents.append(
                IncidentSegment(
                    meter_id=str(meter_id),
                    start_ts=seg_df["ts"].iloc[0].to_pydatetime(),
                    end_ts=seg_df["ts"].iloc[-1].to_pydatetime(),
                    duration_hours=int(len(seg_df)),
                    max_confidence=float(seg_df["confidence"].max()),
                    kind=kind,
                    peak_grid_fraction=float(peak_grid_fraction),
                )
            )


def _detect_inactive_runs(work: pd.DataFrame, incidents: list[IncidentSegment]) -> None:
    for _, meter_df in work.groupby("meter_id", sort=False):
        zero_mask = meter_df["value"].eq(0)
        if not zero_mask.any():
            continue
        groups = zero_mask.ne(zero_mask.shift()).cumsum()
        for _, run_df in meter_df.groupby(groups, sort=False):
            if not run_df["value"].eq(0).all():
                continue
            if len(run_df) < MIN_INACTIVE_ZERO_HOURS:
                continue
            selection_mask = work.index.isin(run_df.index) & work["kind"].eq("normal")
            _append_segments(work, selection_mask, kind="dead_meter", incidents=incidents, peak_grid_fraction=0.0)


def _detect_outages(work: pd.DataFrame, incidents: list[IncidentSegment]) -> None:
    total_meters = work["meter_id"].nunique()
    min_meters = max(MIN_NETWORK_OUTAGE_METERS_FLOOR, int(np.ceil(total_meters * MIN_NETWORK_OUTAGE_SHARE)))

    candidate_mask = (
        work["kind"].eq("normal")
        & work["anomaly"].eq(1)
        & (
            work["value"].le(OUTAGE_ABSOLUTE_NEAR_ZERO)
            | work["value"].le(work["meter_median"] * OUTAGE_RELATIVE_THRESHOLD)
        )
    )
    candidates = work.loc[candidate_mask].copy()
    if candidates.empty:
        return

    counts = candidates.groupby("ts")["meter_id"].nunique().sort_index()
    active_ts = counts[counts >= min_meters].index.to_series()
    if active_ts.empty:
        return

    gap_groups = active_ts.diff().ne(pd.Timedelta(hours=1)).cumsum()
    for _, ts_group in active_ts.groupby(gap_groups):
        duration_hours = int(len(ts_group))
        if duration_hours < MIN_NETWORK_OUTAGE_HOURS or duration_hours > MAX_NETWORK_OUTAGE_HOURS:
            continue
        ts_list = ts_group.tolist()
        impacted_mask = (
            work["kind"].eq("normal")
            & work["anomaly"].eq(1)
            & work["ts"].isin(ts_list)
            & (
                work["value"].le(OUTAGE_ABSOLUTE_NEAR_ZERO)
                | work["value"].le(work["meter_median"] * OUTAGE_RELATIVE_THRESHOLD)
            )
        )
        peak_fraction = float(counts.loc[ts_group].max() / total_meters) if total_meters else 0.0
        _append_segments(work, impacted_mask, kind="outage", incidents=incidents, peak_grid_fraction=peak_fraction)


def _detect_flatline_comms(work: pd.DataFrame, incidents: list[IncidentSegment]) -> None:
    for _, meter_df in work.groupby("meter_id", sort=False):
        rounded = meter_df["value"].round(6)
        groups = rounded.ne(rounded.shift()).cumsum()
        for _, run_df in meter_df.groupby(groups, sort=False):
            if len(run_df) < MIN_COMM_FLAT_HOURS:
                continue
            if run_df["value"].iloc[0] == 0:
                continue
            if run_df["value"].round(6).nunique() != 1:
                continue
            if run_df["anomaly"].mean() < 0.5:
                continue
            selection_mask = work.index.isin(run_df.index) & work["kind"].eq("normal")
            _append_segments(work, selection_mask, kind="comms", incidents=incidents, peak_grid_fraction=0.0)


def _detect_gap_comms(work: pd.DataFrame, incidents: list[IncidentSegment]) -> None:
    for meter_id, meter_df in work.groupby("meter_id", sort=False):
        meter_df = meter_df.sort_values("ts").reset_index(drop=True)
        for idx in range(1, len(meter_df)):
            prev_ts = meter_df.loc[idx - 1, "ts"]
            current_ts = meter_df.loc[idx, "ts"]
            missing_hours = int((current_ts - prev_ts).total_seconds() / 3600) - 1
            if missing_hours <= 0:
                continue
            incidents.append(
                IncidentSegment(
                    meter_id=str(meter_id),
                    start_ts=(prev_ts + pd.Timedelta(hours=1)).to_pydatetime(),
                    end_ts=(current_ts - pd.Timedelta(hours=1)).to_pydatetime(),
                    duration_hours=missing_hours,
                    max_confidence=0.0,
                    kind="comms",
                    peak_grid_fraction=0.0,
                )
            )


def _detect_other_segments(work: pd.DataFrame, incidents: list[IncidentSegment]) -> None:
    remaining_mask = work["kind"].eq("normal") & work["anomaly"].eq(1)
    _append_segments(work, remaining_mask, kind="other", incidents=incidents, peak_grid_fraction=0.0)


def build_incidents(
    df: pd.DataFrame,
    predictions: np.ndarray,
    probabilities: np.ndarray,
) -> tuple[list[IncidentSegment], pd.DataFrame]:
    """Classify per-row predictions into outage / comms / other incidents."""
    work = df.sort_values(["meter_id", "ts"]).reset_index(drop=True).copy()
    work["anomaly"] = predictions.astype(int)
    work["confidence"] = probabilities.astype(float)
    work["kind"] = "normal"
    work["meter_median"] = work.groupby("meter_id")["value"].transform("median")

    incidents: list[IncidentSegment] = []
    _detect_inactive_runs(work, incidents)
    _detect_outages(work, incidents)
    _detect_flatline_comms(work, incidents)
    _detect_gap_comms(work, incidents)
    _detect_other_segments(work, incidents)

    incidents.sort(key=lambda inc: (inc.start_ts, inc.meter_id, inc.kind))
    work.drop(columns=["meter_median"], inplace=True)
    return incidents, work
