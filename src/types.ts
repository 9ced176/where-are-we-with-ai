export type Tone = 'calm' | 'elevated' | 'fast' | 'high';

export interface MetrModelPoint {
  id: string;
  name: string;
  releaseDate: string;
  isSota: boolean;
  p50Minutes: number;
  p50CiLow: number | null;
  p50CiHigh: number | null;
  p80Minutes: number | null;
  averageScore: number | null;
}

export interface MetricsData {
  generatedAt: string;
  metr: {
    sourceUrl: string;
    benchmarkName: string;
    doublingTimeDaysAllTime: number;
    doublingTimeDaysFrom2023: number;
    doublingTimeCiLow: number;
    doublingTimeCiHigh: number;
    modelCount: number;
    latestSota: MetrModelPoint | null;
    sotaModels: MetrModelPoint[];
    allModels: MetrModelPoint[];
  };
  productivity: {
    latestDate: string;
    latestIndex: number;
    latestYoyPct: number;
    latestQoqAnnPct: number;
    threeYrAnnPct: number;
    preAiAvgYoyPct: number;
    series: Array<{ date: string; value: number; yoyPct: number }>;
  };
  labor: {
    unemploymentRate: { date: string; value: number; yoyDiffPp: number };
    youthUnemploymentRate: { date: string; value: number; yoyDiffPp: number };
    infoSectorJobsK: {
      date: string;
      value: number;
      yoyDeltaK: number;
      yoyPct: number;
      series: Array<{ date: string; value: number }>;
    };
    profTechJobsK: { date: string; value: number; yoyDeltaK: number; yoyPct: number };
    jobOpeningsM: { date: string; value: number; yoyPct: number };
    initialClaimsK: { date: string; value: number };
  };
  banking: {
    cash: {
      latestDate: string;
      latestLevelB: number;
      recent1wDeltaB: number;
      recent4wDeltaB: number;
      recent4wPct: number;
      seasonalMean4wPct: number;
      seasonalStd4wPct: number;
      zScore: number;
      series58w: Array<{ date: string; value: number }>;
    };
    allBankDepositsB: number;
    allBankDepositsDate: string;
    smallBankDepositsB: number;
    smallBankDepositsDate: string;
    smallBankDeposits4wPct: number;
    discountWindowB: number;
    discountWindowDate: string;
  };
  markets: Array<{
    symbol: string;
    label: string;
    price: number;
    date: string;
    chg1dPct: number;
    chg30dPct: number;
  }>;
  polymarket: Array<{
    slug: string;
    label: string;
    question: string;
    probPct: number;
    volumeUsd: number;
    resolved: boolean;
    url: string;
  }>;
  attention: {
    wiki: Array<{
      article: string;
      label: string;
      latestViews: number;
      baselineAvgViews: number;
      surgeRatio: number;
    }>;
    newsVelocity: Array<{
      topic: string;
      last24h: number;
      total7d: number;
      acceleration: number;
    }>;
  };
}

export interface EditorialData {
  updatedAt: string;
  generatedBy: string;
  headline: string;
  lede: string;
  pillars: Record<
    'capabilities' | 'productivity' | 'jobs' | 'security' | 'banking',
    { badge: string; tone: Tone; summary: string }
  >;
  whatsNew: Array<{
    title: string;
    date: string;
    sourceLabel: string;
    sourceUrl: string;
    badge: string;
    tone: Tone;
    summary: string;
  }>;
  securityReality: Array<{ lead: string; detail: string }>;
  securitySpin: Array<{ lead: string; detail: string }>;
  notes: {
    layoffsNote: string;
    marketsNote: string;
  };
}
