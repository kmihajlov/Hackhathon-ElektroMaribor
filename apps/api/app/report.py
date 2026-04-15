"""PDF report generator for a single meter's analysis."""
from __future__ import annotations

import io
from datetime import datetime
from pathlib import Path

from fpdf import FPDF

KIND_SL = {
    "outage": "Izpad omrežja",
    "comms": "Komunikacijska napaka",
    "other": "Druga anomalija",
    "dead_meter": "Prekinitev delovanja",
    "normal": "Normalno",
}

_LOGO_CANDIDATES = [
    Path(__file__).resolve().parents[3] / "apps" / "web" / "public" / "logo.png",
    Path(__file__).resolve().parents[2] / ".." / "apps" / "web" / "public" / "logo.png",
]

_FONT_CANDIDATES = [
    ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/ariali.ttf"),
    ("C:/Windows/Fonts/calibri.ttf", "C:/Windows/Fonts/calibrib.ttf", "C:/Windows/Fonts/calibrii.ttf"),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
     "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
     "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf"),
]


def _find_first(candidates: list[Path]) -> Path | None:
    for p in candidates:
        if p.exists():
            return p
    return None


def _setup_font(pdf: FPDF) -> str:
    """Register a Unicode TTF font and return the family name, or fall back to Helvetica."""
    for regular, bold, italic in _FONT_CANDIDATES:
        if Path(regular).exists():
            pdf.add_font("report", "", regular)
            if Path(bold).exists():
                pdf.add_font("report", "B", bold)
            if Path(italic).exists():
                pdf.add_font("report", "I", italic)
            return "report"
    return "Helvetica"


def _safe(text: str, font_family: str) -> str:
    """Strip diacritics when stuck on Helvetica (Latin-1 only)."""
    if font_family != "Helvetica":
        return text
    table = str.maketrans("čšžČŠŽ", "cszCSZ")
    return text.translate(table)


