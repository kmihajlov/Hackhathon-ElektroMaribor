"""Fast CSV loading for meter readings (no header, comma-separated)."""
from __future__ import annotations

from pathlib import Path

import pandas as pd


def _parse_ts_series(s: pd.Series, year: int) -> pd.Series:
    """Vectorised parse of 'DD.MM HH:MM' strings into datetime."""
    parts = s.str.strip().str.split(" ", expand=True)
    date_parts = parts[0].str.split(".", expand=True)
    time_parts = parts[1].str.split(":", expand=True)
    return pd.to_datetime(
        pd.DataFrame(
            {
                "year": year,
                "month": date_parts[1].astype(int),
                "day": date_parts[0].astype(int),
                "hour": time_parts[0].astype(int),
                "minute": time_parts[1].astype(int),
            }
        )
    )


def list_meter_files(folder: Path) -> list[Path]:
    return sorted(folder.glob("m*.csv"), key=lambda p: p.name)


def load_dataset(folder: Path, year: int) -> pd.DataFrame:
    """Load all m*.csv files in *folder* into a single DataFrame.

    Columns returned: meter_id (str), ts (datetime), value (float),
    and optionally label (int) when the 4th CSV column is present.
    """
    paths = list_meter_files(folder)
    frames: list[pd.DataFrame] = []
    for path in paths:
        df = pd.read_csv(path, header=None)
        ncol = df.shape[1]
        if ncol == 4:
            df.columns = ["meter_id", "ts_raw", "value", "label"]
        elif ncol == 3:
            df.columns = ["meter_id", "ts_raw", "value"]
        else:
            continue
        df["meter_id"] = df["meter_id"].astype(str)
        df["ts"] = _parse_ts_series(df["ts_raw"], year)
        df.drop(columns=["ts_raw"], inplace=True)
        frames.append(df)
    if not frames:
        return pd.DataFrame(columns=["meter_id", "ts", "value"])
    return pd.concat(frames, ignore_index=True)
