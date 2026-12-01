'use client';

/**
 * SEO tab: Google Search Console performance for Pascal Press and Excel Test Zone.
 * Clicks, impressions, CTR and average position vs the previous period, a daily clicks chart, brand vs non-brand,
 * top searches, quick wins (positions 8–20), biggest gains and drops, and top / losing pages.
 */
import { useEffect, useMemo, useState } from 'react';
import AeoSection from './AeoSection';

type Site = 'pp' | 'etz';
interface QRow { query: string; clicks: number; impressions: number; ctr: number; position: number; prevClicks: number | null; prevPosition: number | null; brand: boolean }
interface PRow { page: string; clicks: number; impressions: number; ctr: number; position: number; prevClicks: number | null }
interface Report {
  error?: string; property: string;
  period: { start: string; end: string }; previous: { start: string; end: string };
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  prevTotals: { clicks: number; impressions: number; ctr: number; position: number };
  daily: { date: string; clicks: number; impressions: number }[];
  brandSplit: { brandClicks: number; nonBrandClicks: number; prevBrandClicks: number; prevNonBrandClicks: number };
  topQueries: QRow[]; quickWins: QRow[]; risers: QRow[]; fallers: QRow[]; topPages: PRow[]; losingPages: PRow[];
}
interface Status { serviceAccountEmail: string | null; sites: { siteUrl: string; permissionLevel: string }[] | null; error: string | null; expected: Record<Site, string>; }

const SITES: { key: Site; label: string; color: string }[] = [
  { key: 'pp', label: 'Pascal Press', color: '#2563eb' },
  { key: 'etz', label: 'Excel Test Zone', color: '#059669' },
];
const n = (v: number) => Math.round(v).toLocaleString('en-AU');
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const day = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortPage = (u: string) => u.replace(/^https?:\/\/(www\.)?[^/]+/, '') || '/';

function Delta({ cur, prev, invert = false, unit = '%' }: { cur: number; prev: number | null | undefined; invert?: boolean; unit?: '%' | 'pos' }) {
  if (prev == null || prev === 0) return null;
  if (unit === 'pos') {
    const d = Math.round((prev - cur) * 10) / 10; // lower position = better
    if (Math.abs(d) < 0.1) return <span className="text-xs text-gray-400">no change</span>;
    return <span className={`text-xs font-semibold ${d > 0 ? 'text-emerald-600' : 'text-red-600'}`}>{d > 0 ? '↑' : '↓'} {Math.abs(d)}</span>;
  }
  const d = (cur - prev) / prev, good = invert ? d < 0 : d > 0;
  return <span className={`text-xs font-semibold ${good ? 'text-emerald-600' : 'text-red-600'}`}>{d >= 0 ? '↑' : '↓'} {Math.abs(Math.round(d * 100))}%</span>;
}

function Card({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      {note ? <p className="mb-3 mt-0.5 text-xs text-gray-400">{note}</p> : <div className="mb-3" />}
      {children}
    </section>
  );
}

