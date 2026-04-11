# Analiza izpadov NN omrezja — Povzetek modela in rezultatov

## 1. Podatkovni cevovod

**Ucni podatki**: `ovrednoteni_podatki` — oznacene CSV datoteke, kjer je vsaka vrstica urna meritev merilnika z oznako (0 = normalno, 1 = anomalija).

**Ciljni podatki za napoved**: `vsi_podatki` — 200 merilnikov neoznacenih urnih meritev. Model napoveduje anomalije na tem naboru podatkov.

---

## 2. Inzeniring znacilk (30+ znacilk)

Model ne uporablja le surovih vrednosti. Za vsako urno meritev izracuna:

| Kategorija | Znacilke | Kaj zajemajo |
|---|---|---|
| **Transformacije vrednosti** | `value`, `log1p_value` | Surova in logaritmicna meritev |
| **Casovne** | `hour`, `hour_sin/cos`, `dow`, `is_weekend`, `month` | Vzorci glede na uro in sezono |
| **Statistika merilnika** | `z_score`, `rel_median`, `dev_mean`, `range_pos`, `meter_std`, `meter_cv`, `meter_range` | Kako nenavadna je meritev glede na zgodovino tega merilnika |
| **Med-merilniske** | `rel_ts_mean`, `dev_ts_mean` | Primerjava meritve z vsemi drugimi merilniki ob isti uri |
| **Zaporedne** | `diff_prev`, `abs_diff_prev`, `diff_next` | Nenadni skoki med zaporednimi urami |
| **Drsece okno** | `rmean_3/6/12`, `rstd_3/6/12`, `rdev_3/6/12` | Kratkorocni/srednjerocni/dolgorocni trendi |
| **Pragovi** | `near_zero`, `change_rate` | Binarni indikatorji za sumljive vrednosti |

---

## 3. Model: Random Forest klasifikator

- **Algoritem**: `RandomForestClassifier` z 200 drevesi
- **Uravnotezenje razredov**: `class_weight="balanced"` (pomembno, ker so anomalije manjsinski razred)
- **Validacija**: 5-kratna stratificirana krizna validacija na oznacenih podatkih

---

## 4. Rezultati modela

| Metrika | Vrednost | Pomen |
|---|---|---|
| **Natancnost (Accuracy)** | **99.6%** | Od vseh meritev je 99.6% pravilno klasificiranih |
| **F1 (anomalija)** | **97.7%** | Harmonicno povprecje preciznosti in priklica za anomalije |
| **Preciznost (Precision)** | **99.3%** | Ko model oznaci "anomalijo", je v 99.3% primerov pravilen (zelo malo laznih alarmov) |
| **Priklic (Recall)** | **96.2%** | Od vseh dejanskih anomalij model ujame 96.2% (zgresi ~4%) |

**Ocena**: Rezultati so odlicni. Preciznost je izjemno visoka — skoraj brez laznih pozitivov. Priklic 96.2% pomeni, da model zgresi priblizno 1 od 25 dejanskih anomalij, kar je zelo sprejemljivo.

---

## 5. Trirazredna klasifikacija dogodkov

Po tem ko model oznaci posamezne ure kot anomalne, se zaporedne anomalne ure zdruzijo v **dogodke (incidente)**. Vsak dogodek je nato klasificiran z naslednjimi hevristikami:

| Vrsta | Logika | Stevilo |
|---|---|---|
| **Izpad omrezja (outage)** | >= 8% vseh merilnikov kaze anomalijo v isti uri → korelirano odpoved omrezja | **1.784** |
| **Komunikacijska napaka (comms)** | Izolirana anomalija, kjer je 60%+ meritev blizu nic (< 0.01) → izguba podatkov | **352** |
| **Druga anomalija (other)** | Izolirana anomalija z nenicnimi, a nenavadnimi vrednostmi → napetostna nihanja, napake senzorjev ipd. | **765** |
| **Skupaj** | | **2.901** |

### Logika klasifikacije:

1. **Izpad omrezja**: Ce v doloceni uri vec kot 8% vseh merilnikov hkrati kaze anomalijo, gre za koreliran izpad v distribucijskem omrezju — dejanski izpad napajanja.

2. **Komunikacijska napaka**: Ce je anomalija izolirana (prizadet le en merilnik) in so meritve med dogodkom vecinoma nicne (60%+ vrednosti ≤ 0.01), gre verjetno za izgubo komunikacije med merilnikom in sistemom.

3. **Druga anomalija**: Ce je anomalija izolirana, vendar meritve niso nicne (ampak nenavadne), gre za druge nenavadne pojave v meritvah — napetostna nihanja, delna obremenitev, napake senzorjev ipd.

---

## 6. Kazalniki zanesljivosti (KPI)

| KPI | Vrednost | Pomen |
|---|---|---|
| **SAIDI** | **322.49 ur/uporabnik** | Povprecno skupno trajanje izpadov na merilnik |
| **SAIFI** | **8.92 prekinitev/uporabnik** | Povprecno stevilo izpadov na merilnik |

SAIDI in SAIFI se izracunavata samo iz dogodkov tipa "izpad omrezja" (ne komunikacijskih napak ali drugih anomalij), skladno s standardno metodologijo zanesljivosti elektroenergetskih sistemov.

---

## 7. Tehnicni sklad

| Komponenta | Tehnologija |
|---|---|
| **Backend** | Python, FastAPI |
| **ML model** | scikit-learn (RandomForestClassifier) |
| **Znacilke** | pandas, numpy |
| **Frontend** | React + TypeScript, Vite |
| **Vizualizacija** | CSS animacije, SVG ikone |

---

## 8. Sklepna ocena

Model **deluje zelo dobro**:
- Skoraj popolna preciznost pomeni, da nadzorna plosca prikazuje dejanske probleme, ne suma
- Visok priklic pomeni, da zelo malo anomalij ostane neodkritih
- Trirazredna klasifikacija daje operativno uporaben vpogled — locimo med dejanskimi problemi v omrezju, tezavami s komunikacijsko infrastrukturo in drugimi meritvenimi anomalijami
- Kazalnika SAIDI/SAIFI zagotavljata standardizirane kazalnike zanesljivosti, ki jih energetski sektor uporablja za primerjalno analizo

---


