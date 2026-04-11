# Analiza izpadov NN omrezja

Spletna aplikacija za analizo zgodovinskih stevčnih podatkov pametnih merilnikov, zaznavanje anomalij in izpadov v nizkonapetostnem omrezju ter izracun kazalnikov zanesljivosti SAIDI/SAIFI.

## Zahteve

- Python 3.11+
- Node.js 20+ (LTS)

## Namestitev projekta

### 1. Backend (API)

```bash
cd apps/api
python -m venv .venv
```

Aktivacija virtualnega okolja:

- **Windows (PowerShell)**:
  ```bash
  .\.venv\Scripts\Activate.ps1
  ```
- **Windows (CMD)**:
  ```bash
  .\.venv\Scripts\activate.bat
  ```
- **Linux / macOS**:
  ```bash
  source .venv/bin/activate
  ```

Namestitev odvisnosti in zagon:

```bash
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```

Zagon mora biti iz mape `apps/api` (kjer je paket `app`). Ce v PowerShellu vids `uvicorn is not recognized`, aktiviraj `.venv` ali uporabi zgornji ukaz z `python -m` (ne samega `uvicorn`).

Ob zagonu se samodejno pozene analiza (ucenje modela + napoved). To traja ~30 sekund.

### 2. Frontend (Web)

```bash
cd apps/web
npm install
npm run dev -- --port 5173
```

## Uporaba

Ko se oba streznika zazeneta, odprite brauzalnik na:

- **Aplikacija**: [http://localhost:5173](http://localhost:5173)
- **API dokumentacija (OpenAPI)**: [http://localhost:8000/docs](http://localhost:8000/docs)

Spletna stran samodejno preveri stanje analize in prikaze rezultate, ko je model pripravljen.

## Podatki (`podatki/`)

- **`ovrednoteni_podatki/`** — CSV z oznako anomalije (stolpec `0` / `1`; 1 = anomalija). Uporablja se za ucenje modela.
- **`vsi_podatki/`** — isti format brez zadnjega stolpca; to je ciljni nabor za napoved.

Format vrstice: `meter_id, DD.MM HH:MM, vrednost [, anomalija]`

## API koncne tocke

| Metoda | Pot | Opis |
|--------|-----|------|
| GET | `/health` | Preverjanje delovanja streznika |
| GET | `/summary` | KPI, metrike modela, klasifikacija (polja ali `ready: false` ce analiza se poteka) |
| GET | `/meters` | Povzetek anomalij po merilnikih, razvrsceno po skupnih urah |
| GET | `/incidents?kind=outage&meter=42&limit=30&offset=0` | Paginirani dogodki z opcijskimi filtri |

## Klasifikacija dogodkov

| Vrsta | Logika |
|-------|--------|
| **Izpad omrezja** (`outage`) | >= 8% merilnikov kaze anomalijo v isti uri |
| **Komunikacijska napaka** (`comms`) | Izolirana anomalija z vecinoma nicelnimi vrednostmi |
| **Druga anomalija** (`other`) | Izolirana anomalija z nenavadnimi, a nenicelnimi vrednostmi |

## Tehnicni sklad

- **Backend**: Python, FastAPI, scikit-learn (RandomForestClassifier), pandas, numpy
- **Frontend**: React, TypeScript, Vite
