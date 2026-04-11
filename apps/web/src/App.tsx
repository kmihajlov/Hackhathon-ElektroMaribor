import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const API = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
const PAGE_SIZE = 30

/* ---------- nav sections ---------- */
const NAV_ITEMS = [
  { id: 'pregled', label: 'Pregled' },
  { id: 'klasifikacija', label: 'Klasifikacija' },
  { id: 'vizualizacija', label: 'Vizualizacija' },
  { id: 'merilniki', label: 'Merilniki' },
  { id: 'dogodki', label: 'Dogodki' },
] as const

/* ---------- types ---------- */
interface KPI { saidi_hours: number; saifi: number; n_meters: number }
interface Classification { total: number; n_outage: number; n_comms: number; n_other: number }
interface Summary { ready: boolean; message?: string; kpi?: KPI; classification?: Classification }
interface MeterItem { meter_id: string; n_incidents: number; total_hours: number; n_outage: number; n_comms: number; n_other: number; longest_hours: number }
interface Incident { id: string; meter_id: string; start_ts: string; end_ts: string; duration_hours: number; kind: string; confidence: number; peak_grid_fraction: number }

/* ---------- SVG icons (Lucide-style) ---------- */
const Icon = ({ d, ...p }: { d: string } & React.SVGProps<SVGSVGElement>) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d={d} />
  </svg>
)
const Icons = {
  clock: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  zap: <Icon d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />,
  barChart: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
  alert: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  clipboard: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>,
}

