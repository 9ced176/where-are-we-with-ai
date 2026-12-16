import React, { useEffect, useState } from 'react';
import type { EditorialData, MetricsData, MetrModelPoint } from './types';

function fmtDateShort(iso?: string): string {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function fmtMonthYear(iso?: string): string {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function fmtQuarter(iso?: string): string {
  if (!iso) return '';
  const yr = iso.slice(0, 4);
  const mo = Number(iso.slice(5, 7));
  return `Q${Math.floor((mo - 1) / 3) + 1} ${yr}`;
}

function fmtDuration(mins: number): string {
  if (mins < 1) return `${Math.round(mins * 60)} sec`;
  if (mins < 60) return `${mins.toFixed(mins < 10 ? 1 : 0)} min`;
  const hrs = mins / 60;
  return `${hrs.toFixed(hrs < 10 ? 1 : 0)} hr${hrs >= 1.95 ? 's' : ''}`;
}

function dateToDecimalYear(iso: string): number {
  const t = Date.parse(`${iso}T00:00:00Z`);
  const yr = Number(iso.slice(0, 4));
  const start = Date.UTC(yr, 0, 1);
  const end = Date.UTC(yr + 1, 0, 1);
  return yr + (t - start) / (end - start);
}

// ---------------------------------------------------------------------------
// 1. Official METR v1.1 Task-Horizon Chart (Real YAML + 95% CI Whiskers)
// ---------------------------------------------------------------------------
function MetrOfficialChart({ metr }: { metr: MetricsData['metr'] }) {
  const [hoverModel, setHoverModel] = useState<MetrModelPoint | null>(null);
  const sota = metr.sotaModels.filter((m) => m.p50Minutes > 0);
  if (sota.length < 2) return null;

  const w = 680;
  const h = 235;
  const pad = { top: 20, right: 26, bottom: 30, left: 66 };
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;

  const years = sota.map((m) => dateToDecimalYear(m.releaseDate));
  const xMin = Math.floor(Math.min(...years));
  const xMax = Math.max(Math.ceil(Math.max(...years) + 0.3), 2027);

  const allLogs = sota.flatMap((m) => [
    Math.log10(Math.max(0.02, m.p50CiLow ?? m.p50Minutes)),
    Math.log10(Math.max(0.02, m.p50CiHigh ?? m.p50Minutes)),
  ]);
  const logMin = Math.min(Math.log10(0.05), Math.floor(Math.min(...allLogs) * 2) / 2);
  const logMax = Math.max(Math.log10(3500), Math.ceil(Math.max(...allLogs) * 2) / 2);

  const xAt = (yr: number) => pad.left + ((yr - xMin) / Math.max(0.5, xMax - xMin)) * innerW;
  const yAt = (mins: number) =>
    pad.top + innerH - ((Math.log10(Math.max(0.02, mins)) - logMin) / (logMax - logMin)) * innerH;

  const yTicks = [
    { mins: 1 / 6, label: '10 sec' },
    { mins: 1, label: '1 min' },
    { mins: 10, label: '10 min' },
    { mins: 60, label: '1 hour' },
    { mins: 480, label: '8 hrs' },
    { mins: 2400, label: '40 hrs' },
  ].filter((t) => Math.log10(t.mins) >= logMin && Math.log10(t.mins) <= logMax);

  const xTicks: number[] = [];
  for (let yr = xMin; yr <= Math.floor(xMax); yr++) {
    if (xMax - xMin <= 6 || yr % 2 === 0 || yr === Math.floor(xMax)) xTicks.push(yr);
  }

  const sotaPath = sota
    .map((m, i) => `${i === 0 ? 'M' : 'L'}${xAt(dateToDecimalYear(m.releaseDate)).toFixed(1)},${yAt(m.p50Minutes).toFixed(1)}`)
    .join(' ');

  const inspected = hoverModel || metr.latestSota || sota[sota.length - 1];
  const doublingMonths = (metr.doublingTimeDaysFrom2023 / 30.4).toFixed(1);

  return (
    <div className="chart-box">
      <div className="chart-header">
        <span className="chart-caption">
          Official {metr.benchmarkName} SOTA models · 50% task time horizon (log scale, 95% CI)
        </span>
        <span className="chart-reading mono">
          {inspected.name}: {fmtDuration(inspected.p50Minutes)} ({fmtDateShort(inspected.releaseDate)})
        </span>
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        {yTicks.map((t) => (
          <g key={t.label}>
            <line x1={pad.left} x2={w - pad.right} y1={yAt(t.mins)} y2={yAt(t.mins)} stroke="#efede7" />
            <text
              x={pad.left - 8}
              y={yAt(t.mins) + 3.5}
              textAnchor="end"
              fill="#7a7871"
              fontSize="10"
              fontFamily="var(--mono)"
            >
              {t.label}
            </text>
          </g>
        ))}

        {/* Non-SOTA models as subtle background dots */}
        {metr.allModels
          .filter((m) => !m.isSota && m.p50Minutes > 0)
          .map((m) => {
            const yr = dateToDecimalYear(m.releaseDate);
            if (yr < xMin || yr > xMax) return null;
            return (
              <circle
                key={m.id}
                cx={xAt(yr)}
                cy={yAt(m.p50Minutes)}
                r="2.4"
                fill="#c7c3b8"
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoverModel(m)}
                onMouseLeave={() => setHoverModel(null)}
              />
            );
          })}

        {/* SOTA step/trend path */}
        <path d={sotaPath} fill="none" stroke="#161614" strokeWidth="1.9" />

        {/* SOTA points + real 95% CI whiskers */}
        {sota.map((m, idx) => {
          const cx = xAt(dateToDecimalYear(m.releaseDate));
          const cy = yAt(m.p50Minutes);
          const isLatest = idx === sota.length - 1;
          return (
            <g
              key={m.id}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoverModel(m)}
              onMouseLeave={() => setHoverModel(null)}
            >
              {m.p50CiLow && m.p50CiHigh && (
                <line
                  x1={cx}
                  x2={cx}
                  y1={yAt(m.p50CiLow)}
                  y2={yAt(m.p50CiHigh)}
                  stroke={isLatest ? '#3730a3' : '#9c988e'}
                  strokeWidth="1.2"
                  opacity="0.7"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={isLatest ? 4.5 : 3.2}
                fill={isLatest ? '#3730a3' : '#161614'}
                stroke="#ffffff"
                strokeWidth="1.2"
              />
              {isLatest && (
                <text
                  x={cx - 8}
                  y={cy - 8}
                  textAnchor="end"
                  fill="#3730a3"
                  fontSize="10"
                  fontWeight="700"
                >
                  {m.name} ({fmtDuration(m.p50Minutes)})
                </text>
              )}
            </g>
          );
        })}

        {xTicks.map((yr) => (
          <text
            key={yr}
            x={xAt(yr)}
            y={h - 8}
            textAnchor="middle"
            fill="#7a7871"
            fontSize="10.5"
            fontFamily="var(--mono)"
          >
            {yr}
          </text>
        ))}
      </svg>

      <div className="chart-footnote">
        <span>
          Source:{' '}
          <a href={metr.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#52514c' }}>
            METR benchmark_results_1_1.yaml
          </a>{' '}
          ({metr.modelCount} evaluated models · hover any point for exact CI)
        </span>
        <span>
          Post-2023 doubling time: <strong className="mono">{metr.doublingTimeDaysFrom2023}d (~{doublingMonths} mo)</strong>
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Live FRED Productivity Chart (OPHNFB YoY %)
// ---------------------------------------------------------------------------
function ProductivityChart({ productivity }: { productivity: MetricsData['productivity'] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { series, preAiAvgYoyPct } = productivity;
  if (series.length < 4) return null;

  const w = 680;
  const h = 205;
  const pad = { top: 18, right: 16, bottom: 28, left: 46 };
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;

  const vals = series.map((s) => s.yoyPct);
  const yMin = Math.min(-2, Math.floor(Math.min(...vals) - 0.5));
  const yMax = Math.max(4.5, Math.ceil(Math.max(...vals) + 0.5));

  const xAt = (i: number) => pad.left + (i / (series.length - 1)) * innerW;
  const yAt = (v: number) => pad.top + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  const line = series
    .map((s, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(s.yoyPct).toFixed(1)}`)
    .join(' ');
  const yTicks = [-2, 0, 2, 4, 6].filter((t) => t >= yMin && t <= yMax);
  const xIndices = [0, Math.floor(series.length * 0.25), Math.floor(series.length * 0.5), Math.floor(series.length * 0.75), series.length - 1];
  const inspected = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div className="chart-box">
      <div className="chart-header">
        <span className="chart-caption">
          U.S. nonfarm labor productivity · Year-over-year % growth (real output per hour)
        </span>
        <span className="chart-reading mono">
          {fmtQuarter(inspected.date)}: {inspected.yoyPct >= 0 ? '+' : ''}
          {inspected.yoyPct.toFixed(2)}% YoY
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * w;
          const idx = Math.round(((relX - pad.left) / innerW) * (series.length - 1));
          setHoverIdx(Math.max(0, Math.min(series.length - 1, idx)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={w - pad.right} y1={yAt(t)} y2={yAt(t)} stroke={t === 0 ? '#cfcac0' : '#efede7'} />
            <text x={pad.left - 8} y={yAt(t) + 3.5} textAnchor="end" fill="#7a7871" fontSize="10.5" fontFamily="var(--mono)">
              {t > 0 ? `+${t}%` : `${t}%`}
            </text>
          </g>
        ))}

        <line
          x1={pad.left}
          x2={w - pad.right}
          y1={yAt(preAiAvgYoyPct)}
          y2={yAt(preAiAvgYoyPct)}
          stroke="#15803d"
          strokeDasharray="4 4"
          strokeWidth="1"
          opacity="0.7"
        />
        <text x={w - pad.right} y={yAt(preAiAvgYoyPct) - 5} textAnchor="end" fill="#15803d" fontSize="10">
          2010–2019 average (+{preAiAvgYoyPct.toFixed(2)}%)
        </text>

        <path d={line} fill="none" stroke="#161614" strokeWidth="2" />
        <circle cx={xAt(series.length - 1)} cy={yAt(series[series.length - 1].yoyPct)} r="3.5" fill="#15803d" />

        {hoverIdx !== null && (
          <g>
            <line x1={xAt(hoverIdx)} x2={xAt(hoverIdx)} y1={pad.top} y2={h - pad.bottom} stroke="#cfcac0" />
            <circle cx={xAt(hoverIdx)} cy={yAt(series[hoverIdx].yoyPct)} r="4" fill="#161614" stroke="#ffffff" strokeWidth="1.5" />
          </g>
        )}

        {xIndices.map((idx) => (
          <text key={idx} x={xAt(idx)} y={h - 8} textAnchor="middle" fill="#7a7871" fontSize="10.5" fontFamily="var(--mono)">
            {series[idx].date.slice(0, 4)}
          </text>
        ))}
      </svg>

      <div className="chart-footnote">
        <span>Source: Bureau of Labor Statistics via FRED (OPHNFB), quarterly</span>
        <span>3-year annualized pace: +{productivity.threeYrAnnPct.toFixed(2)}%/yr</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Live FRED Information Sector Employment Chart (USINFO)
// ---------------------------------------------------------------------------
function InfoJobsChart({ series }: { series: Array<{ date: string; value: number }> }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (series.length < 4) return null;

  const w = 680;
  const h = 195;
  const pad = { top: 18, right: 16, bottom: 28, left: 54 };
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;

  const vals = series.map((s) => s.value);
  const yMin = Math.floor((Math.min(...vals) - 40) / 50) * 50;
  const yMax = Math.ceil((Math.max(...vals) + 40) / 50) * 50;

  const xAt = (i: number) => pad.left + (i / (series.length - 1)) * innerW;
  const yAt = (v: number) => pad.top + innerH - ((v - yMin) / Math.max(1, yMax - yMin)) * innerH;

  const line = series
    .map((s, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(s.value).toFixed(1)}`)
    .join(' ');
  const yTicks = [yMin, Math.round((yMin + yMax) / 2), yMax];
  const xIndices = [0, Math.floor(series.length * 0.33), Math.floor(series.length * 0.66), series.length - 1];
  const inspected = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div className="chart-box">
      <div className="chart-header">
        <span className="chart-caption">
          U.S. Information sector employment (software, media, telecom, publishing)
        </span>
        <span className="chart-reading mono">
          {fmtMonthYear(inspected.date)}: {(inspected.value / 1000).toFixed(2)}M jobs
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * w;
          const idx = Math.round(((relX - pad.left) / innerW) * (series.length - 1));
          setHoverIdx(Math.max(0, Math.min(series.length - 1, idx)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={w - pad.right} y1={yAt(t)} y2={yAt(t)} stroke="#efede7" />
            <text x={pad.left - 8} y={yAt(t) + 3.5} textAnchor="end" fill="#7a7871" fontSize="10.5" fontFamily="var(--mono)">
              {(t / 1000).toFixed(2)}M
            </text>
          </g>
        ))}

        <path d={line} fill="none" stroke="#b45309" strokeWidth="2.1" />
        <circle cx={xAt(series.length - 1)} cy={yAt(series[series.length - 1].value)} r="3.5" fill="#b45309" />

        {hoverIdx !== null && (
          <g>
            <line x1={xAt(hoverIdx)} x2={xAt(hoverIdx)} y1={pad.top} y2={h - pad.bottom} stroke="#cfcac0" />
            <circle cx={xAt(hoverIdx)} cy={yAt(series[hoverIdx].value)} r="4" fill="#161614" stroke="#ffffff" strokeWidth="1.5" />
          </g>
        )}

        {xIndices.map((idx) => (
          <text key={idx} x={xAt(idx)} y={h - 8} textAnchor="middle" fill="#7a7871" fontSize="10.5" fontFamily="var(--mono)">
            {fmtMonthYear(series[idx].date)}
          </text>
        ))}
      </svg>

      <div className="chart-footnote">
        <span>Source: Bureau of Labor Statistics via FRED (USINFO), monthly seasonally adjusted</span>
        <span>Updated first Friday of each month</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Cash Scale Benchmark Ruler (Usual Dec -> Now -> COVID -> Y2K)
// ---------------------------------------------------------------------------
function CashScaleRuler({ cash }: { cash: MetricsData['banking']['cash'] }) {
  const maxPct = Math.max(5.8, cash.recent4wPct + 0.6);
  const pos = (v: number) => `${Math.max(0, Math.min(100, (v / maxPct) * 100)).toFixed(1)}%`;

  const markers = [
    { label: 'Usual seasonal', val: cash.seasonalMean4wPct },
    { label: 'COVID (2020)', val: 4.07 },
    { label: 'Y2K (1999)', val: 5.09 },
  ];

  return (
    <div className="chart-box">
      <div className="chart-header">
        <span className="chart-caption">
          4-week growth in U.S. physical cash in circulation vs. past crises
        </span>
        <span className="chart-reading mono">
          Now: +{cash.recent4wPct.toFixed(2)}% (+${cash.recent4wDeltaB.toFixed(1)}B)
        </span>
      </div>

      <div style={{ position: 'relative', height: 64, marginTop: 6 }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: 24, height: 6, borderRadius: 3, background: '#efede7' }} />
        <div
          style={{
            position: 'absolute',
            left: 0,
            width: pos(Math.max(0, cash.recent4wPct)),
            top: 24,
            height: 6,
            borderRadius: 3,
            background: cash.recent4wPct >= 3 ? '#b91c1c' : cash.recent4wPct >= 0.85 ? '#b45309' : '#15803d',
          }}
        />
        {markers.map((m) => (
          <div
            key={m.label}
            style={{
              position: 'absolute',
              left: pos(m.val),
              top: 16,
              transform: 'translateX(-50%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
            }}
          >
            <div style={{ width: 1, height: 22, background: '#b8b3a8' }} />
            <span style={{ marginTop: 5, fontSize: 11, color: '#7a7871', whiteSpace: 'nowrap' }}>
              {m.label} <span className="mono">({m.val.toFixed(1)}%)</span>
            </span>
          </div>
        ))}
        <div
          style={{
            position: 'absolute',
            left: pos(Math.max(0, cash.recent4wPct)),
            top: 0,
            transform: 'translateX(-50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <span
            className="mono"
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: '#161614',
              background: '#ffffff',
              padding: '0 4px',
              marginBottom: 4,
              whiteSpace: 'nowrap',
            }}
          >
            Now ({cash.recent4wPct.toFixed(2)}%)
          </span>
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              background: '#161614',
              border: '2px solid #ffffff',
              boxShadow: '0 0 0 1px #161614',
            }}
          />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [metrics, setMetrics] = useState<MetricsData | null>(null);
  const [editorial, setEditorial] = useState<EditorialData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('./data/metrics.json').then((r) => {
        if (!r.ok) throw new Error(`metrics.json HTTP ${r.status}`);
        return r.json();
      }),
      fetch('./data/editorial.json').then((r) => {
        if (!r.ok) throw new Error(`editorial.json HTTP ${r.status}`);
        return r.json();
      }),
    ])
      .then(([m, e]) => {
        setMetrics(m);
        setEditorial(e);
      })
      .catch((err) => setError(err?.message || 'Failed to load data snapshots'));
  }, []);

  if (error) {
    return (
      <div className="page">
        <p style={{ color: '#b91c1c' }}>Could not load data snapshots: {error}</p>
      </div>
    );
  }

  if (!metrics || !editorial) {
    return (
      <div className="page">
        <p style={{ color: '#7a7871' }}>Loading latest public data…</p>
      </div>
    );
  }

  const { metr, productivity, labor, banking, markets, polymarket, attention } = metrics;
  const cashNews = attention.newsVelocity.find((n) => n.topic === 'cash-panic');
  const bankWiki = attention.wiki.find((w) => w.article === 'Bank_run');
  const liveAnt = markets.find((m) => m.symbol === 'ANT');
  const liveNvda = markets.find((m) => m.symbol === 'NVDA');
  const liveKre = markets.find((m) => m.symbol === 'KRE');
  const pmCisa = polymarket.find((p) => p.slug.includes('cisa'));
  const pmRec = polymarket.find((p) => p.slug.includes('recession'));

  return (
    <div className="page">
      {/* Masthead */}
      <header className="masthead">
        <span className="masthead-title">Where Are We With AI?</span>
        <div className="masthead-meta">
          <span>Data refreshed {fmtDateShort(metrics.generatedAt)}</span>
          <span>·</span>
          <span>Auto-updated via GitHub Actions</span>
        </div>
      </header>

      {/* Hero: Editorial Verdict */}
      <section className="verdict">
        <div className="verdict-kicker">
          Holistic Check-In · {fmtMonthYear(metrics.generatedAt)}
        </div>
        <h1 className="verdict-headline">{editorial.headline}</h1>
        <p className="verdict-lede">{editorial.lede}</p>
      </section>

      {/* 5-Pillar Executive Scorecard */}
      <nav className="scorecard" aria-label="Five pillar summary">
        <a className="score-row" href="#capabilities">
          <span className="score-pillar">1. Capabilities</span>
          <span className="score-summary">{editorial.pillars.capabilities.summary}</span>
          <span className={`badge ${editorial.pillars.capabilities.tone}`}>
            {editorial.pillars.capabilities.badge}
          </span>
        </a>

        <a className="score-row" href="#productivity">
          <span className="score-pillar">2. Productivity</span>
          <span className="score-summary">
            Real output per hour rose{' '}
            <strong className="mono">+{productivity.latestYoyPct.toFixed(1)}% YoY</strong> (
            <span className="mono">+{productivity.threeYrAnnPct.toFixed(1)}%</span>/yr over 3 yrs
            vs. <span className="mono">+{productivity.preAiAvgYoyPct.toFixed(1)}%</span> pre-AI).
          </span>
          <span className={`badge ${editorial.pillars.productivity.tone}`}>
            {editorial.pillars.productivity.badge}
          </span>
        </a>

        <a className="score-row" href="#jobs">
          <span className="score-pillar">3. Jobs &amp; Layoffs</span>
          <span className="score-summary">
            Overall unemployment is{' '}
            <strong className="mono">{labor.unemploymentRate.value.toFixed(1)}%</strong> (claims{' '}
            <span className="mono">{labor.initialClaimsK.value}k</span>), while Information sector
            payrolls fell <strong className="mono">{labor.infoSectorJobsK.yoyDeltaK}k</strong> (
            <span className="mono">{labor.infoSectorJobsK.yoyPct}%</span> YoY).
          </span>
          <span className={`badge ${editorial.pillars.jobs.tone}`}>
            {editorial.pillars.jobs.badge}
          </span>
        </a>

        <a className="score-row" href="#security">
          <span className="score-pillar">4. Cyber &amp; What&rsquo;s Scary</span>
          <span className="score-summary">{editorial.pillars.security.summary}</span>
          <span className={`badge ${editorial.pillars.security.tone}`}>
            {editorial.pillars.security.badge}
          </span>
        </a>

        <a className="score-row" href="#banks">
          <span className="score-pillar">5. Banks &amp; Public Panic</span>
          <span className="score-summary">
            Physical cash rose{' '}
            <strong className="mono">
              +${banking.cash.recent4wDeltaB.toFixed(1)}B (+{banking.cash.recent4wPct.toFixed(2)}%)
            </strong>{' '}
            in 4 wks (¼ of Y2K/COVID). Deposits steady; Fed loans{' '}
            <span className="mono">${banking.discountWindowB.toFixed(1)}B</span>.
          </span>
          <span className={`badge ${editorial.pillars.banking.tone}`}>
            {editorial.pillars.banking.badge}
          </span>
        </a>
      </nav>

      {/* SECTION 1: CAPABILITIES */}
      <section className="section" id="capabilities">
        <div className="section-label">1 · Capabilities &amp; What&rsquo;s New</div>
        <h2 className="section-title">What can AI actually do right now?</h2>
        <p className="section-sub">
          The clearest empirical measure of real-world capability is{' '}
          <strong>autonomous task time horizon</strong>—the length of human-expert software and
          security tasks an AI completes on its own with 50% reliability. Pulled directly from
          METR&rsquo;s published benchmark file, frontier task horizons have doubled roughly every{' '}
          <strong className="mono">{metr.doublingTimeDaysFrom2023} days</strong> since 2023.
        </p>

        <MetrOfficialChart metr={metr} />

        <div className="fact-list">
          {editorial.whatsNew.map((item) => (
            <div className="fact-row" key={`${item.date}-${item.title}`}>
              <div>
                <div className="fact-name">{item.title}</div>
                <div className="fact-meta">
                  {item.sourceLabel} · {fmtDateShort(item.date)}
                </div>
              </div>
              <div className="fact-body">
                {item.summary}{' '}
                <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                  Source
                </a>
              </div>
              <span className={`badge ${item.tone}`}>{item.badge}</span>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 2: PRODUCTIVITY */}
      <section className="section" id="productivity">
        <div className="section-label">2 · Productivity &amp; Economy</div>
        <h2 className="section-title">Is AI actually increasing productivity in the workforce?</h2>
        <p className="section-sub">
          Official Bureau of Labor Statistics output-per-hour data shows a sustained break above
          the 2010–2019 trend. In {fmtQuarter(productivity.latestDate)}, labor productivity grew{' '}
          <strong className="mono">+{productivity.latestYoyPct.toFixed(2)}%</strong> year-over-year
          (and <strong className="mono">+{productivity.threeYrAnnPct.toFixed(2)}%</strong>{' '}
          annualized over three years, vs.{' '}
          <span className="mono">+{productivity.preAiAvgYoyPct.toFixed(2)}%</span> pre-AI).
        </p>

        <ProductivityChart productivity={productivity} />

        <div className="fact-list">
          <div className="fact-row">
            <div>
              <div className="fact-name">Latest quarter pace</div>
              <div className="fact-meta">FRED OPHNFB · {fmtQuarter(productivity.latestDate)}</div>
            </div>
            <div className="fact-body">
              Real output per hour rose at a{' '}
              <strong className="mono">+{productivity.latestQoqAnnPct.toFixed(1)}%</strong>{' '}
              annualized rate in {fmtQuarter(productivity.latestDate)}.
            </div>
            <span className="badge calm">Above trend</span>
          </div>

          <div className="fact-row">
            <div>
              <div className="fact-name">Markets &amp; AI rotation</div>
              <div className="fact-meta">Yahoo Finance &amp; Polymarket</div>
            </div>
            <div className="fact-body">
              {editorial.notes.marketsNote}
              {liveNvda && liveAnt && (
                <>
                  {' '}
                  Latest closes: <span className="mono">NVDA ${liveNvda.price.toFixed(0)}</span> (
                  <span className="mono">{liveNvda.chg30dPct}%</span> 30d),{' '}
                  <span className="mono">ANT ${liveAnt.price.toFixed(0)}</span> (
                  <span className="mono">
                    {liveAnt.chg30dPct >= 0 ? '+' : ''}
                    {liveAnt.chg30dPct}%
                  </span>{' '}
                  30d).
                </>
              )}
            </div>
            <span className="badge fast">Bifurcated</span>
          </div>
        </div>
      </section>

      {/* SECTION 3: JOBS & LAYOFFS */}
      <section className="section" id="jobs">
        <div className="section-label">3 · Workforce &amp; Layoffs</div>
        <h2 className="section-title">Are people actually being laid off?</h2>
        <p className="section-sub">
          Not across the broader U.S. economy—overall unemployment is{' '}
          <strong className="mono">{labor.unemploymentRate.value.toFixed(1)}%</strong> and weekly
          initial jobless claims remain low. Contraction is visibly concentrated inside the{' '}
          <strong>Information sector</strong> (software platforms, media, telecom, publishing), down{' '}
          <strong className="mono">
            {Math.abs(labor.infoSectorJobsK.yoyDeltaK).toLocaleString()}k
          </strong>{' '}
          jobs over the past 12 months.
        </p>

        <InfoJobsChart series={labor.infoSectorJobsK.series} />

        <div className="fact-list">
          <div className="fact-row">
            <div>
              <div className="fact-name">Overall unemployment</div>
              <div className="fact-meta">BLS UNRATE · {fmtMonthYear(labor.unemploymentRate.date)}</div>
            </div>
            <div className="fact-body">
              <strong className="mono">{labor.unemploymentRate.value.toFixed(1)}%</strong> (
              <span className="mono">
                {labor.unemploymentRate.yoyDiffPp >= 0 ? '+' : ''}
                {labor.unemploymentRate.yoyDiffPp.toFixed(1)}
              </span>{' '}
              pts YoY). Weekly jobless claims are{' '}
              <strong className="mono">{labor.initialClaimsK.value},000</strong> as of{' '}
              {fmtDateShort(labor.initialClaimsK.date)}, and U.S. job openings stand at{' '}
              <span className="mono">{labor.jobOpeningsM.value.toFixed(2)}M</span>.
            </div>
            <span className="badge calm">Healthy</span>
          </div>

          <div className="fact-row">
            <div>
              <div className="fact-name">Tech &amp; Information jobs</div>
              <div className="fact-meta">BLS USINFO · {fmtMonthYear(labor.infoSectorJobsK.date)}</div>
            </div>
            <div className="fact-body">
              <strong className="mono">{(labor.infoSectorJobsK.value / 1000).toFixed(2)}M</strong>{' '}
              jobs, down{' '}
              <strong className="mono">
                {labor.infoSectorJobsK.yoyDeltaK}k ({labor.infoSectorJobsK.yoyPct}%)
              </strong>{' '}
              YoY. {editorial.notes.layoffsNote}
            </div>
            <span className="badge elevated">Shrinking</span>
          </div>

          <div className="fact-row">
            <div>
              <div className="fact-name">White-collar &amp; youth</div>
              <div className="fact-meta">BLS CES6054 &amp; Ages 20–24</div>
            </div>
            <div className="fact-body">
              Professional, Scientific &amp; Technical Services stands at{' '}
              <strong className="mono">
                {(labor.profTechJobsK.value / 1000).toFixed(2)}M (
                {labor.profTechJobsK.yoyPct >= 0 ? '+' : ''}
                {labor.profTechJobsK.yoyPct}% YoY)
              </strong>
              . Ages 20–24 unemployment is{' '}
              <strong className="mono">{labor.youthUnemploymentRate.value.toFixed(1)}%</strong> (
              <span className="mono">
                {labor.youthUnemploymentRate.yoyDiffPp >= 0 ? '+' : ''}
                {labor.youthUnemploymentRate.yoyDiffPp.toFixed(1)}
              </span>{' '}
              pts YoY).
            </div>
            <span className="badge calm">Resilient</span>
          </div>
        </div>
      </section>

      {/* SECTION 4: SECURITY & BANKING CHECK-IN */}
      <section className="section" id="security">
        <div className="section-label">4 · Security, Cyber &amp; Banking Check-In</div>
        <h2 className="section-title">What is genuinely scary—and what got exaggerated?</h2>
        <p className="section-sub">
          Separating real enterprise security shifts from viral cash-withdrawal rumors, grounded
          directly in weekly Federal Reserve balance-sheet data.
        </p>

        <div className="two-col-notes">
          <div className="note-box">
            <h3>What is genuinely real</h3>
            <ul>
              {editorial.securityReality.map((item) => (
                <li key={item.lead}>
                  <strong>{item.lead}:</strong> {item.detail}
                </li>
              ))}
            </ul>
          </div>

          <div className="note-box">
            <h3>What got exaggerated online</h3>
            <ul>
              {editorial.securitySpin.map((item) => (
                <li key={item.lead}>
                  <strong>{item.lead}:</strong> {item.detail}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div id="banks">
          <CashScaleRuler cash={banking.cash} />
        </div>

        <div className="fact-list">
          <div className="fact-row">
            <div>
              <div className="fact-name">Physical cash</div>
              <div className="fact-meta">Fed WCURCIR · {fmtDateShort(banking.cash.latestDate)}</div>
            </div>
            <div className="fact-body">
              <strong className="mono">
                +${banking.cash.recent4wDeltaB.toFixed(1)}B (+{banking.cash.recent4wPct.toFixed(2)}%)
              </strong>{' '}
              over 4 weeks (vs. <span className="mono">+{banking.cash.seasonalMean4wPct.toFixed(2)}%</span>{' '}
              seasonal norm, <span className="mono">{banking.cash.zScore}σ</span>). Elevated
              precautionary buildup, roughly one-quarter the scale of Y2K or COVID.
            </div>
            <span className={`badge ${banking.cash.zScore >= 2 ? 'elevated' : 'calm'}`}>
              {banking.cash.zScore >= 2 ? 'Elevated' : 'Normal'}
            </span>
          </div>

          <div className="fact-row">
            <div>
              <div className="fact-name">Deposits &amp; Fed loans</div>
              <div className="fact-meta">Fed H.8 &amp; Discount Window</div>
            </div>
            <div className="fact-body">
              Small-bank deposits are steady at{' '}
              <strong className="mono">${banking.smallBankDepositsB.toLocaleString()}B</strong> (
              <span className="mono">
                {banking.smallBankDeposits4wPct >= 0 ? '+' : ''}
                {banking.smallBankDeposits4wPct}%
              </span>{' '}
              4w), and Fed emergency Discount Window borrowing is routine at{' '}
              <strong className="mono">${banking.discountWindowB.toFixed(2)}B</strong> (SVB peaked
              at $153B).
              {liveKre && (
                <>
                  {' '}
                  Regional bank ETF (KRE) is <span className="mono">{liveKre.chg30dPct}%</span> over
                  30 days.
                </>
              )}
            </div>
            <span className="badge calm">No Run</span>
          </div>

          <div className="fact-row">
            <div>
              <div className="fact-name">Attention &amp; markets</div>
              <div className="fact-meta">News velocity, Wiki &amp; Polymarket</div>
            </div>
            <div className="fact-body">
              Cash-panic news velocity:{' '}
              <strong className="mono">{cashNews ? `${cashNews.acceleration}×` : '—'}</strong> ·
              Wikipedia &ldquo;Bank run&rdquo; lookups:{' '}
              <strong className="mono">{bankWiki ? `${bankWiki.surgeRatio}×` : '—'}</strong> · CISA
              emergency directive (Mar 2027):{' '}
              <strong className="mono">{pmCisa ? `${pmCisa.probPct.toFixed(0)}%` : '—'}</strong> ·
              2027 recession odds:{' '}
              <strong className="mono">{pmRec ? `${pmRec.probPct.toFixed(0)}%` : '—'}</strong>.
            </div>
            <span className="badge elevated">Watchful</span>
          </div>
        </div>
      </section>

      {/* Sources Footer */}
      <footer className="footer">
        <strong>Automated pipeline &amp; sources:</strong> All charts update automatically via
        GitHub Actions from primary public endpoints —{' '}
        <a href={metr.sourceUrl} target="_blank" rel="noreferrer">
          METR v1.1 YAML
        </a>
        ,{' '}
        <a href="https://fred.stlouisfed.org/series/OPHNFB" target="_blank" rel="noreferrer">
          FRED OPHNFB
        </a>
        ,{' '}
        <a href="https://fred.stlouisfed.org/series/UNRATE" target="_blank" rel="noreferrer">
          UNRATE
        </a>
        ,{' '}
        <a href="https://fred.stlouisfed.org/series/USINFO" target="_blank" rel="noreferrer">
          USINFO
        </a>
        ,{' '}
        <a href="https://fred.stlouisfed.org/series/ICSA" target="_blank" rel="noreferrer">
          ICSA
        </a>
        ,{' '}
        <a href="https://fred.stlouisfed.org/series/WCURCIR" target="_blank" rel="noreferrer">
          WCURCIR
        </a>
        ,{' '}
        <a href="https://fred.stlouisfed.org/series/DPSSCBW027SBOG" target="_blank" rel="noreferrer">
          H.8
        </a>
        ,{' '}
        <a href="https://fred.stlouisfed.org/series/WLCFLPCL" target="_blank" rel="noreferrer">
          WLCFLPCL
        </a>
        , Yahoo Finance, Wikimedia Pageviews, and Polymarket. Editorial synthesis (
        <span className="mono">{editorial.generatedBy}</span>) passes a deterministic fact-check
        gate before publishing.
      </footer>
    </div>
  );
}
