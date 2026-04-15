# Analiza izpadov NN omrezja

Spletna aplikacija za analizo zgodovinskih stevčnih podatkov pametnih merilnikov, zaznavanje anomalij in izpadov v nizkonapetostnem omrezju ter izracun kazalnikov zanesljivosti SAIDI/SAIFI.

## Zahteve

- Python 3.11+
- Node.js 20+ (LTS)

---

## Namestitev

### 1. Backend (API)

```bash
cd apps/api
python -m venv .venv
```

Aktivacija virtualnega okolja:

| OS | Ukaz |
|----|------|
| Windows (PowerShell) | `.\.venv\Scripts\Activate.ps1` |
| Windows (CMD) | `.\.venv\Scripts\activate.bat` |
| Linux / macOS | `source .venv/bin/activate` |

Namestitev odvisnosti:

```bash
pip install -r requirements.txt
```

### 2. Frontend (Web)

```bash
cd apps/web
npm install
```

---

## Zagon

Postopek je razdeljen na dva koraka: **ucenje** (enkrat) in **streznik** (kadarkoli).

### Korak 1 — Ucenje modela in generiranje napovedi

Zazenite enkrat, preden prvic zazenete streznik. Ponovi samo ce se podatki spremenijo.

```bash
cd apps/api
python train.py
```

Skripta:
1. Nalozi podatke iz `podatki/ovrednoteni_podatki/` (ucne oznake) in `podatki/vsi_podatki/` (ciljni podatki)
2. Nauci RandomForest klasifikator z 5-kratno precno validacijo
3. Naredi napovedi za vse merilnike
4. Shrani rezultate v `apps/api/cache/` (JSON datoteke)

Tipicen cas izvedbe: **~30–60 sekund**. Ko vidi `[train] Done.`, nadaljujte.

Moznosti:
```bash
python train.py                              # privzeto: vsi_podatki
python train.py --dataset ovrednoteni_podatki
```

### Korak 2 — Zagon API streznika

```bash
cd apps/api
python -m uvicorn app.main:app --reload --port 8000
```

Streznik se zazene **takoj** — bere iz predpomnilnika, ne uci se na novo.

> Ce vidiš `[api] No prediction cache found`, najprej zaženi `python train.py`.

### Korak 3 — Zagon frontendu

```bash
cd apps/web
npm run dev -- --port 5173
```

---

## Uporaba

Ko teceta oba streznika, odprite brskalnik:

- **Aplikacija**: [http://localhost:5173](http://localhost:5173)
- **API dokumentacija (Swagger)**: [http://localhost:8000/docs](http://localhost:8000/docs)

---

## Podatki (`podatki/`)

| Mapa | Opis |
|------|------|
| `ovrednoteni_podatki/` | CSV z oznako anomalije (stolpec `0`/`1`; 1 = anomalija) — uporablja se za ucenje |
| `vsi_podatki/` | Isti format brez zadnjega stolpca — ciljni nabor za napovedi |

Format vrstice: `meter_id, DD.MM HH:MM, vrednost [, anomalija]`

---

## API koncne tocke

| Metoda | Pot | Opis |
|--------|-----|------|
| GET | `/health` | Preverjanje delovanja streznika |
| GET | `/summary` | KPI, metrike modela, klasifikacija |
| GET | `/meters` | Povzetek anomalij po merilnikih |
| GET | `/incidents` | Paginirani dogodki (`?kind=outage&meter=42&limit=30&offset=0`) |
| GET | `/meter/{id}/detail` | Podrobnosti za posamezni merilnik |
| GET | `/meter/{id}/report` | PDF porocilo za merilnik |

---

## Klasifikacija dogodkov

| Vrsta | Logika |
|-------|--------|
| **Izpad omrezja** (`outage`) | >= 8 % merilnikov kaze anomalijo v isti uri |
| **Komunikacijska napaka** (`comms`) | Izolirana anomalija z vecinoma nicelnimi vrednostmi |
| **Druga anomalija** (`other`) | Izolirana anomalija z nenavadnimi, a nenicelnimi vrednostmi |

---

## Tehnicni sklad

- **Backend**: Python, FastAPI, scikit-learn (RandomForestClassifier), pandas, numpy
- **Frontend**: React, TypeScript, Vite