function QueryTable({ rows, mode }: { rows: QRow[]; mode: 'top' | 'change' | 'win' }) {
  if (!rows.length) return <p className="text-sm text-gray-400">Nothing to show for this period.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead><tr className="text-left text-[11px] text-gray-400">
          <th className="py-1 font-medium">Search</th><th className="py-1 text-right font-medium">Clicks</th>
          <th className="py-1 text-right font-medium">{mode === 'change' ? 'Before' : 'Impr.'}</th>
          <th className="py-1 text-right font-medium">CTR</th><th className="py-1 text-right font-medium">Position</th>
        </tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.query} className="border-t border-gray-50">
            <td className="py-1.5 pr-3 text-gray-800">{r.query}{r.brand && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">brand</span>}</td>
            <td className="py-1.5 text-right font-medium text-gray-900">{n(r.clicks)} {mode !== 'win' && <Delta cur={r.clicks} prev={r.prevClicks} />}</td>
            <td className="py-1.5 text-right text-gray-500">{mode === 'change' ? (r.prevClicks != null ? n(r.prevClicks) : '–') : n(r.impressions)}</td>
            <td className="py-1.5 text-right text-gray-500">{pct(r.ctr)}</td>
            <td className="py-1.5 text-right text-gray-700">{r.position} {mode !== 'win' && <Delta cur={r.position} prev={r.prevPosition} unit="pos" />}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function PageTable({ rows }: { rows: PRow[] }) {
  if (!rows.length) return <p className="text-sm text-gray-400">Nothing to show for this period.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead><tr className="text-left text-[11px] text-gray-400"><th className="py-1 font-medium">Page</th><th className="py-1 text-right font-medium">Clicks</th><th className="py-1 text-right font-medium">Before</th><th className="py-1 text-right font-medium">Position</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.page} className="border-t border-gray-50">
            <td className="max-w-[420px] truncate py-1.5 pr-3"><a href={r.page} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{shortPage(r.page)}</a></td>
            <td className="py-1.5 text-right font-medium text-gray-900">{n(r.clicks)} <Delta cur={r.clicks} prev={r.prevClicks} /></td>
            <td className="py-1.5 text-right text-gray-500">{r.prevClicks != null ? n(r.prevClicks) : '–'}</td>
            <td className="py-1.5 text-right text-gray-700">{r.position}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function ClicksChart({ data, color }: { data: { date: string; clicks: number }[]; color: string }) {
  const w = 900, h = 160, pad = 24;
  const max = Math.max(1, ...data.map(d => d.clicks));
  const pts = data.map((d, i) => [pad + (i * (w - pad * 2)) / Math.max(1, data.length - 1), h - pad - (d.clicks / max) * (h - pad * 2)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = pts.length ? `${line} L${pts[pts.length - 1]![0].toFixed(1)},${h - pad} L${pts[0]![0].toFixed(1)},${h - pad} Z` : '';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-40 w-full" role="img" aria-label="Clicks by day">
      <defs><linearGradient id="seoFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.25" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      {[0.25, 0.5, 0.75, 1].map(f => <line key={f} x1={pad} x2={w - pad} y1={h - pad - f * (h - pad * 2)} y2={h - pad - f * (h - pad * 2)} stroke="#f1f5f9" />)}
      <path d={area} fill="url(#seoFill)" /><path d={line} fill="none" stroke={color} strokeWidth="2" />
      {data.length > 0 && <><text x={pad} y={h - 6} fontSize="11" fill="#94a3b8">{day(data[0]!.date)}</text><text x={w - pad} y={h - 6} fontSize="11" fill="#94a3b8" textAnchor="end">{day(data[data.length - 1]!.date)}</text><text x={pad} y={pad - 8} fontSize="11" fill="#94a3b8">{n(max)} clicks</text></>}
    </svg>
  );
}

export default function SeoTab() {
  const [site, setSite] = useState<Site>('pp');
  const [days, setDays] = useState(28);
  const [mode, setMode] = useState<'seo' | 'aeo'>('seo');
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  const color = SITES.find(s => s.key === site)!.color;

  useEffect(() => { fetch('/api/seo?status=1').then(r => r.json()).then(setStatus).catch(() => setStatus(null)); }, []);
  useEffect(() => {
    let cancelled = false; setLoading(true);
    fetch(`/api/seo?site=${site}&days=${days}`).then(r => r.json()).then(j => { if (!cancelled) setReport(j); })
      .catch(e => { if (!cancelled) setReport({ error: e instanceof Error ? e.message : 'Failed to load' } as Report); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [site, days]);

  const setupProblem = useMemo(() => {
    if (!status) return null;
    if (!status.serviceAccountEmail) return 'no-key';
    const have = new Set((status.sites ?? []).map(s => s.siteUrl));
    if (status.error || !have.has(status.expected[site])) return 'no-access';
    return null;
  }, [status, site]);

  const r = report && !report.error ? report : null;
  const bs = r?.brandSplit;

  return (
    <div className="flex-1 overflow-y-auto bg-gray-50">
      <div className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-500">SEO</p>
            <h2 className="text-2xl font-bold text-gray-900">{mode === 'seo' ? 'Google search performance' : 'AI assistants (AEO)'}</h2>
            {mode === 'seo' && r && <p className="text-sm text-gray-500">{day(r.period.start)} – {day(r.period.end)} vs {day(r.previous.start)} – {day(r.previous.end)} · Search Console runs about 3 days behind</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="flex rounded-xl border border-gray-200 bg-white p-1 shadow-sm">
              {([['seo', 'Google search (SEO)'], ['aeo', 'AI assistants (AEO)']] as const).map(([k, label]) => <button key={k} onClick={() => setMode(k)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${mode === k ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{label}</button>)}
            </div>
            <div className="flex rounded-xl border border-gray-200 bg-white p-1 shadow-sm">
              {SITES.map(s => <button key={s.key} onClick={() => setSite(s.key)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${site === s.key ? 'text-white' : 'text-gray-600 hover:bg-gray-100'}`} style={site === s.key ? { background: s.color } : undefined}>{s.label}</button>)}
            </div>
            <div className="flex rounded-xl border border-gray-200 bg-white p-1 shadow-sm">
              {[7, 28, 90].map(d => <button key={d} onClick={() => setDays(d)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${days === d ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>Last {d} days</button>)}
            </div>
          </div>
        </div>

        {mode === 'aeo' && <AeoSection site={site} days={days} color={color} />}

        {mode === 'seo' && setupProblem && status && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Search Console isn&rsquo;t connected for {SITES.find(s => s.key === site)!.label} yet</p>
            {setupProblem === 'no-key'
              ? <p className="mt-1">No Google service account key is set in Vercel. Add <code>GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON</code> (base64 of the key file).</p>
              : <p className="mt-1">In Search Console, open <b>{status.expected[site]}</b> → Settings → <b>Users and permissions</b> → <b>Add user</b>, and add <code className="rounded bg-white px-1">{status.serviceAccountEmail}</code> with <b>Restricted</b> permission. {status.sites && status.sites.length > 0 && <>It can currently see: {status.sites.map(s => s.siteUrl).join(', ')}.</>}</p>}
          </div>
        )}

        {mode === 'seo' && loading && <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />}
        {mode === 'seo' && !loading && report?.error && !setupProblem && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Couldn&rsquo;t load Search Console: {report.error}</div>}

        {mode === 'seo' && !loading && r && (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {([
                ['Clicks from Google', n(r.totals.clicks), <Delta key="c" cur={r.totals.clicks} prev={r.prevTotals.clicks} />, `Previous: ${n(r.prevTotals.clicks)}`],
                ['Impressions', n(r.totals.impressions), <Delta key="i" cur={r.totals.impressions} prev={r.prevTotals.impressions} />, `Previous: ${n(r.prevTotals.impressions)}`],
                ['Click-through rate', pct(r.totals.ctr), <Delta key="t" cur={r.totals.ctr} prev={r.prevTotals.ctr} />, `Previous: ${pct(r.prevTotals.ctr)}`],
                ['Average position', String(r.totals.position), <Delta key="p" cur={r.totals.position} prev={r.prevTotals.position} unit="pos" />, `Previous: ${r.prevTotals.position} (lower is better)`],
              ] as const).map(([label, value, delta, sub]) => (
                <div key={label} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{label}</p>
                  <p className="mt-1 flex items-baseline gap-2"><span className="text-2xl font-bold tabular-nums text-gray-900">{value}</span>{delta}</p>
                  <p className="text-xs text-gray-400">{sub}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2"><Card title="Clicks by day"><ClicksChart data={r.daily} color={color} /></Card></div>
              {bs && (
                <Card title="Brand vs non-brand" note="Non-brand = people who didn't search your name: the clicks SEO work wins">
                  {(() => {
                    const total = Math.max(1, bs.brandClicks + bs.nonBrandClicks), share = bs.nonBrandClicks / total;
                    return (
                      <div className="space-y-3">
                        <div className="flex h-3 overflow-hidden rounded-full bg-gray-100"><div style={{ width: `${share * 100}%`, background: color }} /><div className="flex-1 bg-gray-300" /></div>
                        <div className="flex justify-between text-sm"><span><b className="tabular-nums">{n(bs.nonBrandClicks)}</b> non-brand <Delta cur={bs.nonBrandClicks} prev={bs.prevNonBrandClicks} /></span><span className="text-gray-500"><b className="tabular-nums">{n(bs.brandClicks)}</b> brand <Delta cur={bs.brandClicks} prev={bs.prevBrandClicks} /></span></div>
                        <p className="text-xs text-gray-400">{Math.round(share * 100)}% of clicks come from non-brand searches.</p>
                      </div>
                    );
                  })()}
                </Card>
              )}
            </div>

            <Card title="Quick wins" note="Non-brand searches where you rank 8–20 (bottom of page 1 or page 2) with real demand. Improving these pages moves the needle fastest">
              <QueryTable rows={r.quickWins} mode="win" />
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Biggest gains" note="Searches sending more clicks than the previous period"><QueryTable rows={r.risers} mode="change" /></Card>
              <Card title="Biggest drops" note="Searches sending fewer clicks: check the page or competitors"><QueryTable rows={r.fallers} mode="change" /></Card>
            </div>

            <Card title="Top searches" note="Top 50 by clicks; arrows compare with the previous period"><QueryTable rows={r.topQueries} mode="top" /></Card>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Top pages"><PageTable rows={r.topPages} /></Card>
              <Card title="Pages losing traffic" note="Pages with 25%+ fewer clicks than the previous period"><PageTable rows={r.losingPages} /></Card>
            </div>

            <p className="pb-2 text-center text-xs text-gray-400">Source: Google Search Console ({r.property}). Figures refresh every 6 hours.</p>
          </>
        )}
      </div>
    </div>
  );
}
