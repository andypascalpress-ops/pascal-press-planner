/**
 * Google Search Console client (read-only) for the SEO tab.
 *
 * Auth: a Google service account, base64 JSON key in GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON, or the planner's
 * existing GOOGLE_ANALYTICS_SERVICE_ACCOUNT_JSON if that's set. The service account's email must be added as a user
 * (Restricted is enough) on each Search Console property.
 *
 * Sites: GSC_PP_SITE / GSC_ETZ_SITE, defaulting to the URL-prefix properties https://pascalpress.com.au/ and
 * https://www.exceltestzone.com.au/ (the main websites; blog.pascalpress.com.au and the learning.* app subdomains are
 * separate properties). Use the exact property name shown in Search Console.
 */
import { createSign } from 'crypto';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://searchconsole.googleapis.com/webmasters/v3';
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

export type SeoSite = 'pp' | 'etz';
export const SITE_LABEL: Record<SeoSite, string> = { pp: 'Pascal Press', etz: 'Excel Test Zone' };
export function siteProperty(site: SeoSite): string {
  return site === 'pp'
    ? (process.env.GSC_PP_SITE || 'https://pascalpress.com.au/')
    : (process.env.GSC_ETZ_SITE || 'https://www.exceltestzone.com.au/');
}
/** Searches that count as "brand" for each site (searched case-insensitively). */
export const BRAND_PATTERN: Record<SeoSite, RegExp> = {
  pp: /pascal|excel|targeting|blake|abc reading|reading eggs|mathseeds/i,
  etz: /excel|test ?zone|exceltestzone|etz/i,
};

function keyJson(): { client_email: string; private_key: string } | null {
  const raw = process.env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_ANALYTICS_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try { return JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); } catch { return null; }
}

/** The service account email to add in Search Console (not a secret). */
export function serviceAccountEmail(): string | null {
  return keyJson()?.client_email ?? null;
}

