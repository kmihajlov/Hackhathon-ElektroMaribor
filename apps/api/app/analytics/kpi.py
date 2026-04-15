"""SAIDI / SAIFI calculation from incident segments."""
from __future__ import annotations

from dataclasses import dataclass

from .incidents import IncidentSegment


@dataclass
class KPIResult:
    saidi_hours: float
    saifi: float
    n_meters: int
    n_incidents_total: int
    n_outage_events: int
    n_comms_events: int
    n_other_events: int
    n_dead_meter_events: int = 0


def compute_kpi(incidents: list[IncidentSegment], n_meters: int) -> KPIResult:
    outage = [i for i in incidents if i.kind == "outage"]
    comms = [i for i in incidents if i.kind == "comms"]
    other = [i for i in incidents if i.kind == "other"]
    dead_meter = [i for i in incidents if i.kind == "dead_meter"]
    total_duration = sum(i.duration_hours for i in outage)

    return KPIResult(
        saidi_hours=total_duration / n_meters if n_meters else 0.0,
        saifi=len(outage) / n_meters if n_meters else 0.0,
        n_meters=n_meters,
        n_incidents_total=len(incidents),
        n_outage_events=len(outage),
        n_comms_events=len(comms),
        n_other_events=len(other),
        n_dead_meter_events=len(dead_meter),
    )
