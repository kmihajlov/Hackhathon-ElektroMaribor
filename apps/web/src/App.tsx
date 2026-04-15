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
interface Classification { total: number; n_outage: number; n_comms: number; n_other: number; n_dead_meter: number }
interface Summary { ready: boolean; message?: string; kpi?: KPI; classification?: Classification }
interface MeterItem { meter_id: string; n_incidents: number; total_hours: number; n_outage: number; n_comms: number; n_other: number; n_dead_meter: number; longest_hours: number }
interface Incident { id: string; meter_id: string; start_ts: string; end_ts: string; duration_hours: number; kind: string; confidence: number; peak_grid_fraction: number }
interface HourlyReading { ts: string; value: number; anomaly: number; kind: string; confidence: number }
interface MeterStats { meter_id: string; n_readings: number; n_zero: number; avg_nonzero: number; max_value: number; n_anomaly_hours: number; anomaly_pct: number }
interface MeterDetail { stats: MeterStats; readings: HourlyReading[] }

/* ---------- SVG icons (Lucide-style) ---------- */
const Icon = ({ d, ...p }: { d: string } & React.SVGProps<SVGSVGElement>) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d={d} />
  </svg>
)
const Icons = {
  /* main KPI cards */
  clock: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  zap: <Icon d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />,
  barChart: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
  alert: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  clipboard: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>,
  /* meter detail stat cards — unique per metric */
  database: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>,
  activity: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>,
  trendUp: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>,
  powerOff: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18.36 6.64a9 9 0 11-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>,
  shieldAlert: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
  percent: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>,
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
function ClassificationBar({ outage, comms, dead, other }: { outage: number; comms: number; dead: number; other: number }) {
  const total = outage + comms + dead + other
  const pO = total > 0 ? (outage / total) * 100 : 0
  const pC = total > 0 ? (comms / total) * 100 : 0
  const pD = total > 0 ? (dead / total) * 100 : 0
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
        <div className="cls-card cls-dead-card">
          <div className="cls-icon-wrap cls-icon-dead">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18.36 6.64a9 9 0 11-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
          </div>
          <span className="cls-num"><AnimNum value={dead} /></span>
          <span className="cls-label">Prekinitev delovanja</span>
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
          <div className="cls-bar-dead" style={{ width: `${pD}%` }} />
          <div className="cls-bar-other" style={{ width: `${pX}%` }} />
        </div>
        <div className="cls-bar-labels cls-bar-labels-3">
          <span className="cls-pct-outage">{pO.toFixed(1)}% izpadi</span>
          <span className="cls-pct-comms">{pC.toFixed(1)}% komunikacija</span>
          <span className="cls-pct-dead">{pD.toFixed(1)}% prekinitev</span>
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
  const top = [...meters].sort((a, b) => b.n_incidents - a.n_incidents).slice(0, 10)
  const maxN = Math.max(...top.map(m => m.n_incidents), 1)
  const segmentStyle = (pct: number, count: number): React.CSSProperties => ({
    width: `${pct}%`,
    minWidth: count > 0 ? '3px' : '0',
  })
  return (
    <div className="stacked-chart">
      {top.map((m, i) => {
        const outPct = (m.n_outage / maxN) * 100
        const comPct = (m.n_comms / maxN) * 100
        const deadPct = (m.n_dead_meter / maxN) * 100
        const othPct = (m.n_other / maxN) * 100
        return (
          <div key={m.meter_id} className="stacked-row fade-up" style={{ animationDelay: `${i * 50}ms` }}>
            <span className="stacked-id">m{m.meter_id}</span>
            <div className="stacked-track">
              <div className="stacked-outage" style={segmentStyle(outPct, m.n_outage)} />
              <div className="stacked-comms" style={segmentStyle(comPct, m.n_comms)} />
              <div className="stacked-dead" style={segmentStyle(deadPct, m.n_dead_meter)} />
              <div className="stacked-other" style={segmentStyle(othPct, m.n_other)} />
            </div>
            <span className="stacked-num">{m.n_incidents}</span>
          </div>
        )
      })}
      <div className="stacked-legend">
        <span className="stacked-leg-item"><span className="dot dot-outage" /> Izpadi</span>
        <span className="stacked-leg-item"><span className="dot dot-comms" /> Komunikacija</span>
        <span className="stacked-leg-item"><span className="dot dot-dead" /> Prekinitev</span>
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

/* ---------- kind color helpers ---------- */
const KIND_COLOR: Record<string, string> = {
  normal: 'var(--surface)',
  outage: '#EF9A9A',
  comms: '#FFF176',
  other: '#CE93D8',
  dead_meter: '#EFEBE9',
}
const PIE_COLOR: Record<string, string> = {
  normal:   '#A5D6A7',
  outage:   '#EF9A9A',
  comms:    '#FFF176',
  other:    '#CE93D8',
  dead_meter: '#BCAAA4',
  nodata:   '#BDBDBD',
}
const KIND_LABEL: Record<string, string> = {
  normal: 'Normalno',
  outage: 'Izpad',
  comms: 'Komunikacijska napaka',
  other: 'Druga anomalija',
  dead_meter: 'Prekinitev delovanja',
}

/* ---------- daily timeline area chart ---------- */
const MONTH_LABELS = ['Mar', 'Apr', 'Maj', 'Jun', 'Jul', 'Avg', 'Sep']
const ANOMALY_BAND: Record<string, string> = {
  outage: 'rgba(211,47,47,.18)',
  comms: 'rgba(255,179,0,.18)',
  other: 'rgba(126,87,194,.18)',
  dead_meter: 'rgba(141,110,99,.18)',
}

interface DayAgg { date: string; avg: number; kinds: Set<string> }

function DailyTimeline({ readings }: { readings: HourlyReading[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const days: DayAgg[] = useMemo(() => {
    const map = new Map<string, { sum: number; n: number; kinds: Set<string> }>()
    for (const r of readings) {
      const d = r.ts.slice(0, 10)
      let entry = map.get(d)
      if (!entry) { entry = { sum: 0, n: 0, kinds: new Set() }; map.set(d, entry) }
      entry.sum += r.value
      entry.n += 1
      if (r.anomaly) entry.kinds.add(r.kind)
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, e]) => ({ date, avg: e.n > 0 ? e.sum / e.n : 0, kinds: e.kinds }))
  }, [readings])

  if (days.length < 2) return null

  const W = 900, H = 240, padL = 52, padR = 16, padT = 16, padB = 36
  const chartW = W - padL - padR
  const chartH = H - padT - padB
  const maxY = Math.max(...days.map(d => d.avg), 1)
  const barW = chartW / days.length

  const toX = (i: number) => padL + i * barW + barW / 2
  const toY = (v: number) => padT + chartH - (v / maxY) * chartH

  const areaPath = days.map((d, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(d.avg).toFixed(1)}`).join(' ')
  const fillPath = `${areaPath} L${toX(days.length - 1).toFixed(1)},${(padT + chartH).toFixed(1)} L${toX(0).toFixed(1)},${(padT + chartH).toFixed(1)} Z`

  const yTicks = 5
  const yStep = maxY / yTicks

  const monthStarts: { label: string; x: number }[] = []
  let prevMonth = ''
  days.forEach((d, i) => {
    const m = d.date.slice(5, 7)
    if (m !== prevMonth) {
      const mIdx = parseInt(m, 10) - 3
      if (mIdx >= 0 && mIdx < MONTH_LABELS.length) {
        monthStarts.push({ label: MONTH_LABELS[mIdx], x: toX(i) })
      }
      prevMonth = m
    }
  })

  const hDay = hoverIdx !== null ? days[hoverIdx] : null

  return (
    <div className="timeline-card card fade-up">
      <h3>Dnevni profil porabe</h3>
      <div className="timeline-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} className="timeline-svg" onMouseLeave={() => setHoverIdx(null)}>
          {/* anomaly band rects */}
          {days.map((d, i) => {
            if (d.kinds.size === 0) return null
            const kind = d.kinds.has('outage') ? 'outage' : d.kinds.has('comms') ? 'comms' : d.kinds.has('dead_meter') ? 'dead_meter' : 'other'
            return <rect key={i} x={padL + i * barW} y={padT} width={barW} height={chartH} fill={ANOMALY_BAND[kind]} />
          })}

          {/* Y grid lines + labels */}
          {Array.from({ length: yTicks + 1 }, (_, i) => {
            const val = i * yStep
            const y = toY(val)
            return (
              <g key={i}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--border)" strokeWidth="0.5" strokeDasharray={i === 0 ? 'none' : '4 3'} />
                <text x={padL - 6} y={y + 3.5} textAnchor="end" fill="var(--text-secondary)" fontSize="9">{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(0)}</text>
              </g>
            )
          })}

          {/* area fill */}
          <path d={fillPath} fill="url(#areaGrad)" />
          {/* line */}
          <path d={areaPath} fill="none" stroke="#43A047" strokeWidth="2" strokeLinejoin="round" />

          {/* gradient def */}
          <defs>
            <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#66BB6A" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#66BB6A" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* X axis month labels */}
          {monthStarts.map(m => (
            <text key={m.label} x={m.x} y={H - 6} fill="var(--text-secondary)" fontSize="10" fontWeight="600">{m.label}</text>
          ))}

          {/* invisible hover rects */}
          {days.map((_, i) => (
            <rect key={i} x={padL + i * barW} y={padT} width={barW} height={chartH} fill="transparent"
              onMouseEnter={() => setHoverIdx(i)} />
          ))}

          {/* hover indicator */}
          {hoverIdx !== null && (
            <>
              <line x1={toX(hoverIdx)} y1={padT} x2={toX(hoverIdx)} y2={padT + chartH} stroke="var(--text-secondary)" strokeWidth="1" strokeDasharray="4 2" />
              <circle cx={toX(hoverIdx)} cy={toY(days[hoverIdx].avg)} r="4.5" fill="#43A047" stroke="#fff" strokeWidth="2" />
            </>
          )}
        </svg>

        {/* HTML tooltip */}
        {hDay && hoverIdx !== null && (
          <div className="tl-tooltip" style={{ left: `${(toX(hoverIdx) / W) * 100}%`, top: `${(toY(hDay.avg) / H) * 100 - 6}%` }}>
            <strong>{hDay.date.slice(8, 10)}.{hDay.date.slice(5, 7)}.{hDay.date.slice(0, 4)}</strong>
            <span>{hDay.avg.toFixed(1)} W povp.</span>
            {hDay.kinds.size > 0 && (
              <span className="tl-tip-kinds">
                {[...hDay.kinds].map(k => KIND_LABEL[k] ?? k).join(', ')}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="tl-legend">
        <span><span className="hm-dot" style={{ background: 'rgba(211,47,47,.35)' }} /> Izpad</span>
        <span><span className="hm-dot" style={{ background: 'rgba(255,179,0,.35)' }} /> Komunikacija</span>
        <span><span className="hm-dot" style={{ background: 'rgba(141,110,99,.35)' }} /> Prekinitev</span>
        <span><span className="hm-dot" style={{ background: 'rgba(126,87,194,.35)' }} /> Druge</span>
        <span><span className="hm-dot" style={{ background: '#43A047', borderRadius: '50%' }} /> Poraba (W)</span>
      </div>
    </div>
  )
}

/* ---------- SVG pie chart ---------- */
function PieChart({ readings }: { readings: HourlyReading[] }) {
  const [hover, setHover] = useState<{ label: string; value: number; pct: number; x: number; y: number } | null>(null)

  const slices = useMemo(() => {
    let normal = 0, outage = 0, comms = 0, dead = 0, other = 0
    const days = new Set<string>()
    for (const r of readings) {
      days.add(r.ts.slice(0, 10))
      if (!r.anomaly) normal++
      else if (r.kind === 'outage') outage++
      else if (r.kind === 'comms') comms++
      else if (r.kind === 'dead_meter') dead++
      else other++
    }
    const totalPossible = days.size * 24
    const noData = Math.max(0, totalPossible - readings.length)
    const total = totalPossible || 1
    return [
      { label: 'Normalno',   value: normal,  color: PIE_COLOR.normal },
      { label: 'Izpad',      value: outage,  color: PIE_COLOR.outage },
      { label: 'Komunikacija', value: comms, color: PIE_COLOR.comms },
      { label: 'Prekinitev delovanja', value: dead, color: PIE_COLOR.dead_meter },
      { label: 'Druge',      value: other,   color: PIE_COLOR.other },
      { label: 'Ni podatka', value: noData,  color: PIE_COLOR.nodata },
    ].map(s => ({ ...s, pct: s.value / total }))
  }, [readings])

  const cx = 100, cy = 100, r = 92, holeR = 38, labelR = 62
  let angle = -Math.PI / 2
  const paths = slices.map(s => {
    const start = angle
    const sweep = s.pct * 2 * Math.PI
    angle += sweep
    if (sweep === 0) return null
    const x1 = cx + r * Math.cos(start), y1 = cy + r * Math.sin(start)
    const x2 = cx + r * Math.cos(angle), y2 = cy + r * Math.sin(angle)
    const large = sweep > Math.PI ? 1 : 0
    const mid = start + sweep / 2
    return {
      d: `M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${large},1 ${x2},${y2} Z`,
      color: s.color, label: s.label,
      value: s.value, pct: s.pct, mid,
      tx: cx + labelR * Math.cos(mid), ty: cy + labelR * Math.sin(mid),
    }
  })

  return (
    <div className="pie-wrap">
      <div className="pie-container">
        <svg viewBox="0 0 200 200" className="pie-svg"
          onMouseLeave={() => setHover(null)}>
          {paths.map((p, i) => p && (
            <path key={i} d={p.d} fill={p.color} stroke="#fff" strokeWidth="2"
              onMouseEnter={() => setHover({ label: p.label, value: p.value, pct: p.pct, x: p.tx, y: p.ty })} />
          ))}
          <circle cx={cx} cy={cy} r={holeR} fill="#fff" />
          {hover && hover.pct > 0 && (
            <g className="pie-tooltip-g" style={{ pointerEvents: 'none' }}>
              <rect x={hover.x - 44} y={hover.y - 22} width="88" height="32" rx="6" fill="#1A1A2E" opacity=".92" />
              <text x={hover.x} y={hover.y - 3} textAnchor="middle" fill="#fff" fontSize="8.5" fontWeight="700">{hover.label}</text>
              <text x={hover.x} y={hover.y + 7} textAnchor="middle" fill="rgba(255,255,255,.8)" fontSize="7.5">{hover.value} ur · {(hover.pct * 100).toFixed(1)}%</text>
            </g>
          )}
        </svg>
      </div>
    </div>
  )
}

/* ---------- per-meter heatmap (days × hours) ---------- */
function MeterHeatmap({ readings }: { readings: HourlyReading[] }) {
  const byDay = useMemo(() => {
    const map = new Map<string, HourlyReading[]>()
    for (const r of readings) {
      const d = r.ts.slice(0, 10)
      if (!map.has(d)) map.set(d, Array(24).fill(null))
      const h = parseInt(r.ts.slice(11, 13), 10)
      map.get(d)![h] = r
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [readings])

  if (byDay.length === 0) return <p className="empty-text">Ni podatkov.</p>

  return (
    <div className="heatmap-wrap">
      <div className="heatmap-hours">
        <span className="heatmap-corner" />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="heatmap-h-label">{h}</span>
        ))}
      </div>
      {byDay.map(([day, hours]) => (
        <div key={day} className="heatmap-row">
          <span className="heatmap-day-label">{day.slice(8, 10)}.{day.slice(5, 7)}</span>
          {hours.map((r, h) => (
            <div
              key={h}
              className="heatmap-cell"
              style={{ background: r ? (r.anomaly ? KIND_COLOR[r.kind] || PIE_COLOR.outage : PIE_COLOR.normal) : PIE_COLOR.nodata }}
              title={r ? `${day} ${String(h).padStart(2,'0')}:00\nMeritev: ${r.value.toFixed(1)} W\nVrsta: ${KIND_LABEL[r.kind] ?? r.kind}` : 'Ni podatka'}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

/* ---------- meter detail PAGE ---------- */
const DETAIL_PAGE_SIZE = 15

function MeterDetailPage({ initialId, onBack }: { initialId: string; onBack: () => void }) {
  const [searchInput, setSearchInput] = useState(`m${initialId}`)
  const [detail, setDetail] = useState<MeterDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [incPage, setIncPage] = useState(0)
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [incTotal, setIncTotal] = useState(0)
  const [activeId, setActiveId] = useState(initialId)
  const [kindFilter, setKindFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const fetchInc = useCallback(async (id: string, p: number, kind: string, df: string, dt: string) => {
    const params = new URLSearchParams({ meter: id, limit: String(DETAIL_PAGE_SIZE), offset: String(p * DETAIL_PAGE_SIZE) })
    if (kind !== 'all') params.set('kind', kind)
    if (df) params.set('date_from', df)
    if (dt) params.set('date_to', dt)
    try {
      const res = await fetch(`${API}/incidents?${params}`).then(r => r.json())
      setIncidents(res.items)
      setIncTotal(res.total)
    } catch { /* ignore */ }
  }, [])

  const loadMeter = useCallback(async (id: string) => {
    if (!id) return
    setLoading(true)
    setDetail(null)
    setIncidents([])
    setIncPage(0)
    setKindFilter('all')
    setDateFrom('')
    setDateTo('')
    try {
      const detailRes = await fetch(`${API}/meter/${id}/detail`).then(r => r.json())
      setDetail(detailRes)
      setActiveId(id)
      await fetchInc(id, 0, 'all', '', '')
    } catch { /* ignore */ }
    setLoading(false)
  }, [fetchInc])

  useEffect(() => {
    const t = setTimeout(() => { void loadMeter(initialId) }, 0)
    return () => clearTimeout(t)
  }, [initialId, loadMeter])

  useEffect(() => {
    if (!activeId) return
    const t = setTimeout(() => { void fetchInc(activeId, incPage, kindFilter, dateFrom, dateTo) }, 0)
    return () => clearTimeout(t)
  }, [activeId, incPage, kindFilter, dateFrom, dateTo, fetchInc])

  const handleSearch = () => {
    const id = searchInput.trim().replace(/^m/i, '')
    if (id) void loadMeter(id)
  }

  const s = detail?.stats
  const readings = detail?.readings ?? []
  const incTotalPages = Math.ceil(incTotal / DETAIL_PAGE_SIZE)

  const statCards = s ? [
    { label: 'Vseh meritev', value: s.n_readings, unit: 'ur podatkov', dec: 0, accent: false, icon: Icons.database },
    { label: 'Povp. meritev', value: s.avg_nonzero, unit: 'W (brez ničel)', dec: 1, accent: false, icon: Icons.activity },
    { label: 'Največja meritev', value: s.max_value, unit: 'W', dec: 1, accent: false, icon: Icons.trendUp },
    { label: 'Ur z vrednostjo 0', value: s.n_zero, unit: 'ur brez meritve', dec: 0, accent: false, icon: Icons.powerOff },
    { label: 'Anomalnih ur', value: s.n_anomaly_hours, unit: 'ur z anomalijo', dec: 0, accent: true, icon: Icons.shieldAlert },
    { label: 'Delež anomalij', value: s.anomaly_pct, unit: '% vseh meritev', dec: 1, accent: true, icon: Icons.percent },
  ] : []

  return (
    <div className="detail-page">
      <div className="detail-page-header">
        <button className="back-btn" onClick={onBack}>
          <svg width="16" height="16" viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          Nazaj
        </button>
        <h2>Analiza merilnika {activeId ? `m${activeId}` : ''}</h2>
        <div className="search-box md-page-search">
          <svg className="search-icon" width="16" height="16" viewBox="0 0 16 16"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
          <input type="text" placeholder="Iskanje merilnika …" value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleSearch() }} />
          {searchInput && <button className="search-clear" onClick={() => setSearchInput('')}>&times;</button>}
        </div>
        <button className="md-btn" onClick={handleSearch} disabled={loading}>{loading ? '…' : 'Išči'}</button>
        {detail && detail.stats.n_readings > 0 && (
          <a className="pdf-btn" href={`${API}/meter/${activeId}/report`} target="_blank" rel="noreferrer" title="Prenesi PDF poročilo">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg>
            PDF Poročilo
          </a>
        )}
      </div>

      <div className="detail-page-body">
        {loading && <div className="md-loading"><div className="spinner-lg" /></div>}

        {!loading && s && s.n_readings > 0 && (
          <>
            {/* KPI-style stat cards */}
            <section className="kpi-row">
              {statCards.map((c, i) => (
                <div key={c.label} className={`kpi-card fade-up ${c.accent ? 'accent' : ''}`} style={{ animationDelay: `${i * 60}ms` }}>
                  <div className={`kpi-icon ${c.accent ? 'kpi-icon-accent' : ''}`}>{c.icon}</div>
                  <span className="kpi-label">{c.label}</span>
                  <span className="kpi-value"><AnimNum value={c.value} decimals={c.dec} /></span>
                  <span className="kpi-unit">{c.unit}</span>
                </div>
              ))}
            </section>

            <DailyTimeline readings={readings} />

            <div className="card heatmap-card">
              <h3>Urni prikaz (vsak kvadrat = 1 ura)</h3>
              <div className="heatmap-pie-row">
                <div className="heatmap-scroll">
                  <MeterHeatmap readings={readings} />
                </div>
                <PieChart readings={readings} />
              </div>
              <div className="heatmap-legend-fixed">
                <span><span className="hm-dot" style={{background: PIE_COLOR.normal}} /> Normalno</span>
                <span><span className="hm-dot" style={{background: PIE_COLOR.outage}} /> Izpad</span>
                <span><span className="hm-dot" style={{background: PIE_COLOR.comms, border:'1px solid #ddd'}} /> Komunikacija</span>
                <span><span className="hm-dot" style={{background: PIE_COLOR.dead_meter}} /> Prekinitev</span>
                <span><span className="hm-dot" style={{background: PIE_COLOR.other}} /> Druge</span>
                <span><span className="hm-dot" style={{background: PIE_COLOR.nodata}} /> Ni podatka</span>
              </div>
            </div>

            <div className="card incidents-section">
              <div className="section-toolbar">
                <h3>Dogodki merilnika m{activeId} <span className="count-badge">{incTotal}</span></h3>
                <div className="toolbar-controls">
                  <div className="date-range">
                    <label className="date-label">Od</label>
                    <input type="date" className="date-input" min="2025-03-01" max="2025-09-30" value={dateFrom}
                      onFocus={e => { if (!dateFrom) e.target.value = '2025-03-01' }}
                      onBlur={e => { if (!dateFrom) e.target.value = '' }}
                      onChange={e => { setDateFrom(e.target.value); setIncPage(0) }} />
                    <label className="date-label">Do</label>
                    <input type="date" className="date-input" min="2025-03-01" max="2025-09-30" value={dateTo}
                      onFocus={e => { if (!dateTo) e.target.value = '2025-09-30' }}
                      onBlur={e => { if (!dateTo) e.target.value = '' }}
                      onChange={e => { setDateTo(e.target.value); setIncPage(0) }} />
                    {(dateFrom || dateTo) && <button className="date-clear" onClick={() => { setDateFrom(''); setDateTo(''); setIncPage(0) }}>&times;</button>}
                  </div>
                  <div className="filter-pills">
                    {(['all', 'outage', 'comms', 'dead_meter', 'other'] as const).map(k => (
                      <button key={k} className={`pill ${kindFilter === k ? 'pill-active' : ''} pill-${k}`}
                        onClick={() => { setKindFilter(k); setIncPage(0) }}>
                        {k === 'all' ? 'Vsi' : k === 'outage' ? 'Izpadi' : k === 'comms' ? 'Komunikacija' : k === 'dead_meter' ? 'Prekinitev' : 'Druge'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="table-wrapper">
                <table>
                  <thead><tr><th>Vrsta</th><th>Začetek</th><th>Konec</th><th>Trajanje</th><th>Zaupanje</th><th>Sočasnost</th></tr></thead>
                  <tbody>
                    {incidents.map(inc => (
                      <tr key={inc.id}>
                        <td><span className={`badge-kind ${inc.kind === 'outage' ? 'badge-outage' : inc.kind === 'comms' ? 'badge-comms' : inc.kind === 'dead_meter' ? 'badge-dead' : 'badge-other'}`}>{KIND_LABEL[inc.kind] ?? inc.kind}</span></td>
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
                    {incidents.length === 0 && <tr><td colSpan={6} className="empty-row">Ni dogodkov.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="table-footer">
                <span className="results-info">Prikazanih {incTotal === 0 ? 0 : Math.min(incPage * DETAIL_PAGE_SIZE + 1, incTotal)}–{Math.min((incPage + 1) * DETAIL_PAGE_SIZE, incTotal)} od {incTotal}</span>
                <Pagination page={incPage} totalPages={incTotalPages} onPage={p => setIncPage(p)} />
              </div>
            </div>
          </>
        )}

        {!loading && s && s.n_readings === 0 && <div className="card"><p className="empty-text">Merilnik m{activeId} ni bil najden.</p></div>}
      </div>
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
  const [cleanMeters, setCleanMeters] = useState<string[]>([])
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
  const [detailMeterId, setDetailMeterId] = useState<string | null>(null)
  const [showClean, setShowClean] = useState(false)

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
          if (!cancelled) { setMeters(mR.items); setCleanMeters(mR.clean_meters ?? []); setIncidents(iR.items); setTotal(iR.total); setLoaded(true) }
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

  if (detailMeterId !== null) {
    return (
      <div className="app">
        <div className="bg-layer" aria-hidden="true">
          <div className="side-panel side-left">
            <div className="power-line pl-1"><div className="pl-wire" /><div className="pl-pulse pp-1" /><div className="pl-pulse pp-2" /></div>
          </div>
          <div className="side-panel side-right">
            <div className="power-line pl-3"><div className="pl-wire" /><div className="pl-pulse pp-6" /><div className="pl-pulse pp-7" /></div>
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
        </header>
        <main className="main">
          <MeterDetailPage initialId={detailMeterId} onBack={() => setDetailMeterId(null)} />
        </main>
        <footer className="footer"><span>Elektro Maribor d.d. · Hackathon 2026</span><a href={`${API}/docs`} target="_blank" rel="noreferrer">API dokumentacija</a></footer>
      </div>
    )
  }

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
                <ClassificationBar outage={cls.n_outage} comms={cls.n_comms} dead={cls.n_dead_meter} other={cls.n_other} />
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
                      {m.n_dead_meter > 0 && <span className="badge-dead">{m.n_dead_meter} prek.</span>}
                      {m.n_other > 0 && <span className="badge-other">{m.n_other} dr.</span>}
                    </div>
                    <button className="meter-detail-btn" onClick={() => setDetailMeterId(m.meter_id)} title="Analiza merilnika">→</button>
                  </div>
                ))}
                {topMeters.length === 0 && <p className="empty-text">Ni zadetkov.</p>}
              </div>
              {cleanMeters.length > 0 && (
                <div className="clean-meters-section">
                  <button className="clean-toggle" onClick={() => setShowClean(!showClean)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                    Merilniki brez motenj <span className="count-badge">{cleanMeters.length}</span>
                    <svg className={`chevron ${showClean ? 'chevron-open' : ''}`} width="14" height="14" viewBox="0 0 16 16"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </button>
                  {showClean && (
                    <div className="clean-grid">
                      {cleanMeters.map(id => (
                        <span key={id} className="clean-chip" onClick={() => setDetailMeterId(id)} title="Analiza merilnika">m{id}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}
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
                    {(['all', 'outage', 'comms', 'dead_meter', 'other'] as const).map(k => (
                      <button key={k} className={`pill ${kindFilter === k ? 'pill-active' : ''} pill-${k}`} onClick={() => { setKindFilter(k); setPage(0) }}>
                        {k === 'all' ? 'Vsi' : k === 'outage' ? 'Izpadi' : k === 'comms' ? 'Komunikacija' : k === 'dead_meter' ? 'Prekinitev' : 'Druge'}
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
                        <td><span className={`badge-kind ${inc.kind === 'outage' ? 'badge-outage' : inc.kind === 'comms' ? 'badge-comms' : inc.kind === 'dead_meter' ? 'badge-dead' : 'badge-other'}`}>{inc.kind === 'outage' ? 'Izpad' : inc.kind === 'comms' ? 'Komunikacija' : inc.kind === 'dead_meter' ? 'Prekinitev delovanja' : 'Druga anomalija'}</span></td>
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
      <footer className="footer"><span>Elektro Maribor d.d. · Hackathon 2025</span><a href={`${API}/docs`} target="_blank" rel="noreferrer">API dokumentacija</a></footer>
    </div>
  )
}