/* ---------- animated number ---------- */
function AnimNum({ value, decimals = 0, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const [display, setDisplay] = useState(0)
  const raf = useRef(0)
  useEffect(() => {
    const dur = 1400, t0 = performance.now()
    function tick(now: number) {
      const p = Math.min((now - t0) / dur, 1)
      setDisplay(value * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
  }, [value])
  return <>{display.toFixed(decimals)}{suffix}</>
}

/* ---------- classification split bar ---------- */
function ClassificationBar({ outage, comms, other }: { outage: number; comms: number; other: number }) {
  const total = outage + comms + other
  const pO = total > 0 ? (outage / total) * 100 : 0
  const pC = total > 0 ? (comms / total) * 100 : 0
  const pX = total > 0 ? (other / total) * 100 : 0
  return (
    <div className="cls-wrap">
      <div className="cls-cards">
        <div className="cls-card cls-outage-card">
          <div className="cls-icon-wrap cls-icon-outage">
            <Icon d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
          </div>
          <span className="cls-num"><AnimNum value={outage} /></span>
          <span className="cls-label">Izpadi omrezja</span>
        </div>
        <div className="cls-divider" />
        <div className="cls-card cls-comms-card">
          <div className="cls-icon-wrap cls-icon-comms">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
          </div>
          <span className="cls-num"><AnimNum value={comms} /></span>
          <span className="cls-label">Komunikacijske napake</span>
        </div>
        <div className="cls-divider" />
        <div className="cls-card cls-other-card">
          <div className="cls-icon-wrap cls-icon-other">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          </div>
          <span className="cls-num"><AnimNum value={other} /></span>
          <span className="cls-label">Druge anomalije</span>
        </div>
      </div>
      <div className="cls-bar-section">
        <div className="cls-bar cls-bar-3">
          <div className="cls-bar-outage" style={{ width: `${pO}%` }} />
          <div className="cls-bar-comms" style={{ width: `${pC}%` }} />
          <div className="cls-bar-other" style={{ width: `${pX}%` }} />
        </div>
        <div className="cls-bar-labels cls-bar-labels-3">
          <span className="cls-pct-outage">{pO.toFixed(1)}% izpadi</span>
          <span className="cls-pct-comms">{pC.toFixed(1)}% komunikacija</span>
          <span className="cls-pct-other">{pX.toFixed(1)}% druge</span>
        </div>
      </div>
    </div>
  )
}

/* ---------- meter distribution chart ---------- */
function MeterDistribution({ meters, totalMeters }: { meters: MeterItem[]; totalMeters: number }) {
  const buckets = useMemo(() => {
    const defs = [
      { label: '0 dogodkov', min: 0, max: 0 },
      { label: '1 – 5', min: 1, max: 5 },
      { label: '6 – 20', min: 6, max: 20 },
      { label: '21 – 50', min: 21, max: 50 },
      { label: '50+', min: 51, max: Infinity },
    ]
    const withIncidents = new Set(meters.map(m => m.meter_id))
    return defs.map(b => {
      let count: number
      if (b.min === 0) {
        count = totalMeters - withIncidents.size
      } else {
        count = meters.filter(m => m.n_incidents >= b.min && m.n_incidents <= b.max).length
      }
      return { ...b, count }
    })
  }, [meters, totalMeters])
  const maxCount = Math.max(...buckets.map(b => b.count), 1)
  return (
    <div className="dist-chart">
      {buckets.map((b, i) => (
        <div key={b.label} className="dist-row fade-up" style={{ animationDelay: `${i * 60}ms` }}>
          <span className="dist-label">{b.label}</span>
          <div className="dist-track">
            <div className="dist-fill" style={{ '--w': `${(b.count / maxCount) * 100}%` } as React.CSSProperties} />
          </div>
          <span className="dist-count">{b.count}</span>
        </div>
      ))}
    </div>
  )
}

/* ---------- top meters stacked bar ---------- */
function TopMetersChart({ meters }: { meters: MeterItem[] }) {
  const top = meters.slice(0, 10)
  const maxN = Math.max(...top.map(m => m.n_incidents), 1)
  return (
    <div className="stacked-chart">
      {top.map((m, i) => {
        const outPct = (m.n_outage / maxN) * 100
        const comPct = (m.n_comms / maxN) * 100
        const othPct = (m.n_other / maxN) * 100
        return (
          <div key={m.meter_id} className="stacked-row fade-up" style={{ animationDelay: `${i * 50}ms` }}>
            <span className="stacked-id">m{m.meter_id}</span>
            <div className="stacked-track">
              <div className="stacked-outage" style={{ width: `${outPct}%` }} />
              <div className="stacked-comms" style={{ width: `${comPct}%` }} />
              <div className="stacked-other" style={{ width: `${othPct}%` }} />
            </div>
            <span className="stacked-num">{m.n_incidents}</span>
          </div>
        )
      })}
      <div className="stacked-legend">
        <span className="stacked-leg-item"><span className="dot dot-outage" /> Izpadi</span>
        <span className="stacked-leg-item"><span className="dot dot-comms" /> Komunikacija</span>
        <span className="stacked-leg-item"><span className="dot dot-other" /> Druge</span>
      </div>
    </div>
  )
}

/* ---------- loading skeleton ---------- */
function Skeleton() {
  return (
    <div className="skeleton-wrap">
      <div className="sk-banner">
        <div className="spinner-lg" />
        <h2>Analiza podatkov poteka …</h2>
        <p>Model se uci na oznacenih podatkih in napoveduje anomalije na celotnem naboru 200 merilnikov.</p>
        <div className="sk-progress"><div className="sk-progress-bar" /></div>
      </div>
      <div className="sk-cards">{[...Array(5)].map((_, i) => <div key={i} className="sk-card shimmer" />)}</div>
      <div className="sk-block shimmer" />
    </div>
  )
}

/* ---------- pagination ---------- */
function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null
  const pages: (number | '...')[] = []
  const add = (n: number) => { if (n >= 0 && n < totalPages && !pages.includes(n)) pages.push(n) }
  add(0); if (page > 2) pages.push('...')
  for (let i = Math.max(1, page - 1); i <= Math.min(totalPages - 2, page + 1); i++) add(i)
  if (page < totalPages - 3) pages.push('...')
  if (totalPages > 1) add(totalPages - 1)
  return (
    <div className="pagination">
      <button className="pg-btn" disabled={page === 0} onClick={() => onPage(page - 1)}>
        <svg width="16" height="16" viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      {pages.map((p, i) => p === '...' ? <span key={`e${i}`} className="pg-ellipsis">…</span> : <button key={p} className={`pg-num ${p === page ? 'pg-active' : ''}`} onClick={() => onPage(p)}>{p + 1}</button>)}
      <button className="pg-btn" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>
        <svg width="16" height="16" viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      <span className="pg-info">Stran {page + 1} od {totalPages}</span>
    </div>
  )
}

/* ========== APP ========== */
export default function App() {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [meters, setMeters] = useState<MeterItem[]>([])
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [kindFilter, setKindFilter] = useState('all')
  const [meterSearch, setMeterSearch] = useState('')
  const [incidentSearch, setIncidentSearch] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [activeSection, setActiveSection] = useState<string>('pregled')

  useEffect(() => {
    if (!loaded) return
    const ids = NAV_ITEMS.map(n => n.id)
    const offset = 120

    function onScroll() {
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= offset) current = id
      }
      setActiveSection(current)
    }

    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [loaded])

  const scrollTo = (id: string) => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  useEffect(() => {
    let cancelled = false
    async function check() {
      try {
        const s = (await (await fetch(`${API}/summary`)).json()) as Summary
        if (cancelled) return
        setSummary(s)
        if (s.ready) {
          clearInterval(interval)
          const [mR, iR] = await Promise.all([
            fetch(`${API}/meters`).then(r => r.json()),
            fetch(`${API}/incidents?limit=${PAGE_SIZE}`).then(r => r.json()),
          ])
          if (!cancelled) { setMeters(mR.items); setIncidents(iR.items); setTotal(iR.total); setLoaded(true) }
        }
      } catch {
        /* omrežje / API ni na voljo med čakanjem */
      }
    }
    const interval = setInterval(() => { void check() }, 2500)
    void check()
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  const fetchIncidents = useCallback(async (k: string, p: number, m?: string, df?: string, dt?: string) => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(p * PAGE_SIZE) })
    if (k !== 'all') params.set('kind', k)
    if (m) params.set('meter', m)
    if (df) params.set('date_from', df)
    if (dt) params.set('date_to', dt)
    try {
      const j = await (await fetch(`${API}/incidents?${params}`)).json()
      setIncidents(j.items)
      setTotal(j.total)
    } catch {
      /* napaka pri nalaganju dogodkov */
    }
  }, [])

  useEffect(() => {
    if (!loaded) return
    const t = setTimeout(() => {
      void fetchIncidents(kindFilter, page, incidentSearch || undefined, dateFrom || undefined, dateTo || undefined)
    }, 0)
    return () => clearTimeout(t)
  }, [loaded, kindFilter, page, incidentSearch, dateFrom, dateTo, fetchIncidents])

  const kpi = summary?.kpi
  const cls = summary?.classification
  const maxHours = meters.length > 0 ? meters[0].total_hours : 1
  const filteredMeters = meterSearch ? meters.filter(m => m.meter_id.includes(meterSearch) || `m${m.meter_id}`.includes(meterSearch.toLowerCase())) : meters
  const topMeters = filteredMeters.slice(0, 25)
  const totalPages = Math.ceil(total / PAGE_SIZE)
  const totalAffected = meters.filter(m => m.n_incidents > 0).length

  const kpiCards = kpi && cls ? [
    { label: 'SAIDI', value: kpi.saidi_hours, dec: 2, unit: 'ur / uporabnik', accent: true, icon: Icons.clock },
    { label: 'SAIFI', value: kpi.saifi, dec: 2, unit: 'prekinitev / uporabnik', accent: true, icon: Icons.zap },
    { label: 'Merilnikov', value: kpi.n_meters, dec: 0, unit: 'analiziranih', accent: false, icon: Icons.barChart },
    { label: 'Prizadetih', value: totalAffected, dec: 0, unit: 'merilnikov z anomalijo', accent: false, icon: Icons.alert },
    { label: 'Dogodkov', value: cls.total, dec: 0, unit: 'zaznanih skupaj', accent: false, icon: Icons.clipboard },
  ] : []

  return (
    <div className="app">
      {/* animated background */}
      <div className="bg-layer" aria-hidden="true">
        {/* LEFT side */}
        <div className="side-panel side-left">
          <div className="power-line pl-1">
            <div className="pl-wire" />
            <div className="pl-pulse pp-1" /><div className="pl-pulse pp-2" /><div className="pl-pulse pp-3" />
          </div>
          <div className="power-line pl-2">
            <div className="pl-wire" />
            <div className="pl-pulse pp-4" /><div className="pl-pulse pp-5" />
          </div>
        </div>
        {/* RIGHT side */}
        <div className="side-panel side-right">
          <div className="power-line pl-3">
            <div className="pl-wire" />
            <div className="pl-pulse pp-6" /><div className="pl-pulse pp-7" /><div className="pl-pulse pp-8" />
          </div>
          <div className="power-line pl-4">
            <div className="pl-wire" />
            <div className="pl-pulse pp-9" /><div className="pl-pulse pp-10" />
          </div>
        </div>
      </div>

      <header className="header">
        <div className="header-brand">
          <img src="/logo.png" alt="Elektro Maribor" className="logo" />
          <div>
            <h1>Analiza izpadov NN omrezja</h1>
            <p className="subtitle">Samodejno zaznavanje motenj v elektrodistribucijskem omrezju</p>
          </div>
        </div>
        {loaded && (
          <nav className="header-nav">
            {NAV_ITEMS.map(n => (
              <button key={n.id} className={`nav-link ${activeSection === n.id ? 'nav-active' : ''}`} onClick={() => scrollTo(n.id)}>
                {n.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="main">
        {!loaded && <Skeleton />}

        {loaded && kpi && cls && (
          <>
            {/* ---- KPI ---- */}
            <section id="pregled" className="kpi-row">
              {kpiCards.map((c, i) => (
                <div key={c.label} className={`kpi-card fade-up ${c.accent ? 'accent' : ''}`} style={{ animationDelay: `${i * 80}ms` }}>
                  <div className={`kpi-icon ${c.accent ? 'kpi-icon-accent' : ''}`}>{c.icon}</div>
                  <span className="kpi-label">{c.label}</span>
                  <span className="kpi-value"><AnimNum value={c.value} decimals={c.dec} /></span>
                  <span className="kpi-unit">{c.unit}</span>
                </div>
              ))}
            </section>

            {/* ---- Classification + distribution ---- */}
            <section id="klasifikacija" className="two-col fade-up" style={{ animationDelay: '400ms' }}>
              <div className="card">
                <h3>Klasifikacija dogodkov</h3>
                <ClassificationBar outage={cls.n_outage} comms={cls.n_comms} other={cls.n_other} />
              </div>
              <div className="card">
                <h3>Porazdelitev merilnikov po stevilu dogodkov</h3>
                <MeterDistribution meters={meters} totalMeters={kpi.n_meters} />
              </div>
            </section>

            {/* ---- Top meters stacked + summary ---- */}
            <section id="vizualizacija" className="two-col fade-up" style={{ animationDelay: '500ms' }}>
              <div className="card">
                <h3>Top 10 merilnikov po stevilu dogodkov</h3>
                <TopMetersChart meters={meters} />
              </div>
              <div className="card">
                <h3>Povzetek analize</h3>
                <div className="summary-stats">
                  <div className="stat-item">
                    <span className="stat-num">{kpi.n_meters}</span>
                    <span className="stat-desc">merilnikov analiziranih</span>
                  </div>
                  <div className="stat-item highlight">
                    <span className="stat-num">{totalAffected}</span>
                    <span className="stat-desc">merilnikov z zaznano anomalijo</span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-num">{kpi.n_meters - totalAffected}</span>
                    <span className="stat-desc">merilnikov brez motenj</span>
                  </div>
                  <div className="stat-bar-wrap">
                    <div className="stat-bar"><div className="stat-bar-fill" style={{ width: `${(totalAffected / kpi.n_meters) * 100}%` }} /></div>
                    <span className="stat-bar-label">{((totalAffected / kpi.n_meters) * 100).toFixed(1)}% merilnikov prizadetih</span>
                  </div>
                </div>
              </div>
            </section>

            {/* ---- Meters ---- */}
            <section id="merilniki" className="card meters-section fade-up" style={{ animationDelay: '600ms' }}>
              <div className="section-toolbar">
                <h3>Prizadeti merilniki <span className="count-badge">{filteredMeters.length}</span></h3>
                <div className="search-box">
                  <svg className="search-icon" width="16" height="16" viewBox="0 0 16 16"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
                  <input type="text" placeholder="Iskanje merilnika …" value={meterSearch} onChange={e => setMeterSearch(e.target.value)} />
                  {meterSearch && <button className="search-clear" onClick={() => setMeterSearch('')}>&times;</button>}
                </div>
              </div>
              <div className="meters-list">
                {topMeters.map((m, i) => (
                  <div key={m.meter_id} className="meter-row fade-up" style={{ animationDelay: `${i * 25}ms` }}>
                    <span className="meter-id">m{m.meter_id}</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ '--w': `${(m.total_hours / maxHours) * 100}%` } as React.CSSProperties} />
                    </div>
                    <span className="meter-hours">{m.total_hours} h</span>
                    <span className="meter-count">{m.n_incidents} dog.</span>
                    <div className="meter-tags">
                      {m.n_outage > 0 && <span className="badge-outage">{m.n_outage} izp.</span>}
                      {m.n_comms > 0 && <span className="badge-comms">{m.n_comms} kom.</span>}
                      {m.n_other > 0 && <span className="badge-other">{m.n_other} dr.</span>}
                    </div>
                    <button className="meter-detail-btn" onClick={() => { setIncidentSearch(m.meter_id); setKindFilter('all'); setPage(0) }} title="Prikazi dogodke">→</button>
                  </div>
                ))}
                {topMeters.length === 0 && <p className="empty-text">Ni zadetkov.</p>}
              </div>
            </section>

            {/* ---- Incidents ---- */}
            <section id="dogodki" className="card incidents-section fade-up" style={{ animationDelay: '700ms' }}>
              <div className="section-toolbar">
                <h3>Podrobnosti dogodkov <span className="count-badge">{total}</span></h3>
                <div className="toolbar-controls">
                  <div className="search-box">
                    <svg className="search-icon" width="16" height="16" viewBox="0 0 16 16"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
                    <input type="text" placeholder="Iskanje po merilniku …" value={incidentSearch} onChange={e => { setIncidentSearch(e.target.value); setPage(0) }} />
                    {incidentSearch && <button className="search-clear" onClick={() => { setIncidentSearch(''); setPage(0) }}>&times;</button>}
                  </div>
                  <div className="date-range">
                    <label className="date-label">Od</label>
                    <input type="date" className="date-input" min="2025-03-01" max="2025-09-30" value={dateFrom}
                      onFocus={e => { if (!dateFrom) e.target.value = '2025-03-01' }}
                      onBlur={e => { if (!dateFrom) e.target.value = '' }}
                      onChange={e => { setDateFrom(e.target.value); setPage(0) }} />
                    <label className="date-label">Do</label>
                    <input type="date" className="date-input" min="2025-03-01" max="2025-09-30" value={dateTo}
                      onFocus={e => { if (!dateTo) e.target.value = '2025-09-30' }}
                      onBlur={e => { if (!dateTo) e.target.value = '' }}
                      onChange={e => { setDateTo(e.target.value); setPage(0) }} />
                    {(dateFrom || dateTo) && <button className="date-clear" onClick={() => { setDateFrom(''); setDateTo(''); setPage(0) }}>&times;</button>}
                  </div>
                  <div className="filter-pills">
                    {(['all', 'outage', 'comms', 'other'] as const).map(k => (
                      <button key={k} className={`pill ${kindFilter === k ? 'pill-active' : ''} pill-${k}`} onClick={() => { setKindFilter(k); setPage(0) }}>
                        {k === 'all' ? 'Vsi' : k === 'outage' ? 'Izpadi' : k === 'comms' ? 'Komunikacija' : 'Druge'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="table-wrapper">
                <table>
                  <thead><tr><th>Merilnik</th><th>Vrsta</th><th>Zacetek</th><th>Konec</th><th>Trajanje</th><th>Zaupanje</th><th>Socasnost</th></tr></thead>
                  <tbody>
                    {incidents.map(inc => (
                      <tr key={inc.id}>
                        <td><strong>m{inc.meter_id}</strong></td>
                        <td><span className={`badge-kind ${inc.kind === 'outage' ? 'badge-outage' : inc.kind === 'comms' ? 'badge-comms' : 'badge-other'}`}>{inc.kind === 'outage' ? 'Izpad' : inc.kind === 'comms' ? 'Komunikacija' : 'Druga anomalija'}</span></td>
                        <td className="td-mono">{new Date(inc.start_ts).toLocaleString('sl-SI')}</td>
                        <td className="td-mono">{new Date(inc.end_ts).toLocaleString('sl-SI')}</td>
                        <td><span className="dur-pill">{inc.duration_hours} h</span></td>
                        <td>
                          <div className="conf-wrap" data-tip={`${(inc.confidence * 100).toFixed(1)}%`}>
                            <div className="conf-bar"><div className="conf-fill" style={{ width: `${inc.confidence * 100}%` }} /></div>
                          </div>
                        </td>
                        <td>{(inc.peak_grid_fraction * 100).toFixed(1)}%</td>
                      </tr>
                    ))}
                    {incidents.length === 0 && <tr><td colSpan={7} className="empty-row">Ni dogodkov za prikaz.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="table-footer">
                <span className="results-info">Prikazanih {Math.min(page * PAGE_SIZE + 1, total)}–{Math.min((page + 1) * PAGE_SIZE, total)} od {total}</span>
                <Pagination page={page} totalPages={totalPages} onPage={setPage} />
              </div>
            </section>
          </>
        )}
      </main>
      <footer className="footer"><span>Elektro Maribor d.d. · Hackathon 2026</span><a href={`${API}/docs`} target="_blank" rel="noreferrer">API dokumentacija</a></footer>
    </div>
  )
}
