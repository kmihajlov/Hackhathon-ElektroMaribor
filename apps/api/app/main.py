import threading
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware

from .analytics.pipeline import get_cached, run_full_analysis
from .models import (
    ClassificationResponse,
    HealthResponse,
    IncidentItem,
    IncidentsResponse,
    KPIResponse,
    MeterSummaryItem,
    MetersResponse,
    ModelMetricsResponse,
    SummaryResponse,
)
from .settings import settings


def _run_bg():
    try:
        run_full_analysis("vsi_podatki")
    except Exception as exc:
        print(f"[pipeline] Analysis error: {exc}")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if not get_cached():
        threading.Thread(target=_run_bg, daemon=True).start()
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_allow_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse)
def health():
    return HealthResponse(app=settings.app_name)


@app.get("/summary", response_model=SummaryResponse)
def summary():
    c = get_cached()
    if not c:
        return SummaryResponse(ready=False, message="Analiza podatkov poteka …")
    return SummaryResponse(
        ready=True,
        message=c.message,
        kpi=KPIResponse(
            saidi_hours=c.kpi.saidi_hours,
            saifi=c.kpi.saifi,
            n_meters=c.kpi.n_meters,
        ),
        model_metrics=ModelMetricsResponse(
            accuracy=c.model_metrics.accuracy,
            f1_anomaly=c.model_metrics.f1_anomaly,
            precision_anomaly=c.model_metrics.precision_anomaly,
            recall_anomaly=c.model_metrics.recall_anomaly,
        ),
        classification=ClassificationResponse(
            total=c.kpi.n_incidents_total,
            n_outage=c.kpi.n_outage_events,
            n_comms=c.kpi.n_comms_events,
            n_other=c.kpi.n_other_events,
        ),
    )


@app.get("/meters", response_model=MetersResponse)
def meters_summary():
    c = get_cached()
    if not c:
        return MetersResponse(items=[])

    agg: dict[str, dict] = defaultdict(
        lambda: {"n": 0, "hours": 0, "outage": 0, "comms": 0, "other": 0, "longest": 0}
    )
    for inc in c.incidents:
        d = agg[inc.meter_id]
        d["n"] += 1
        d["hours"] += inc.duration_hours
        d["longest"] = max(d["longest"], inc.duration_hours)
        if inc.kind == "outage":
            d["outage"] += 1
        elif inc.kind == "comms":
            d["comms"] += 1
        else:
            d["other"] += 1

    items = [
        MeterSummaryItem(
            meter_id=mid,
            n_incidents=d["n"],
            total_hours=d["hours"],
            n_outage=d["outage"],
            n_comms=d["comms"],
            n_other=d["other"],
            longest_hours=d["longest"],
        )
        for mid, d in agg.items()
    ]
    items.sort(key=lambda x: -x.total_hours)
    return MetersResponse(items=items)


@app.get("/incidents", response_model=IncidentsResponse)
def list_incidents(
    kind: str | None = None,
    meter: str | None = None,
    date_from: str | None = Query(None, description="Start date YYYY-MM-DD"),
    date_to: str | None = Query(None, description="End date YYYY-MM-DD"),
    limit: int = Query(100, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    c = get_cached()
    if not c:
        return IncidentsResponse(items=[], total=0)

    incidents = c.incidents
    if kind:
        incidents = [i for i in incidents if i.kind == kind]
    if meter:
        incidents = [i for i in incidents if i.meter_id == meter]
    if date_from:
        dt_from = datetime.strptime(date_from, "%Y-%m-%d")
        incidents = [i for i in incidents if i.start_ts >= dt_from]
    if date_to:
        dt_to = datetime.strptime(date_to, "%Y-%m-%d").replace(hour=23, minute=59, second=59)
        incidents = [i for i in incidents if i.start_ts <= dt_to]

    total = len(incidents)
    page = incidents[offset : offset + limit]

    items = [
        IncidentItem(
            id=f"{c.dataset}_{inc.meter_id}_{inc.start_ts:%Y%m%d%H}",
            meter_id=inc.meter_id,
            start_ts=inc.start_ts,
            end_ts=inc.end_ts,
            duration_hours=inc.duration_hours,
            kind=inc.kind,
            confidence=min(1.0, max(0.0, inc.max_confidence)),
            peak_grid_fraction=inc.peak_grid_fraction,
        )
        for inc in page
    ]
    return IncidentsResponse(items=items, total=total)
