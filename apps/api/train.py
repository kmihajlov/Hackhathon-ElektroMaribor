"""Standalone training script.

Run once (or whenever the data changes) to train the model, generate
predictions, and save everything to disk so the API server can serve
results instantly without re-training on every start.

Usage (from the apps/api directory):
    python train.py
    python train.py --dataset vsi_podatki
    python train.py --dataset ovrednoteni_podatki
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

# Make sure the app package is importable when running as a plain script
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.analytics.pipeline import run_full_analysis, save_to_disk
from app.settings import settings


def main() -> None:
    parser = argparse.ArgumentParser(description="Train anomaly model and cache predictions.")
    parser.add_argument(
        "--dataset",
        choices=["vsi_podatki", "ovrednoteni_podatki"],
        default="vsi_podatki",
        help="Which dataset to run predictions on (default: vsi_podatki)",
    )
    args = parser.parse_args()

    print(f"[train] Data root   : {settings.podatki_root}")
    print(f"[train] Cache dir   : {settings.cache_dir}")
    print(f"[train] Dataset     : {args.dataset}")
    print(f"[train] Year        : {settings.data_year}")
    print()

    t0 = time.perf_counter()
    result = run_full_analysis(args.dataset)
    elapsed = time.perf_counter() - t0

    print(f"\n[train] {result.message}")
    print(f"[train] Finished in {elapsed:.1f}s")

    save_to_disk(result)
    print("[train] Done. You can now start the API server.")


if __name__ == "__main__":
    main()
