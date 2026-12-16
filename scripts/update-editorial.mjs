#!/usr/bin/env node
// Self-updating AI Editorial Synthesizer + Anti-Slop Critic Gate
// Reads:
//   public/data/metrics.json      (deterministic FRED, METR, Yahoo, Polymarket, Wiki data)
//   public/data/news-inbox.json   (recent RSS headlines & URLs)
//   public/data/editorial.json    (previous verified edition for continuity)
// Writes:
//   public/data/editorial.json    (ONLY if strict schema + critic validation passes)
//
// Auto-detects provider from env secrets:
//   ANTHROPIC_API_KEY | OPENAI_API_KEY | GEMINI_API_KEY
// Optional overrides:
//   EDITORIAL_PROVIDER=anthropic|openai|gemini
//   EDITORIAL_MODEL=...

import fs from 'node:fs/promises';
import path from 'node:path';
import { validateEditorialStructure } from './verify-editorial.mjs';

const DATA_DIR = path.resolve(process.cwd(), 'public/data');
const METRICS_PATH = path.join(DATA_DIR, 'metrics.json');
const INBOX_PATH = path.join(DATA_DIR, 'news-inbox.json');
const EDITORIAL_PATH = path.join(DATA_DIR, 'editorial.json');

function resolveProvider() {
  const pref = (process.env.EDITORIAL_PROVIDER || '').toLowerCase();
  const configs = {
    anthropic: process.env.ANTHROPIC_API_KEY
      ? {
          provider: 'anthropic',
          apiKey: process.env.ANTHROPIC_API_KEY,
          model: process.env.EDITORIAL_MODEL || 'claude-sonnet-4-20250514',
        }
      : null,
    openai: process.env.OPENAI_API_KEY
      ? {
          provider: 'openai',
          apiKey: process.env.OPENAI_API_KEY,
          model: process.env.EDITORIAL_MODEL || 'gpt-4.1-mini',
        }
      : null,
    gemini: process.env.GEMINI_API_KEY
      ? {
          provider: 'gemini',
          apiKey: process.env.GEMINI_API_KEY,
          model: process.env.EDITORIAL_MODEL || 'gemini-2.5-flash',
        }
      : null,
  };

  if (pref && configs[pref]) return configs[pref];
  return configs.anthropic || configs.openai || configs.gemini || null;
}

async function callLlmJson(cfg, systemPrompt, userPrompt) {
  let raw = '';
  if (cfg.provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 2200,
        temperature: 0.2,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${await res.text()}`);
    const data = await res.json();
    raw = data.content?.[0]?.text || '';
  } else if (cfg.provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        response_format: { type: 'json_object' },
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${await res.text()}`);
    const data = await res.json();
    raw = data.choices?.[0]?.message?.content || '';
  } else if (cfg.provider === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
        }),
      },
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${await res.text()}`);
    const data = await res.json();
    raw = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('LLM did not return a JSON object');
  return JSON.parse(match[0]);
}

function buildCompactMetricsSummary(metrics) {
  return {
    generatedAt: metrics.generatedAt,
    metr: {
      benchmarkName: metrics.metr.benchmarkName,
      doublingTimeDaysFrom2023: metrics.metr.doublingTimeDaysFrom2023,
      latestSota: metrics.metr.latestSota,
      recentSota: metrics.metr.sotaModels.slice(-4),
    },
    productivity: {
      latestDate: metrics.productivity.latestDate,
      latestYoyPct: metrics.productivity.latestYoyPct,
      latestQoqAnnPct: metrics.productivity.latestQoqAnnPct,
      threeYrAnnPct: metrics.productivity.threeYrAnnPct,
      preAiAvgYoyPct: metrics.productivity.preAiAvgYoyPct,
    },
    labor: {
      unemploymentRate: metrics.labor.unemploymentRate,
      youthUnemploymentRate: metrics.labor.youthUnemploymentRate,
      infoSectorJobsK: {
        date: metrics.labor.infoSectorJobsK.date,
        value: metrics.labor.infoSectorJobsK.value,
        yoyDeltaK: metrics.labor.infoSectorJobsK.yoyDeltaK,
        yoyPct: metrics.labor.infoSectorJobsK.yoyPct,
      },
      profTechJobsK: metrics.labor.profTechJobsK,
      jobOpeningsM: metrics.labor.jobOpeningsM,
      initialClaimsK: metrics.labor.initialClaimsK,
    },
    banking: {
      cash4wDeltaB: metrics.banking.cash.recent4wDeltaB,
      cash4wPct: metrics.banking.cash.recent4wPct,
      cashNormal4wPct: metrics.banking.cash.seasonalMean4wPct,
      cashZScore: metrics.banking.cash.zScore,
      cashDate: metrics.banking.cash.latestDate,
      smallBankDepositsB: metrics.banking.smallBankDepositsB,
      smallBankDeposits4wPct: metrics.banking.smallBankDeposits4wPct,
      discountWindowB: metrics.banking.discountWindowB,
      discountWindowDate: metrics.banking.discountWindowDate,
    },
    markets: metrics.markets,
    polymarket: metrics.polymarket,
    attention: metrics.attention,
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const cfg = resolveProvider();

  if (!cfg) {
    console.log(
      '[update-editorial] No ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY set; keeping existing verified editorial.json.',
    );
    return;
  }

  const [metricsRaw, inboxRaw, prevEditorialRaw] = await Promise.all([
    fs.readFile(METRICS_PATH, 'utf8'),
    fs.readFile(INBOX_PATH, 'utf8'),
    fs.readFile(EDITORIAL_PATH, 'utf8'),
  ]);

  const metrics = JSON.parse(metricsRaw);
  const inbox = JSON.parse(inboxRaw);
  const prevEditorial = JSON.parse(prevEditorialRaw);
  const compactMetrics = buildCompactMetricsSummary(metrics);

  const writerSystem = `You are the editor of "Where Are We With AI?", a calm, rigorously factual public check-in page in the style of Our World in Data and NYT Upshot.
