#!/usr/bin/env node
// Deterministic data pipeline (zero AI):
// Fetches METR official Time-Horizon YAML, 12 FRED CSVs, Yahoo Finance,
// Polymarket Gamma API, Wikimedia 30d Pageviews, and RSS candidate headlines.
// Writes:
//   public/data/metrics.json
//   public/data/news-inbox.json

import fs from 'node:fs/promises';
import path from 'node:path';
import * as yaml from 'js-yaml';

const OUT_DIR = path.resolve(process.cwd(), 'public/data');
const METRICS_PATH = path.join(OUT_DIR, 'metrics.json');
const INBOX_PATH = path.join(OUT_DIR, 'news-inbox.json');

const USER_AGENT = 'WhereAreWeWithAI-Pipeline/1.0 (+https://github.com)';

async function fetchText(url, timeoutMs = 14000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJson(url, timeoutMs = 10000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// ---------------------------------------------------------------------------
// 1. METR Official Benchmark YAML (METR-Horizon-v1.1)
// ---------------------------------------------------------------------------
function prettifyMetrModelName(key) {
  return key
    .replace(/_inspect$/i, '')
    .replace(/_preview_early$/i, ' Preview')
    .replace(/_early$/i, ' (Early)')
    .replace(/_202\d{5}$/i, '')
    .replace(/^claude_/, 'Claude ')
    .replace(/^gpt_/, 'GPT-')
    .replace(/^o(\d)/, 'o$1')
    .replace(/^gemini_/, 'Gemini ')
    .replace(/^deepseek_/, 'DeepSeek ')
    .replace(/_/g, ' ')
    .replace(/\b(\d) (\d)\b/g, '$1.$2')
    .replace(/\bsonnet\b/gi, 'Sonnet')
    .replace(/\bopus\b/gi, 'Opus')
    .replace(/\bmythos\b/gi, 'Mythos')
    .replace(/\bfable\b/gi, 'Fable')
    .replace(/\bpreview\b/gi, 'Preview')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchMetrBenchmarks() {
  const url = 'https://metr.org/assets/benchmark_results_1_1.yaml';
  const raw = await fetchText(url, 15000);
  const doc = yaml.load(raw);
  const results = doc?.results || {};

  const models = [];
  for (const [id, entry] of Object.entries(results)) {
    const p50 = entry?.metrics?.p50_horizon_length;
    const p80 = entry?.metrics?.p80_horizon_length;
    if (!p50 || typeof p50.estimate !== 'number' || !entry.release_date) continue;

    const releaseDate =
      entry.release_date instanceof Date
        ? entry.release_date.toISOString().slice(0, 10)
        : String(entry.release_date).slice(0, 10);

    models.push({
      id,
      name: prettifyMetrModelName(id),
      releaseDate,
      isSota: Boolean(entry?.metrics?.is_sota),
      p50Minutes: +p50.estimate.toFixed(2),
      p50CiLow: typeof p50.ci_low === 'number' ? +p50.ci_low.toFixed(2) : null,
      p50CiHigh: typeof p50.ci_high === 'number' ? +p50.ci_high.toFixed(2) : null,
      p80Minutes: typeof p80?.estimate === 'number' ? +p80.estimate.toFixed(2) : null,
      averageScore:
        typeof entry?.metrics?.average_score?.estimate === 'number'
          ? +entry.metrics.average_score.estimate.toFixed(3)
          : null,
    });
  }

  models.sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  const sotaModels = models.filter((m) => m.isSota);
  const latestSota = sotaModels[sotaModels.length - 1] || models[models.length - 1] || null;

  return {
    sourceUrl: url,
    benchmarkName: doc?.benchmark_name || 'METR-Horizon-v1.1',
    doublingTimeDaysAllTime: +(doc?.doubling_time_in_days?.all_time_stitched?.point_estimate || 188).toFixed(1),
    doublingTimeDaysFrom2023: +(doc?.doubling_time_in_days?.from_2023_on?.point_estimate || 129).toFixed(1),
    doublingTimeCiLow: +(doc?.doubling_time_in_days?.from_2023_on?.ci_low || 104).toFixed(1),
    doublingTimeCiHigh: +(doc?.doubling_time_in_days?.from_2023_on?.ci_high || 158).toFixed(1),
    modelCount: models.length,
    latestSota,
    sotaModels,
    allModels: models,
  };
}

// ---------------------------------------------------------------------------
// 2. FRED CSVs (Productivity, Labor, Banking & Cash)
// ---------------------------------------------------------------------------
async function fetchFredCsv(seriesId) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`;
  const text = await fetchText(url, 15000);
  const lines = text.trim().split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const [date, rawVal] = lines[i].split(',');
    if (!date || !rawVal || rawVal === '.') continue;
    const val = Number(rawVal);
    if (!Number.isFinite(val)) continue;
    rows.push({ date, value: val });
  }
  return rows;
}

function getDayOfYear(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - start) / 86400000) + 1;
}

function computeCashAnomaly(wcurcirB) {
  const latest = wcurcirB[wcurcirB.length - 1];
  const prev1 = wcurcirB[wcurcirB.length - 2];
  const prev4 = wcurcirB[wcurcirB.length - 5];
  const targetDoy = getDayOfYear(latest.date);
  const latestYear = Number(latest.date.slice(0, 4));

  const recent4wDeltaB = +(latest.value - prev4.value).toFixed(2);
  const recent4wPct = +(((latest.value - prev4.value) / prev4.value) * 100).toFixed(2);
  const recent1wDeltaB = +(latest.value - prev1.value).toFixed(2);

  const historyByYear = [];
  for (let yr = 2014; yr < latestYear; yr++) {
    let bestIdx = -1;
    let bestDist = 999;
    for (let i = 4; i < wcurcirB.length; i++) {
      if (Number(wcurcirB[i].date.slice(0, 4)) !== yr) continue;
      const dist = Math.abs(getDayOfYear(wcurcirB[i].date) - targetDoy);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 4 && bestDist <= 7) {
      const cur = wcurcirB[bestIdx];
      const p4 = wcurcirB[bestIdx - 4];
      historyByYear.push({
        year: yr,
        date: cur.date,
        deltaB: +(cur.value - p4.value).toFixed(2),
        pct: +(((cur.value - p4.value) / p4.value) * 100).toFixed(2),
      });
    }
  }

  const mean = historyByYear.reduce((s, h) => s + h.pct, 0) / Math.max(1, historyByYear.length);
  const variance =
    historyByYear.length > 1
      ? historyByYear.reduce((s, h) => s + (h.pct - mean) ** 2, 0) / (historyByYear.length - 1)
      : 0.04;
  const std = Math.max(0.05, Math.sqrt(variance));
  const zScore = +((recent4wPct - mean) / std).toFixed(2);

  return {
    latestDate: latest.date,
    latestLevelB: +latest.value.toFixed(2),
    recent1wDeltaB,
    recent4wDeltaB,
    recent4wPct,
    seasonalMean4wPct: +mean.toFixed(2),
    seasonalStd4wPct: +std.toFixed(2),
    zScore,
    series58w: wcurcirB.slice(-58).map((r) => ({ date: r.date, value: +r.value.toFixed(2) })),
  };
}

function computeProductivity(ophnfb) {
  const yoySeries = [];
  for (let i = 4; i < ophnfb.length; i++) {
    const cur = ophnfb[i];
    const p4 = ophnfb[i - 4];
    yoySeries.push({
      date: cur.date,
      value: +cur.value.toFixed(2),
      yoyPct: +(((cur.value - p4.value) / p4.value) * 100).toFixed(2),
    });
  }
  const preAi = yoySeries.filter((r) => r.date >= '2010-01-01' && r.date <= '2019-10-01');
  const preAiAvgYoyPct = +(
    preAi.reduce((s, r) => s + r.yoyPct, 0) / Math.max(1, preAi.length)
  ).toFixed(2);

  const latest = yoySeries[yoySeries.length - 1];
  const prevQ = ophnfb[ophnfb.length - 2];
  const back12 = ophnfb[Math.max(0, ophnfb.length - 13)];

  return {
    latestDate: latest.date,
    latestIndex: latest.value,
    latestYoyPct: latest.yoyPct,
    latestQoqAnnPct: +((Math.pow(latest.value / prevQ.value, 4) - 1) * 100).toFixed(2),
    threeYrAnnPct: +((Math.pow(latest.value / back12.value, 1 / 3) - 1) * 100).toFixed(2),
    preAiAvgYoyPct,
    series: yoySeries.slice(-40),
  };
}

function computeLabor(unrate, youth, usinfo, profTech, jolts, claims) {
  const last = (a) => a[a.length - 1];
  const back = (a, n) => a[Math.max(0, a.length - 1 - n)];

  const unCur = last(unrate);
  const unYr = back(unrate, 12);
  const yCur = last(youth);
  const yYr = back(youth, 12);
  const infoCur = last(usinfo);
  const infoYr = back(usinfo, 12);
  const ptCur = last(profTech);
  const ptYr = back(profTech, 12);
  const jCur = last(jolts);
  const jYr = back(jolts, 12);
  const cCur = last(claims);

  return {
    unemploymentRate: {
      date: unCur.date,
      value: +unCur.value.toFixed(1),
      yoyDiffPp: +(unCur.value - unYr.value).toFixed(1),
    },
    youthUnemploymentRate: {
      date: yCur.date,
      value: +yCur.value.toFixed(1),
      yoyDiffPp: +(yCur.value - yYr.value).toFixed(1),
    },
    infoSectorJobsK: {
      date: infoCur.date,
      value: Math.round(infoCur.value),
      yoyDeltaK: Math.round(infoCur.value - infoYr.value),
      yoyPct: +(((infoCur.value - infoYr.value) / infoYr.value) * 100).toFixed(1),
      series: usinfo.slice(-48).map((r) => ({ date: r.date, value: Math.round(r.value) })),
    },
    profTechJobsK: {
      date: ptCur.date,
      value: Math.round(ptCur.value),
      yoyDeltaK: Math.round(ptCur.value - ptYr.value),
      yoyPct: +(((ptCur.value - ptYr.value) / ptYr.value) * 100).toFixed(1),
    },
    jobOpeningsM: {
      date: jCur.date,
      value: +(jCur.value / 1000).toFixed(2),
      yoyPct: +(((jCur.value - jYr.value) / jYr.value) * 100).toFixed(1),
    },
    initialClaimsK: {
      date: cCur.date,
      value: Math.round(cCur.value / 1000),
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Yahoo Finance, Polymarket, Wikimedia & RSS News Inbox
// ---------------------------------------------------------------------------
async function fetchYahoo(symbol, label) {
  const data = await fetchJson(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=3mo&interval=1d`,
  );
  const res = data?.chart?.result?.[0];
  const ts = res?.timestamp || [];
  const closes = res?.indicators?.quote?.[0]?.close || [];
  const pts = [];
  for (let i = 0; i < ts.length; i++) {
    if (typeof closes[i] === 'number' && Number.isFinite(closes[i])) {
      pts.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), value: +closes[i].toFixed(2) });
    }
  }
  const latest = pts[pts.length - 1];
  const prev1 = pts[pts.length - 2];
  const prev30 = pts[Math.max(0, pts.length - 22)];
  return {
    symbol,
    label,
    price: latest.value,
    date: latest.date,
    chg1dPct: +(((latest.value - prev1.value) / prev1.value) * 100).toFixed(2),
    chg30dPct: +(((latest.value - prev30.value) / prev30.value) * 100).toFixed(2),
  };
}

