# NN Outage Analyzer (Web + API)

Spletna aplikacija za analizo zgodovinskih števčnih podatkov, zaznavanje izpadov/anomalij in izračun SAIDI/SAIFI.

## Prerequisites

- Docker Desktop
- Node.js (LTS)
- Python 3.11+

## Quick start (dev)

1. Start infrastructure (Postgres + Redis):

```bash
docker compose up -d
```

2. Start API:

```bash
cd apps/api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

3. Start Web:

```bash
cd apps/web
npm install
npm run dev
```

## URLs

- Web: `http://localhost:5173`
- API (OpenAPI docs): `http://localhost:8000/docs`

## Podatki (`podatki/`)

- **`ovrednoteni_podatki/`** — CSV z oznako anomalije (stolpec `0` / `1`; **1 = anomalija**). Namen: razumevanje in učenje modela.
- **`vsi_podatki/`** — isti format brez zadnjega stolpca; to je glavni nabor za napoved.

Vrstica CSV: `meter_id,DD.MM HH:MM,vrednost[,anomalija]`.

### API (po zagonu strežnika)

| Metoda | Pot | Opis |
|--------|-----|------|
| POST | `/analysis/run?dataset=vsi_podatki` | Naloži CSV, uči RF na `ovrednoteni_podatki`, napove segmente, izračuna SAIDI/SAIFI za `outage` |
| GET | `/analysis/status` | Zadnji KPI in sporočilo |
| GET | `/incidents?kind=outage` | Segmenti (omejitev 500) |
| GET | `/reference/incidents` | Samo združene oznake iz `ovrednoteni_podatki` (brez ML) |

Prag **outage vs comms**: delež merilnikov z napovedano anomalijo v isti uri (`GRID_OUTAGE_MIN_FRACTION` v `.env`).