def generate_meter_report(
    meter_id: str,
    stats: dict,
    incidents: list[dict],
    readings_summary: dict,
) -> bytes:
    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=20)
    ff = _setup_font(pdf)
    pdf.add_page()

    logo = _find_first(_LOGO_CANDIDATES)
    if logo:
        pdf.image(str(logo), x=10, y=8, w=30)

    pdf.set_font(ff, "B", 18)
    pdf.set_xy(45, 10)
    pdf.cell(0, 10, _safe("Poročilo o analizi merilnika", ff), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font(ff, "", 10)
    pdf.set_xy(45, 20)
    pdf.cell(0, 6, _safe(f"Elektro Maribor d.d. | Generirano: {datetime.now():%d.%m.%Y %H:%M}", ff))
    pdf.ln(16)

    pdf.set_draw_color(211, 47, 47)
    pdf.set_line_width(0.8)
    pdf.line(10, pdf.get_y(), 200, pdf.get_y())
    pdf.ln(6)

    # --- Meter ID ---
    pdf.set_font(ff, "B", 14)
    pdf.set_text_color(211, 47, 47)
    pdf.cell(0, 8, f"Merilnik m{meter_id}", new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)
    pdf.ln(4)

    # --- Stats table ---
    pdf.set_font(ff, "B", 11)
    pdf.cell(0, 7, _safe("Povzetek meritev", ff), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)

    stat_rows = [
        ("Skupno število meritev", f"{stats.get('n_readings', 0)}"),
        ("Ur z vrednostjo 0", f"{stats.get('n_zero', 0)}"),
        ("Povprečna meritev (brez ničel)", f"{stats.get('avg_nonzero', 0):.1f} W"),
        ("Največja meritev", f"{stats.get('max_value', 0):.1f} W"),
        ("Število anomalnih ur", f"{stats.get('n_anomaly_hours', 0)}"),
        ("Delež anomalij", f"{stats.get('anomaly_pct', 0):.1f} %"),
    ]

    pdf.set_font(ff, "", 9)
    col_w = [100, 80]
    pdf.set_fill_color(245, 245, 245)
    for i, (label, val) in enumerate(stat_rows):
        fill = i % 2 == 0
        pdf.cell(col_w[0], 7, _safe(f"  {label}", ff), border=0, fill=fill)
        pdf.cell(col_w[1], 7, _safe(val, ff), border=0, fill=fill, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(6)

    # --- Readings summary ---
    rs = readings_summary
    if rs:
        pdf.set_font(ff, "B", 11)
        pdf.cell(0, 7, _safe("Razdelitev ur", ff), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(2)
        pdf.set_font(ff, "", 9)
        breakdown = [
            ("Normalne ure", str(rs.get("normal", 0))),
            ("Izpadi omrežja", str(rs.get("outage", 0))),
            ("Komunikacijske napake", str(rs.get("comms", 0))),
            ("Prekinitev delovanja", str(rs.get("dead_meter", 0))),
            ("Druge anomalije", str(rs.get("other", 0))),
        ]
        for i, (label, val) in enumerate(breakdown):
            fill = i % 2 == 0
            pdf.cell(col_w[0], 7, _safe(f"  {label}", ff), border=0, fill=fill)
            pdf.cell(col_w[1], 7, val, border=0, fill=fill, new_x="LMARGIN", new_y="NEXT")
        pdf.ln(6)

    # --- Incidents table ---
    pdf.set_font(ff, "B", 11)
    pdf.cell(0, 7, _safe(f"Zaznani dogodki ({len(incidents)})", ff), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)

    if incidents:
        pdf.set_font(ff, "B", 8)
        pdf.set_fill_color(211, 47, 47)
        pdf.set_text_color(255, 255, 255)
        headers = ["Vrsta", "Začetek", "Konec", "Trajanje", "Zaupanje", "Sočasnost"]
        widths = [36, 38, 38, 22, 24, 32]
        for h, w in zip(headers, widths):
            pdf.cell(w, 7, _safe(h, ff), border=0, fill=True, align="C")
        pdf.ln()
        pdf.set_text_color(0, 0, 0)
        pdf.set_font(ff, "", 7.5)
        pdf.set_fill_color(255, 245, 245)

        for i, inc in enumerate(incidents[:100]):
            fill = i % 2 == 1
            kind_text = KIND_SL.get(inc.get("kind", ""), inc.get("kind", ""))
            start = inc.get("start_ts", "")
            end = inc.get("end_ts", "")
            if isinstance(start, str) and len(start) >= 16:
                start = start[:16].replace("T", " ")
            if isinstance(end, str) and len(end) >= 16:
                end = end[:16].replace("T", " ")

            pdf.cell(widths[0], 6, _safe(kind_text, ff), border=0, fill=fill)
            pdf.cell(widths[1], 6, str(start), border=0, fill=fill, align="C")
            pdf.cell(widths[2], 6, str(end), border=0, fill=fill, align="C")
            pdf.cell(widths[3], 6, f"{inc.get('duration_hours', 0)} h", border=0, fill=fill, align="C")
            pdf.cell(widths[4], 6, f"{inc.get('confidence', 0) * 100:.0f}%", border=0, fill=fill, align="C")
            pdf.cell(widths[5], 6, f"{inc.get('peak_grid_fraction', 0) * 100:.1f}%", border=0, fill=fill, align="C")
            pdf.ln()

        if len(incidents) > 100:
            pdf.set_font(ff, "I", 8)
            pdf.cell(0, 6, _safe(f"... in še {len(incidents) - 100} dodatnih dogodkov", ff), new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.set_font(ff, "I", 9)
        pdf.cell(0, 7, _safe("  Za ta merilnik ni zaznanih dogodkov.", ff), new_x="LMARGIN", new_y="NEXT")

    pdf.ln(10)

    # --- Footer ---
    pdf.set_font(ff, "I", 8)
    pdf.set_text_color(120, 120, 120)
    pdf.cell(0, 5, _safe("Poročilo generirano s sistemom Analiza izpadov NN omrežja | Elektro Maribor d.d.", ff), align="C")

    buf = io.BytesIO()
    pdf.output(buf)
    return buf.getvalue()