async function fetchPolymarket(slug, label, matchQuestion) {
  const arr = await fetchJson(
    `https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`,
  );
  const ev = Array.isArray(arr) ? arr[0] : null;
  const m =
    ev?.markets?.find((x) =>
      String(x.question || x.groupItemTitle || '')
        .toLowerCase()
        .includes(matchQuestion.toLowerCase()),
    ) || ev?.markets?.[0];
  if (!m) throw new Error(`Missing market for ${slug}`);
  const prices = typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : m.outcomePrices;
  const probPct = +(Number(prices?.[0] ?? m.lastTradePrice ?? 0) * 100).toFixed(1);
  return {
    slug,
    label,
    question: m.question || label,
    probPct,
    volumeUsd: Math.round(Number(m.volumeNum ?? m.volume ?? 0)),
    resolved: m.umaResolutionStatus === 'resolved' || Boolean(m.closed),
    url: `https://polymarket.com/event/${slug}`,
  };
}

async function fetchWiki(article, label) {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 30);
  const fmt = (d) =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}00`;
  const data = await fetchJson(
    `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(
      article,
    )}/daily/${fmt(start)}/${fmt(end)}`,
  );
  const items = data?.items || [];
  const views = items.map((it) => Number(it.views || 0));
  const recent = views.slice(-5);
  const base = views.slice(0, Math.max(7, views.length - 5));
  const recentAvg = recent.reduce((s, v) => s + v, 0) / Math.max(1, recent.length);
  const baseAvg = base.reduce((s, v) => s + v, 0) / Math.max(1, base.length);
  return {
    article,
    label,
    latestViews: views[views.length - 1] || 0,
    baselineAvgViews: Math.round(baseAvg),
    surgeRatio: +(recentAvg / Math.max(1, baseAvg)).toFixed(2),
  };
}

function decodeXml(s) {
  return (s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchRss(url, sourceLabel) {
  const xml = await fetchText(url, 10000);
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  const now = Date.now();
  const items = blocks.map((raw) => {
    const title = decodeXml((raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    const link = decodeXml((raw.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1]);
    const pubDate = decodeXml((raw.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1]);
    const src = decodeXml((raw.match(/<source[^>]*>([\s\S]*?)<\/source>/i) || [])[1]) || sourceLabel;
    const ts = Date.parse(pubDate);
    return { title, link, pubDate, source: src, ageHours: Number.isFinite(ts) ? +((now - ts) / 3600000).toFixed(1) : null };
  });
  const last24h = items.filter((i) => i.ageHours !== null && i.ageHours <= 24).length;
  const priorDaily = Math.max(0.5, (items.length - last24h) / 6);
  return {
    sourceLabel,
    total7d: items.length,
    last24h,
    acceleration: +(last24h / priorDaily).toFixed(2),
    topItems: items.slice(0, 8),
  };
}

async function main() {
  console.log('[fetch-data] Starting deterministic public data fetch...');
  await fs.mkdir(OUT_DIR, { recursive: true });

  const [
    metr,
    wcurcirRaw,
    allDeposits,
    smallDeposits,
    discountWin,
    claims,
    ophnfb,
    unrate,
    youth,
    usinfo,
    profTech,
    jolts,
  ] = await Promise.all([
    fetchMetrBenchmarks(),
    fetchFredCsv('WCURCIR'),
    fetchFredCsv('DPSACBW027SBOG'),
    fetchFredCsv('DPSSCBW027SBOG'),
    fetchFredCsv('WLCFLPCL'),
    fetchFredCsv('ICSA'),
    fetchFredCsv('OPHNFB'),
    fetchFredCsv('UNRATE'),
    fetchFredCsv('LNS14000036'),
    fetchFredCsv('USINFO'),
    fetchFredCsv('CES6054000001'),
    fetchFredCsv('JTSJOL'),
  ]);

  const wcurcirB = wcurcirRaw.map((r) => ({ date: r.date, value: r.value * 0.001 }));
  const cash = computeCashAnomaly(wcurcirB);
  const productivity = computeProductivity(ophnfb);
  const labor = computeLabor(unrate, youth, usinfo, profTech, jolts, claims);

  const lastAllDep = allDeposits[allDeposits.length - 1];
  const lastSmallDep = smallDeposits[smallDeposits.length - 1];
  const prev4SmallDep = smallDeposits[smallDeposits.length - 5];
  const lastDw = discountWin[discountWin.length - 1];

  // Markets, Polymarket, Wikimedia & RSS (best-effort parallel so one flaky feed never breaks core Fed/METR data)
  const [marketSettled, polySettled, wikiSettled, rssSettled] = await Promise.all([
    Promise.allSettled([
      fetchYahoo('KRE', 'Regional Banks ETF'),
      fetchYahoo('^VIX', 'Volatility Index'),
      fetchYahoo('NVDA', 'NVIDIA'),
      fetchYahoo('SOXX', 'Semiconductors ETF'),
      fetchYahoo('ANT', 'Anthropic'),
      fetchYahoo('GC=F', 'Gold Futures'),
    ]),
    Promise.allSettled([
      fetchPolymarket('ai-bubble-burst-by', 'AI bubble burst in 2026?', 'ai bubble burst in 2026'),
      fetchPolymarket('us-bank-failure-byptptpt-20261128', 'US bank failure by Jan 31, 2027', 'January 31'),
      fetchPolymarket('cisa-issues-emergency-directive-byptptpt', 'CISA emergency directive by Mar 2027', 'March 31'),
      fetchPolymarket('us-recession-by-end-of-2027-20260807185409760', 'US recession by end of 2027', '2027'),
    ]),
    Promise.allSettled([
      fetchWiki('Bank_run', 'Bank run'),
      fetchWiki('Cyberattack', 'Cyberattack'),
      fetchWiki('Post-quantum_cryptography', 'Post-quantum cryptography'),
      fetchWiki('Technological_unemployment', 'Technological unemployment'),
    ]),
    Promise.allSettled([
      fetchRss(
        'https://news.google.com/rss/search?q=("keep+cash"+OR+"withdraw+cash"+OR+"bank+run")+bank+when:7d&hl=en-US&gl=US&ceid=US:en',
        'cash-panic',
      ),
      fetchRss(
        'https://news.google.com/rss/search?q=AI+(cyberattack+OR+cryptography+OR+zero-day+OR+benchmark+OR+METR)+when:7d&hl=en-US&gl=US&ceid=US:en',
        'ai-cyber-capabilities',
      ),
      fetchRss(
        'https://news.google.com/rss/search?q=AI+(layoffs+OR+"job+cuts"+OR+productivity+OR+unemployment)+when:7d&hl=en-US&gl=US&ceid=US:en',
        'ai-labor-productivity',
      ),
      fetchRss('https://www.cisa.gov/cybersecurity-advisories/all.xml', 'cisa'),
    ]),
  ]);

  const markets = marketSettled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const polymarket = polySettled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const wiki = wikiSettled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const rss = rssSettled.filter((r) => r.status === 'fulfilled').map((r) => r.value);

  const metrics = {
    generatedAt: new Date().toISOString(),
    metr,
    productivity,
    labor,
    banking: {
      cash,
      allBankDepositsB: +lastAllDep.value.toFixed(1),
      allBankDepositsDate: lastAllDep.date,
      smallBankDepositsB: +lastSmallDep.value.toFixed(1),
      smallBankDepositsDate: lastSmallDep.date,
      smallBankDeposits4wPct: +(((lastSmallDep.value - prev4SmallDep.value) / prev4SmallDep.value) * 100).toFixed(2),
      discountWindowB: +(lastDw.value * 0.001).toFixed(2),
      discountWindowDate: lastDw.date,
    },
    markets,
    polymarket,
    attention: {
      wiki,
      newsVelocity: rss
        .filter((r) => r.sourceLabel !== 'cisa')
        .map((r) => ({
          topic: r.sourceLabel,
          last24h: r.last24h,
          total7d: r.total7d,
          acceleration: r.acceleration,
        })),
    },
  };

  const inbox = {
    generatedAt: metrics.generatedAt,
    feeds: rss.map((r) => ({
      topic: r.sourceLabel,
      last24h: r.last24h,
      acceleration: r.acceleration,
      items: r.topItems,
    })),
  };

  await fs.writeFile(METRICS_PATH, JSON.stringify(metrics, null, 2) + '\n', 'utf8');
  await fs.writeFile(INBOX_PATH, JSON.stringify(inbox, null, 2) + '\n', 'utf8');

  console.log(
    `[fetch-data] Wrote metrics.json: METR=${metr.modelCount} models (latest SOTA: ${metr.latestSota?.name} @ ${metr.latestSota?.p50Minutes}m, doubling=${metr.doublingTimeDaysFrom2023}d), Prod=+${productivity.latestYoyPct}% YoY, UNRATE=${labor.unemploymentRate.value}%, USINFO=${labor.infoSectorJobsK.yoyDeltaK}k YoY, Cash=+${cash.recent4wPct}% (${cash.zScore}σ)`,
  );
}

main().catch((err) => {
  console.error('[fetch-data] FATAL:', err);
  process.exit(1);
});
