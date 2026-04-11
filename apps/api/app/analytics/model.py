"""Train a RandomForest anomaly classifier, cross-validate, and predict."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import StratifiedKFold, cross_validate

from .features import compute_features


@dataclass
class ModelMetrics:
    accuracy: float
    f1_anomaly: float
    precision_anomaly: float
    recall_anomaly: float


def train_and_predict(
    train_df: pd.DataFrame,
    target_df: pd.DataFrame,
) -> tuple[np.ndarray, np.ndarray, ModelMetrics]:
    """Train on labelled data, evaluate with 5-fold stratified CV, predict on target.

    *train_df* must have: meter_id, ts, value, label (0/1).
    *target_df* must have: meter_id, ts, value.

    Returns ``(predictions, probabilities, metrics)``.
    """
    X_train = compute_features(train_df)
    y_train = train_df["label"].astype(int).values

    clf = RandomForestClassifier(
        n_estimators=200,
        max_depth=None,
        min_samples_leaf=3,
        class_weight="balanced",
        random_state=42,
        n_jobs=-1,
    )

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    scores = cross_validate(
        clf,
        X_train,
        y_train,
        cv=cv,
        scoring=["accuracy", "f1", "precision", "recall"],
    )

    metrics = ModelMetrics(
        accuracy=float(np.mean(scores["test_accuracy"])),
        f1_anomaly=float(np.mean(scores["test_f1"])),
        precision_anomaly=float(np.mean(scores["test_precision"])),
        recall_anomaly=float(np.mean(scores["test_recall"])),
    )

    clf.fit(X_train, y_train)

    X_target = compute_features(target_df)
    predictions = clf.predict(X_target)
    probabilities = clf.predict_proba(X_target)[:, 1]

    return predictions, probabilities, metrics
