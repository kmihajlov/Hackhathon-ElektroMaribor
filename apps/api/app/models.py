from datetime import datetime

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str = "ok"
    app: str


class KPIResponse(BaseModel):
    saidi_hours: float
    saifi: float
    n_meters: int


class ModelMetricsResponse(BaseModel):
    accuracy: float
    f1_anomaly: float
    precision_anomaly: float
    recall_anomaly: float


class ClassificationResponse(BaseModel):
    total: int
    n_outage: int
    n_comms: int
    n_other: int
    n_dead_meter: int = 0


class SummaryResponse(BaseModel):
    ready: bool
    message: str | None = None
    kpi: KPIResponse | None = None
    model_metrics: ModelMetricsResponse | None = None
    classification: ClassificationResponse | None = None


class MeterSummaryItem(BaseModel):
    meter_id: str
    n_incidents: int
    total_hours: int
    n_outage: int
    n_comms: int
    n_other: int
    n_dead_meter: int = 0
    longest_hours: int


class MetersResponse(BaseModel):
    items: list[MeterSummaryItem]
    clean_meters: list[str] = []


class IncidentItem(BaseModel):
    id: str
    meter_id: str
    start_ts: datetime
    end_ts: datetime
    duration_hours: int
    kind: str
    confidence: float = Field(ge=0, le=1)
    peak_grid_fraction: float


class IncidentsResponse(BaseModel):
    items: list[IncidentItem]
    total: int


class HourlyReading(BaseModel):
    ts: datetime
    value: float
    anomaly: int
    kind: str
    confidence: float


class MeterStats(BaseModel):
    meter_id: str
    n_readings: int
    n_zero: int
    avg_nonzero: float
    max_value: float
    n_anomaly_hours: int
    anomaly_pct: float


class MeterDetailResponse(BaseModel):
    stats: MeterStats
    readings: list[HourlyReading]
