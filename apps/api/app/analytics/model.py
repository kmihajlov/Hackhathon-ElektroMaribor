"""Train a RandomForest anomaly classifier, cross-validate, and predict."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline

from .features import compute_features

RANDOM_STATE = 42
PREDICTION_THRESHOLD = 0.5


@dataclass
class ModelMetrics:
    accuracy: float
    f1_anomaly: float
    precision_anomaly: float
    recall_anomaly: float


def _build_estimator() -> Pipeline:
    return Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            (
                "model",
                RandomForestClassifier(
                    n_estimators=180,
                    max_depth=14,
                    min_samples_leaf=3,
                    class_weight="balanced_subsample",
                    n_jobs=-1,
                    random_state=RANDOM_STATE,
                ),
            ),
        ]
    )


def train_and_predict(
    train_df: pd.DataFrame,
    target_df: pd.DataFrame,
) -> tuple[np.ndarray, np.ndarray, ModelMetrics]:
    """Train on labelled data, evaluate with 5-fold grouped CV, predict on target.

    *train_df* must have: meter_id, ts, value, label (0/1).
    *target_df* must have: meter_id, ts, value.
    """
    train_sorted = train_df.sort_values(["meter_id", "ts"]).reset_index(drop=True).copy()
    target_sorted = target_df.sort_values(["meter_id", "ts"]).reset_index(drop=True).copy()

    X_train = compute_features(train_sorted)
    y_train = train_sorted["label"].astype(int).to_numpy()
    groups = train_sorted["meter_id"].astype(str).to_numpy()

    cv = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    oof_prob = np.zeros(len(train_sorted), dtype=float)

    for fold_idx, (fit_idx, valid_idx) in enumerate(cv.split(X_train, y_train, groups), start=1):
        print(f"[model] RandomForest CV fold {fold_idx}/5")
        estimator = clone(_build_estimator())
        estimator.fit(X_train.iloc[fit_idx], y_train[fit_idx])
        oof_prob[valid_idx] = estimator.predict_proba(X_train.iloc[valid_idx])[:, 1]

    oof_pred = (oof_prob >= PREDICTION_THRESHOLD).astype(int)
    metrics = ModelMetrics(
        accuracy=float(accuracy_score(y_train, oof_pred)),
        f1_anomaly=float(f1_score(y_train, oof_pred, zero_division=0)),
        precision_anomaly=float(precision_score(y_train, oof_pred, zero_division=0)),
        recall_anomaly=float(recall_score(y_train, oof_pred, zero_division=0)),
    )

    print("[model] Fitting RandomForest on full labelled dataset")
    final_estimator = _build_estimator()
    final_estimator.fit(X_train, y_train)

    X_target = compute_features(target_sorted)
    probabilities = final_estimator.predict_proba(X_target)[:, 1]
    predictions = (probabilities >= PREDICTION_THRESHOLD).astype(int)
    return predictions, probabilities, metrics