const b64url = (b: string | Buffer) => (typeof b === 'string' ? Buffer.from(b) : b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

let cached: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const key = keyJson();
  if (!key) throw new Error('No service account key set (GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON or GOOGLE_ANALYTICS_SERVICE_ACCOUNT_JSON).');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }))}`;
  const signer = createSign('RSA-SHA256'); signer.update(unsigned);
  const jwt = `${unsigned}.${b64url(signer.sign(key.private_key))}`;
  const res = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }), cache: 'no-store' });
  const data = await res.json();
  if (!data.access_token) throw new Error(`Search Console auth failed: ${data.error_description ?? data.error ?? 'unknown error'}`);
  cached = { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cached.token;
}

/** Properties the service account can see, with its permission level. */
export async function listSites(): Promise<{ siteUrl: string; permissionLevel: string }[]> {
  const res = await fetch(`${API}/sites`, { headers: { Authorization: `Bearer ${await accessToken()}` }, cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) throw new Error(`Search Console sites: ${data?.error?.message ?? res.status}`);
  return data.siteEntry ?? [];
}

export interface GscRow { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }

async function query(site: SeoSite, body: Record<string, unknown>): Promise<GscRow[]> {
  const res = await fetch(`${API}/sites/${encodeURIComponent(siteProperty(site))}/searchAnalytics/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Search Console (${SITE_LABEL[site]}): ${data?.error?.message ?? res.status}`);
  return data.rows ?? [];
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface SeoQueryRow { query: string; clicks: number; impressions: number; ctr: number; position: number; prevClicks: number | null; prevPosition: number | null; brand: boolean }
export interface SeoPageRow { page: string; clicks: number; impressions: number; ctr: number; position: number; prevClicks: number | null }
export interface SeoReport {
  site: SeoSite; property: string;
  period: { start: string; end: string }; previous: { start: string; end: string };
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  prevTotals: { clicks: number; impressions: number; ctr: number; position: number };
  daily: { date: string; clicks: number; impressions: number }[];
  brandSplit: { brandClicks: number; nonBrandClicks: number; prevBrandClicks: number; prevNonBrandClicks: number };
  topQueries: SeoQueryRow[];
  quickWins: SeoQueryRow[];
  risers: SeoQueryRow[];
  fallers: SeoQueryRow[];
  topPages: SeoPageRow[];
  losingPages: SeoPageRow[];
}

/**
 * Search performance for the last `days` days of available data (Search Console runs about 2–3 days behind),
 * compared with the same number of days before that.
 */
export async function fetchSeoReport(site: SeoSite, days: number): Promise<SeoReport> {
  const end = new Date(); end.setUTCDate(end.getUTCDate() - 3);
  const start = new Date(end); start.setUTCDate(start.getUTCDate() - (days - 1));
  const pEnd = new Date(start); pEnd.setUTCDate(pEnd.getUTCDate() - 1);
  const pStart = new Date(pEnd); pStart.setUTCDate(pStart.getUTCDate() - (days - 1));
  const cur = { startDate: ymd(start), endDate: ymd(end) }, prev = { startDate: ymd(pStart), endDate: ymd(pEnd) };

  const [tot, ptot, daily, q, pq, pages, ppages] = await Promise.all([
    query(site, { ...cur }), query(site, { ...prev }),
    query(site, { ...cur, dimensions: ['date'], rowLimit: 500 }),
    query(site, { ...cur, dimensions: ['query'], rowLimit: 5000 }),
    query(site, { ...prev, dimensions: ['query'], rowLimit: 5000 }),
    query(site, { ...cur, dimensions: ['page'], rowLimit: 1000 }),
    query(site, { ...prev, dimensions: ['page'], rowLimit: 1000 }),
  ]);
  const t = (rows: GscRow[]) => ({ clicks: rows[0]?.clicks ?? 0, impressions: rows[0]?.impressions ?? 0, ctr: rows[0]?.ctr ?? 0, position: r1(rows[0]?.position ?? 0) });
  const prevQ = new Map(pq.map(r => [r.keys[0]!, r]));
  const prevP = new Map(ppages.map(r => [r.keys[0]!, r]));
  const brand = BRAND_PATTERN[site];
  const queries: SeoQueryRow[] = q.map(r => {
    const p = prevQ.get(r.keys[0]!);
    return { query: r.keys[0]!, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r1(r.position), prevClicks: p ? p.clicks : null, prevPosition: p ? r1(p.position) : null, brand: brand.test(r.keys[0]!) };
  });
  const pageRows: SeoPageRow[] = pages.map(r => ({ page: r.keys[0]!, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r1(r.position), prevClicks: prevP.get(r.keys[0]!)?.clicks ?? null }));
  const sum = (rows: GscRow[], isBrand: boolean) => rows.filter(r => brand.test(r.keys[0]!) === isBrand).reduce((s, r) => s + r.clicks, 0);
  const changed = queries.filter(r => r.prevClicks != null && r.impressions >= 50);

  return {
    site, property: siteProperty(site),
    period: { start: cur.startDate, end: cur.endDate }, previous: { start: prev.startDate, end: prev.endDate },
    totals: t(tot), prevTotals: t(ptot),
    daily: daily.map(r => ({ date: r.keys[0]!, clicks: r.clicks, impressions: r.impressions })).sort((a, b) => a.date.localeCompare(b.date)),
    brandSplit: { brandClicks: sum(q, true), nonBrandClicks: sum(q, false), prevBrandClicks: sum(pq, true), prevNonBrandClicks: sum(pq, false) },
    topQueries: queries.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 50),
    // page-2 and bottom-of-page-1 searches with real demand: the quickest ranking wins
    quickWins: queries.filter(r => !r.brand && r.position >= 8 && r.position <= 20 && r.impressions >= 100).sort((a, b) => b.impressions - a.impressions).slice(0, 25),
    risers: changed.filter(r => r.clicks - (r.prevClicks ?? 0) > 0).sort((a, b) => (b.clicks - (b.prevClicks ?? 0)) - (a.clicks - (a.prevClicks ?? 0))).slice(0, 15),
    fallers: changed.filter(r => r.clicks - (r.prevClicks ?? 0) < 0).sort((a, b) => (a.clicks - (a.prevClicks ?? 0)) - (b.clicks - (b.prevClicks ?? 0))).slice(0, 15),
    topPages: pageRows.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 30),
    losingPages: pageRows.filter(r => r.prevClicks != null && r.prevClicks >= 20 && r.clicks < r.prevClicks * 0.75).sort((a, b) => (a.clicks - (a.prevClicks ?? 0)) - (b.clicks - (b.prevClicks ?? 0))).slice(0, 15),
  };
}

// ---------------------------------------------------------------------------
// AEO: question-style and conversational searches (the kind people also ask AI assistants, and that trigger AI Overviews)
// ---------------------------------------------------------------------------

const QUESTION_START = /^(how|what|which|why|when|where|who|is|are|can|could|do|does|should|will|would|best|top|recommended|good)\b/i;
const TOPICS: [string, RegExp][] = [
  ['NAPLAN', /naplan/i], ['Selective schools', /selective/i], ['Opportunity Class', /opportunity class|\boc\b/i],
  ['Scholarship', /scholarship/i], ['HSC', /\bhsc\b|year 1[12]\b/i], ['Maths', /math/i], ['English & reading', /english|reading|comprehension|writing|spelling|grammar/i],
  ['Practice tests', /practice|test|exam|past paper/i], ['Workbooks & books', /book|workbook/i], ['Kindergarten / early years', /kinder|prep|foundation|early|preschool/i],
];

export interface AeoQuestionRow { query: string; clicks: number; impressions: number; ctr: number; position: number; kind: 'question' | 'conversational' }
export interface AeoQuestions {
  questionCount: number; clicks: number; impressions: number; prevClicks: number; prevImpressions: number;
  top: AeoQuestionRow[];
  /** Questions with plenty of searches where you're not in the top 5: content to write or improve. */
  gaps: AeoQuestionRow[];
  topics: { topic: string; impressions: number; clicks: number; questions: number }[];
}

export async function fetchQuestionSearches(site: SeoSite, days: number): Promise<AeoQuestions> {
  const end = new Date(); end.setUTCDate(end.getUTCDate() - 3);
  const start = new Date(end); start.setUTCDate(start.getUTCDate() - (days - 1));
  const pEnd = new Date(start); pEnd.setUTCDate(pEnd.getUTCDate() - 1);
  const pStart = new Date(pEnd); pStart.setUTCDate(pStart.getUTCDate() - (days - 1));
  const [cur, prev] = await Promise.all([
    query(site, { startDate: ymd(start), endDate: ymd(end), dimensions: ['query'], rowLimit: 25000 }),
    query(site, { startDate: ymd(pStart), endDate: ymd(pEnd), dimensions: ['query'], rowLimit: 25000 }),
  ]);
  const classify = (q: string): AeoQuestionRow['kind'] | null =>
    QUESTION_START.test(q) || q.includes('?') ? 'question' : q.trim().split(/\s+/).length >= 6 ? 'conversational' : null;
  const pick = (rows: GscRow[]) => rows.filter(r => classify(r.keys[0]!) !== null);
  const c = pick(cur), p = pick(prev);
  const rowsOut: AeoQuestionRow[] = c.map(r => ({ query: r.keys[0]!, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r1(r.position), kind: classify(r.keys[0]!)! }));
  const topics = TOPICS.map(([topic, re]) => {
    const m = rowsOut.filter(r => re.test(r.query));
    return { topic, impressions: m.reduce((s, r) => s + r.impressions, 0), clicks: m.reduce((s, r) => s + r.clicks, 0), questions: m.length };
  }).filter(t => t.questions > 0).sort((a, b) => b.impressions - a.impressions);
  return {
    questionCount: rowsOut.length,
    clicks: c.reduce((s, r) => s + r.clicks, 0), impressions: c.reduce((s, r) => s + r.impressions, 0),
    prevClicks: p.reduce((s, r) => s + r.clicks, 0), prevImpressions: p.reduce((s, r) => s + r.impressions, 0),
    top: rowsOut.slice().sort((a, b) => b.impressions - a.impressions).slice(0, 40),
    gaps: rowsOut.filter(r => r.impressions >= 30 && r.position > 5).sort((a, b) => b.impressions - a.impressions).slice(0, 25),
    topics,
  };
}