Rules:
1. NEVER fear-monger, hype, or exaggerate. Write plainly, concisely, and calmly.
2. NEVER invent a number, date, or URL. Every number you cite MUST match the exact numbers in the provided metrics JSON.
3. Preserve accurate entries from the previous editorial.json unless genuinely superseded by newer verified facts in metrics.json or news-inbox.json.
4. Every item in "whatsNew" MUST have a real YYYY-MM-DD date and an exact https:// URL from either the previous editorial.json or news-inbox.json.
5. Return ONLY valid JSON matching the exact schema of previous editorial.json. Valid tone values are strictly: "calm", "elevated", "fast", "high".`;

  const writerUser = `Today (UTC): ${new Date().toISOString()}

LIVE DETERMINISTIC METRICS:
${JSON.stringify(compactMetrics, null, 2)}

RECENT NEWS INBOX (last 7 days):
${JSON.stringify(inbox.feeds, null, 2)}

PREVIOUS VERIFIED EDITORIAL.JSON (keep unchanged where still current):
${JSON.stringify(prevEditorial, null, 2)}

Produce the updated editorial.json reflecting the latest metrics and any genuinely significant new developments.`;

  console.log(`[update-editorial] Pass 1 (Writer) using ${cfg.provider}:${cfg.model}...`);
  const draft = await callLlmJson(cfg, writerSystem, writerUser);

  const criticSystem = `You are a strict fact-checking copy editor reviewing a candidate editorial.json before automatic publication.
Check every single claim against the live metrics JSON:
- Fix any number that does not match metrics.json.
- Tone down any sensational, alarmist, or speculative phrasing.
- Remove any unverified URLs (keep only URLs present in previous editorial.json or news-inbox.json).
- Ensure updatedAt is the current ISO timestamp and generatedBy is "${cfg.provider}:${cfg.model}".
Return ONLY the corrected, publication-ready JSON object.`;

  const criticUser = `LIVE METRICS:\n${JSON.stringify(compactMetrics)}\n\nCANDIDATE EDITORIAL:\n${JSON.stringify(draft, null, 2)}`;

  console.log(`[update-editorial] Pass 2 (Critic & Fact-Check) using ${cfg.provider}:${cfg.model}...`);
  const checked = await callLlmJson(cfg, criticSystem, criticUser);
  checked.updatedAt = new Date().toISOString();
  checked.generatedBy = `${cfg.provider}:${cfg.model}`;

  const errors = validateEditorialStructure(checked);
  if (errors.length > 0) {
    console.error('[update-editorial] Candidate rejected by deterministic validator:');
    for (const e of errors) console.error('  -', e);
    process.exit(1);
  }

  if (dryRun) {
    console.log('[update-editorial] Dry-run passed validation:\n', JSON.stringify(checked, null, 2));
    return;
  }

  await fs.writeFile(EDITORIAL_PATH, JSON.stringify(checked, null, 2) + '\n', 'utf8');
  console.log(`[update-editorial] Updated editorial.json cleanly (${checked.generatedBy}).`);
}

main().catch((err) => {
  console.error('[update-editorial] FATAL:', err);
  process.exit(1);
});
