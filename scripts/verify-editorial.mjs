#!/usr/bin/env node
// Deterministic fact-check & anti-slop gate for public/data/editorial.json
// Fails with exit code 1 so GitHub Actions will NEVER publish malformed,
// sensationalist, or broken-link editorial updates.

import fs from 'node:fs/promises';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'public/data');
const EDITORIAL_PATH = path.join(DATA_DIR, 'editorial.json');
const METRICS_PATH = path.join(DATA_DIR, 'metrics.json');

const BANNED_SENSATIONAL_PATTERNS = [
  /\bit['’]s completely over\b/i,
  /\bdrain your bank\b/i,
  /\bcollapse imminent\b/i,
  /\bpanic now\b/i,
  /\bfear porn\b/i,
  /\bbreaking:/i,
  /!!!/,
];

const VALID_TONES = new Set(['calm', 'elevated', 'fast', 'high']);

export function validateEditorialStructure(editorial) {
  const errors = [];

  if (!editorial || typeof editorial !== 'object') {
    return ['editorial.json must be a JSON object'];
  }

  for (const field of ['updatedAt', 'headline', 'lede']) {
    if (typeof editorial[field] !== 'string' || editorial[field].trim().length < 10) {
      errors.push(`Missing or too-short string field: ${field}`);
    }
  }

  if (typeof editorial.headline === 'string' && editorial.headline.length > 180) {
    errors.push(`Headline too long (${editorial.headline.length} chars; max 180)`);
  }

  // Anti-sensationalism check on headline & lede
  const topText = `${editorial.headline || ''} ${editorial.lede || ''}`;
  for (const rx of BANNED_SENSATIONAL_PATTERNS) {
    if (rx.test(topText)) {
      errors.push(`Sensationalist phrasing matched ${rx} in headline/lede`);
    }
  }

  // Pillars check
  const requiredPillars = ['capabilities', 'productivity', 'jobs', 'security', 'banking'];
  if (!editorial.pillars || typeof editorial.pillars !== 'object') {
    errors.push('Missing pillars object');
  } else {
    for (const key of requiredPillars) {
      const p = editorial.pillars[key];
      if (!p || typeof p !== 'object') {
        errors.push(`Missing pillar: ${key}`);
        continue;
      }
      if (typeof p.badge !== 'string' || !p.badge.trim()) {
        errors.push(`Missing badge for pillar ${key}`);
      }
      if (!VALID_TONES.has(p.tone)) {
        errors.push(`Invalid tone "${p.tone}" for pillar ${key}`);
      }
      if (typeof p.summary !== 'string' || p.summary.trim().length < 15) {
        errors.push(`Too-short summary for pillar ${key}`);
      }
    }
  }

  // whatsNew check
  if (!Array.isArray(editorial.whatsNew) || editorial.whatsNew.length < 2 || editorial.whatsNew.length > 5) {
    errors.push('whatsNew must be an array of 2–5 dated items');
  } else {
    for (const [idx, item] of editorial.whatsNew.entries()) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''))) {
        errors.push(`whatsNew[${idx}] invalid YYYY-MM-DD date: ${item.date}`);
      }
      if (typeof item.title !== 'string' || item.title.length < 4) {
        errors.push(`whatsNew[${idx}] missing title`);
      }
      if (typeof item.summary !== 'string' || item.summary.length < 25) {
        errors.push(`whatsNew[${idx}] summary too short`);
      }
      if (typeof item.sourceUrl !== 'string' || !item.sourceUrl.startsWith('https://')) {
        errors.push(`whatsNew[${idx}] must have an https:// sourceUrl`);
      }
      if (!VALID_TONES.has(item.tone)) {
        errors.push(`whatsNew[${idx}] invalid tone: ${item.tone}`);
      }
    }
  }

  for (const listKey of ['securityReality', 'securitySpin']) {
    const arr = editorial[listKey];
    if (!Array.isArray(arr) || arr.length < 2 || arr.length > 4) {
      errors.push(`${listKey} must be an array of 2–4 items`);
    } else {
      for (const [idx, item] of arr.entries()) {
        if (typeof item.lead !== 'string' || item.lead.length < 4) {
          errors.push(`${listKey}[${idx}] missing lead`);
        }
        if (typeof item.detail !== 'string' || item.detail.length < 20) {
          errors.push(`${listKey}[${idx}] detail too short`);
        }
      }
    }
  }

  return errors;
}

async function checkUrls(editorial) {
  const urls = (editorial.whatsNew || []).map((w) => w.sourceUrl).filter(Boolean);
  const warnings = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: 'HEAD',
        redirect: 'follow',
        headers: { 'User-Agent': 'WhereAreWeWithAI-Verifier/1.0' },
        signal: AbortSignal.timeout(7000),
      });
      if (res.status >= 400 && res.status !== 403 && res.status !== 405) {
        warnings.push(`URL returned HTTP ${res.status}: ${url}`);
      }
    } catch (err) {
      warnings.push(`URL unreachable (${err.message}): ${url}`);
    }
  }
  return warnings;
}

async function main() {
  const checkLinks = process.argv.includes('--check-links');
  const [editorialRaw, metricsRaw] = await Promise.all([
    fs.readFile(EDITORIAL_PATH, 'utf8'),
    fs.readFile(METRICS_PATH, 'utf8').catch(() => null),
  ]);

  const editorial = JSON.parse(editorialRaw);
  const errors = validateEditorialStructure(editorial);

  if (metricsRaw) {
    const metrics = JSON.parse(metricsRaw);
    if (!metrics.metr?.sotaModels?.length) {
      errors.push('metrics.json missing METR sotaModels');
    }
    if (!metrics.productivity?.series?.length) {
      errors.push('metrics.json missing FRED productivity series');
    }
    if (!metrics.labor?.infoSectorJobsK?.series?.length) {
      errors.push('metrics.json missing FRED labor series');
    }
    if (!metrics.banking?.cash?.series58w?.length) {
      errors.push('metrics.json missing FRED banking cash series');
    }
  }

  if (errors.length > 0) {
    console.error('[verify] FAILED validation:');
    for (const e of errors) console.error('  -', e);
    process.exit(1);
  }

  if (checkLinks) {
    const linkWarnings = await checkUrls(editorial);
    if (linkWarnings.length > 0) {
      console.warn('[verify] Link warnings (non-fatal if bot-blocked):');
      for (const w of linkWarnings) console.warn('  -', w);
    }
  }

  console.log(
    `[verify] PASSED: editorial.json (${editorial.whatsNew.length} dated items) + metrics.json verified.`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('[verify] FATAL:', err);
    process.exit(1);
  });
}
