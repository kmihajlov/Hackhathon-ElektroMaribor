from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .analytics.pipeline import get_cached
from .report import generate_meter_report
from .models import (
    ClassificationResponse,
    HealthResponse,
    HourlyReading,
    IncidentItem,
    IncidentsResponse,
    KPIResponse,
    MeterDetailResponse,
    MeterStats,
    MeterSummaryItem,
    MetersResponse,
    ModelMetricsResponse,
    SummaryResponse,
)
from .settings import settings


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if get_cached() is None:
        print(
            "[api] No prediction cache found. "
            "Run  python train.py  from the apps/api directory first."
        )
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
            n_dead_meter=c.kpi.n_dead_meter_events,
        ),
    )


@app.get("/meters", response_model=MetersResponse)
def meters_summary():
    c = get_cached()
    if not c:
        return MetersResponse(items=[])

    agg: dict[str, dict] = defaultdict(
        lambda: {"n": 0, "hours": 0, "outage": 0, "comms": 0, "other": 0, "dead_meter": 0, "longest": 0}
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
        elif inc.kind == "dead_meter":
            d["dead_meter"] += 1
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
            n_dead_meter=d["dead_meter"],
            longest_hours=d["longest"],
        )
        for mid, d in agg.items()
    ]
    items.sort(key=lambda x: -x.total_hours)

    affected_ids = set(agg.keys())
    all_ids = sorted(c.readings_df["meter_id"].astype(str).unique())
    clean = [mid for mid in all_ids if mid not in affected_ids]

    return MetersResponse(items=items, clean_meters=clean)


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


@app.get("/meter/{meter_id}/detail", response_model=MeterDetailResponse)
def meter_detail(meter_id: str):
    c = get_cached()
    if not c or c.readings_df.empty:
        return MeterDetailResponse(stats=MeterStats(
            meter_id=meter_id, n_readings=0, n_zero=0, avg_nonzero=0.0,
            max_value=0.0, n_anomaly_hours=0, anomaly_pct=0.0,
        ), readings=[])

    df = c.readings_df
    mdf = df[df["meter_id"].astype(str) == meter_id].sort_values("ts")
    if mdf.empty:
        return MeterDetailResponse(stats=MeterStats(
            meter_id=meter_id, n_readings=0, n_zero=0, avg_nonzero=0.0,
            max_value=0.0, n_anomaly_hours=0, anomaly_pct=0.0,
        ), readings=[])

    vals = mdf["value"]
    nonzero = vals[vals > 0]
    n_anom = int(mdf["anomaly"].sum())

    stats = MeterStats(
        meter_id=meter_id,
        n_readings=len(mdf),
        n_zero=int((vals == 0).sum()),
        avg_nonzero=float(nonzero.mean()) if len(nonzero) > 0 else 0.0,
        max_value=float(vals.max()),
        n_anomaly_hours=n_anom,
        anomaly_pct=round(n_anom / len(mdf) * 100, 1) if len(mdf) > 0 else 0.0,
    )

    readings = [
        HourlyReading(
            ts=row["ts"].to_pydatetime(),
            value=float(row["value"]),
            anomaly=int(row["anomaly"]),
            kind=str(row["kind"]),
            confidence=float(row["confidence"]),
        )
        for _, row in mdf.iterrows()
    ]

    return MeterDetailResponse(stats=stats, readings=readings)


@app.get("/meter/{meter_id}/report")
def meter_report(meter_id: str):
    c = get_cached()
    if not c or c.readings_df.empty:
        return Response(content="Analiza se ni zaključila.", status_code=503)

    df = c.readings_df
    mdf = df[df["meter_id"].astype(str) == meter_id].sort_values("ts")
    if mdf.empty:
        return Response(content="Merilnik ni najden.", status_code=404)

    vals = mdf["value"]
    nonzero = vals[vals > 0]
    n_anom = int(mdf["anomaly"].sum())
    stats_dict = {
        "n_readings": len(mdf),
        "n_zero": int((vals == 0).sum()),
        "avg_nonzero": float(nonzero.mean()) if len(nonzero) > 0 else 0.0,
        "max_value": float(vals.max()),
        "n_anomaly_hours": n_anom,
        "anomaly_pct": round(n_anom / len(mdf) * 100, 1) if len(mdf) > 0 else 0.0,
    }

    normal = int((mdf["anomaly"] == 0).sum())
    outage = int((mdf["kind"] == "outage").sum())
    comms = int((mdf["kind"] == "comms").sum())
    dead_meter = int((mdf["kind"] == "dead_meter").sum())
    other = int(((mdf["anomaly"] == 1) & (~mdf["kind"].isin(["outage", "comms", "dead_meter", "normal"]))).sum())
    readings_summary = {"normal": normal, "outage": outage, "comms": comms, "other": other, "dead_meter": dead_meter}

    meter_incidents = [i for i in c.incidents if i.meter_id == meter_id]
    incidents_list = [
        {
            "kind": inc.kind,
            "start_ts": inc.start_ts.isoformat(),
            "end_ts": inc.end_ts.isoformat(),
            "duration_hours": inc.duration_hours,
            "confidence": min(1.0, max(0.0, inc.max_confidence)),
            "peak_grid_fraction": inc.peak_grid_fraction,
        }
        for inc in meter_incidents
    ]

    pdf_bytes = generate_meter_report(meter_id, stats_dict, incidents_list, readings_summary)
    filename = f"porocilo_m{meter_id}_{datetime.now():%Y%m%d}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
