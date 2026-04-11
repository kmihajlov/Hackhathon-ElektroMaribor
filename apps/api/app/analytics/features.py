"""Feature engineering for anomaly detection in smart-meter readings."""
from __future__ import annotations

import numpy as np
import pandas as pd


def compute_features(df: pd.DataFrame) -> pd.DataFrame:
    """Return a feature-only DataFrame (same index/order as *df*).

    *df* must contain columns: meter_id, ts, value.
    """
    df = df.sort_values(["meter_id", "ts"]).reset_index(drop=True)
    v = df["value"].values

    # --- per-meter statistics ---
    ms = df.groupby("meter_id")["value"].agg(["mean", "std", "median", "min", "max"])
    ms["std"] = ms["std"].fillna(0)
    m_mean = df["meter_id"].map(ms["mean"]).values
    m_std = df["meter_id"].map(ms["std"]).values
    m_med = df["meter_id"].map(ms["median"]).values
    m_min = df["meter_id"].map(ms["min"]).values
    m_max = df["meter_id"].map(ms["max"]).values

    # --- cross-meter hourly average ---
    ts_mean = df.groupby("ts")["value"].transform("mean").values

    feat = pd.DataFrame(index=df.index)

    # value transforms
    feat["value"] = v
    feat["log1p_value"] = np.log1p(np.maximum(v, 0.0))

    # time cyclical + categorical
    hour = df["ts"].dt.hour.values
    feat["hour"] = hour
    feat["hour_sin"] = np.sin(2 * np.pi * hour / 24)
    feat["hour_cos"] = np.cos(2 * np.pi * hour / 24)
    feat["dow"] = df["ts"].dt.dayofweek.values
    feat["is_weekend"] = (df["ts"].dt.dayofweek >= 5).astype(np.int8).values
    feat["month"] = df["ts"].dt.month.values

    # per-meter relative features
    feat["z_score"] = (v - m_mean) / (m_std + 1e-8)
    feat["rel_median"] = v / (m_med + 1e-8)
    feat["dev_mean"] = np.abs(v - m_mean)
    feat["range_pos"] = (v - m_min) / (m_max - m_min + 1e-8)

    # meter-level descriptors (same for all rows of a meter)
    feat["meter_std"] = m_std
    feat["meter_cv"] = m_std / (np.abs(m_mean) + 1e-8)
    feat["meter_range"] = m_max - m_min

    # cross-meter features
    feat["rel_ts_mean"] = v / (ts_mean + 1e-8)
    feat["dev_ts_mean"] = v - ts_mean

    # sequential (per-meter)
    grp = df.groupby("meter_id")["value"]
    feat["diff_prev"] = grp.diff(1).fillna(0).values
    feat["abs_diff_prev"] = np.abs(feat["diff_prev"].values)
    feat["diff_next"] = grp.diff(-1).fillna(0).abs().values

    # rolling windows (per-meter)
    for w in (3, 6, 12):
        rm = grp.transform(lambda x: x.rolling(w, min_periods=1).mean())
        rs = grp.transform(lambda x: x.rolling(w, min_periods=1).std().fillna(0))
        feat[f"rmean_{w}"] = rm.values
        feat[f"rstd_{w}"] = rs.values
        feat[f"rdev_{w}"] = np.abs(v - rm.values)

    # threshold indicators
    feat["near_zero"] = (v < 0.5).astype(np.int8)

    # change rate relative to previous value
    prev = grp.shift(1).fillna(df["value"]).values
    feat["change_rate"] = np.clip(np.abs(v - prev) / (np.abs(prev) + 1e-8), 0, 50)

    return feat
