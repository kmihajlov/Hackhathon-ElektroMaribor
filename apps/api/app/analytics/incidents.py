"""Build incident segments from per-row predictions and classify them."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

import numpy as np
import pandas as pd


@dataclass
class IncidentSegment:
    meter_id: str
    start_ts: datetime
    end_ts: datetime
    duration_hours: int
    max_confidence: float
    kind: str  # "outage" | "comms" | "other"
    peak_grid_fraction: float


def build_incidents(
    df: pd.DataFrame,
    predictions: np.ndarray,
    probabilities: np.ndarray,
    grid_threshold: float = 0.08,
    near_zero_threshold: float = 0.01,
    near_zero_ratio: float = 0.6,
) -> list[IncidentSegment]:
    """Group consecutive predicted-anomaly hours per meter into segments.

    Classification heuristic (three-way):
      1. **outage** – peak fraction of meters anomalous in the same hour
         exceeds *grid_threshold* → correlated failure across the grid.
      2. **comms** – isolated anomaly where ≥ *near_zero_ratio* of readings
         during the segment are near-zero (≤ *near_zero_threshold*) → data
         loss / communication error.
      3. **other** – isolated anomaly with non-zero but unusual readings →
         other unusual measurement phenomena (voltage drift, partial load,
         sensor errors, etc.).
    """
    work = df.copy()
    work["pred"] = predictions
    work["prob"] = probabilities

    hourly = work.groupby("ts").agg(total=("pred", "count"), anom=("pred", "sum"))
    hourly["frac"] = hourly["anom"] / hourly["total"]
    grid_frac: dict[pd.Timestamp, float] = hourly["frac"].to_dict()

    incidents: list[IncidentSegment] = []

    for meter_id, grp in work.groupby("meter_id"):
        grp = grp.sort_values("ts")
        ts = grp["ts"].values
        pred = grp["pred"].values
        prob = grp["prob"].values
        vals = grp["value"].values
        n = len(grp)
        i = 0
        while i < n:
            if pred[i] != 1:
                i += 1
                continue
            start = i
            while i < n and pred[i] == 1:
                i += 1
            end = i - 1

            t0 = pd.Timestamp(ts[start]).to_pydatetime()
            t1 = pd.Timestamp(ts[end]).to_pydatetime()
            dur = max(1, int((t1 - t0).total_seconds() // 3600))
            conf = float(np.max(prob[start : end + 1]))

            peak = 0.0
            cur = t0
            while cur <= t1:
                peak = max(peak, grid_frac.get(pd.Timestamp(cur), 0.0))
                cur += timedelta(hours=1)

            segment_vals = vals[start : end + 1]
            n_near_zero = int(np.sum(np.abs(segment_vals) <= near_zero_threshold))
            frac_near_zero = n_near_zero / len(segment_vals) if len(segment_vals) > 0 else 0.0

            if peak >= grid_threshold:
                kind = "outage"
            elif frac_near_zero >= near_zero_ratio:
                kind = "comms"
            else:
                kind = "other"

            incidents.append(
                IncidentSegment(
                    meter_id=str(meter_id),
                    start_ts=t0,
                    end_ts=t1,
                    duration_hours=dur,
                    max_confidence=conf,
                    kind=kind,
                    peak_grid_fraction=peak,
                )
            )

    return incidents
