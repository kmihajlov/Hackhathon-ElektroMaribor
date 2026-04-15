"""Feature engineering for anomaly detection in smart-meter readings."""
from __future__ import annotations

import numpy as np
import pandas as pd

EPS = 1e-6


def _consecutive_run_length(mask: pd.Series) -> pd.Series:
    groups = mask.ne(mask.shift()).cumsum()
    lengths = mask.groupby(groups).cumcount() + 1
    return lengths.where(mask, 0).astype(float)


def compute_features(df: pd.DataFrame) -> pd.DataFrame:
    """Return engineered features for *df*.

    *df* must contain columns: ``meter_id``, ``ts``, ``value``.
    The caller is expected to keep the same sorted order for labels/predictions.
    """
    out = df.sort_values(["meter_id", "ts"]).reset_index(drop=True).copy()

    out["hour"] = out["ts"].dt.hour.astype(np.int8)
    out["day_of_week"] = out["ts"].dt.dayofweek.astype(np.int8)
    out["is_weekend"] = out["day_of_week"].isin([5, 6]).astype(np.int8)
    out["hour_sin"] = np.sin(2 * np.pi * out["hour"] / 24.0)
    out["hour_cos"] = np.cos(2 * np.pi * out["hour"] / 24.0)
    out["dow_sin"] = np.sin(2 * np.pi * out["day_of_week"] / 7.0)
    out["dow_cos"] = np.cos(2 * np.pi * out["day_of_week"] / 7.0)

    grouped = out.groupby("meter_id", sort=False)

    for lag in [1, 3, 6, 24]:
        out[f"lag_{lag}"] = grouped["value"].shift(lag)

    out["delta_1"] = out["value"] - out["lag_1"]
    out["delta_24"] = out["value"] - out["lag_24"]
    out["abs_delta_1"] = out["delta_1"].abs()
    out["abs_delta_24"] = out["delta_24"].abs()

    prev_values = grouped["value"].shift(1)
    for window in [6, 24]:
        rolled = prev_values.groupby(out["meter_id"]).rolling(window=window, min_periods=1)
        out[f"rolling_mean_{window}"] = rolled.mean().reset_index(level=0, drop=True)
        out[f"rolling_std_{window}"] = rolled.std().reset_index(level=0, drop=True)

    out["ratio_to_roll_6"] = out["value"] / (out["rolling_mean_6"] + EPS)
    out["ratio_to_roll_24"] = out["value"] / (out["rolling_mean_24"] + EPS)

    out["zero_run_length"] = grouped["value"].transform(lambda s: _consecutive_run_length(s.eq(0)))
    out["near_zero_run_length"] = grouped["value"].transform(lambda s: _consecutive_run_length(s.lt(1)))
    out["is_exact_zero"] = out["value"].eq(0).astype(np.int8)
    out["is_near_zero"] = out["value"].lt(1).astype(np.int8)
    out["flat_run_length"] = grouped["value"].transform(
        lambda s: (s.round(6).groupby(s.round(6).ne(s.round(6).shift()).cumsum()).cumcount() + 1).astype(np.float32)
    )
    out["same_as_prev"] = grouped["value"].transform(lambda s: s.round(6).eq(s.shift().round(6))).astype(np.int8)

    meter_stats = (
        out.groupby("meter_id")["value"]
        .agg(
            meter_mean="mean",
            meter_std="std",
            meter_median="median",
            meter_zero_share=lambda s: s.eq(0).mean(),
            meter_lt1_share=lambda s: s.lt(1).mean(),
        )
        .reset_index()
    )
    out = out.merge(meter_stats, on="meter_id", how="left")
    out["zscore_meter"] = (out["value"] - out["meter_mean"]) / (out["meter_std"] + EPS)
    out["ratio_to_meter_median"] = out["value"] / (out["meter_median"] + EPS)

    ts_stats = (
        out.groupby("ts")["value"]
        .agg(
            ts_mean="mean",
            ts_std="std",
            ts_median="median",
            ts_zero_share=lambda s: s.eq(0).mean(),
            ts_lt1_share=lambda s: s.lt(1).mean(),
            ts_lt5_share=lambda s: s.lt(5).mean(),
        )
        .reset_index()
    )
    out = out.merge(ts_stats, on="ts", how="left")
    out["ratio_to_ts_mean"] = out["value"] / (out["ts_mean"] + EPS)
    out["delta_vs_ts_median"] = out["value"] - out["ts_median"]

    feature_columns = [
        "value",
        "hour",
        "day_of_week",
        "is_weekend",
        "hour_sin",
        "hour_cos",
        "dow_sin",
        "dow_cos",
        "lag_1",
        "lag_3",
        "lag_6",
        "lag_24",
        "delta_1",
        "delta_24",
        "abs_delta_1",
        "abs_delta_24",
        "rolling_mean_6",
        "rolling_mean_24",
        "rolling_std_6",
        "rolling_std_24",
        "ratio_to_roll_6",
        "ratio_to_roll_24",
        "zero_run_length",
        "near_zero_run_length",
        "flat_run_length",
        "same_as_prev",
        "is_exact_zero",
        "is_near_zero",
        "meter_mean",
        "meter_std",
        "meter_median",
        "meter_zero_share",
        "meter_lt1_share",
        "zscore_meter",
        "ratio_to_meter_median",
        "ts_mean",
        "ts_std",
        "ts_median",
        "ts_zero_share",
        "ts_lt1_share",
        "ts_lt5_share",
        "ratio_to_ts_mean",
        "delta_vs_ts_median",
    ]
    out[feature_columns] = out[feature_columns].astype(np.float32)
    return out[feature_columns]
