'use client';

/**
 * AEO section of the SEO tab: what we can see of how people find the sites through AI.
 *  - Traffic from AI assistants (ChatGPT, Perplexity, Gemini, Copilot, Claude…) from Google Analytics: visits, which
 *    assistants, and the pages they send people to (a signal of what topics AI recommends us for).
 *  - Question-style and conversational Google searches (Search Console): the questions people also ask AI, and that
 *    trigger Google's AI Overviews, plus the topics they're about and the questions where we don't rank in the top 5.
 * AI companies don't share what people type into their assistants, so these are the closest real signals.
 */
import { useEffect, useState } from 'react';

interface Ai { error?: string; totalSessions: number; aiSessions: number; aiUsers: number; aiNewUsers: number; aiEngagementRate: number | null; byAssistant: { assistant: string; sessions: number; users: number }[]; byDate: { date: string; sessions: number }[]; landingPages: { page: string; sessions: number; assistants: string[] }[] }
interface QRow { query: string; clicks: number; impressions: number; ctr: number; position: number; kind: 'question' | 'conversational' }
interface Questions { error?: string; questionCount: number; clicks: number; impressions: number; prevClicks: number; prevImpressions: number; top: QRow[]; gaps: QRow[]; topics: { topic: string; impressions: number; clicks: number; questions: number }[] }
interface Aeo { error?: string; period: { start: string; end: string }; previous: { start: string; end: string }; ai: Ai; aiPrev: Ai; questions: Questions }

const n = (v: number) => Math.round(v).toLocaleString('en-AU');
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const day = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const ASSISTANT_COLOR: Record<string, string> = { ChatGPT: '#10a37f', Perplexity: '#20808d', Gemini: '#4285f4', 'Microsoft Copilot': '#7b61ff', Claude: '#d97757' };

function Delta({ cur, prev }: { cur: number; prev: number | null | undefined }) {
  if (prev == null || prev === 0) return cur > 0 ? <span className="text-xs font-semibold text-emerald-600">new</span> : null;
  const d = (cur - prev) / prev;
  return <span className={`text-xs font-semibold ${d >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{d >= 0 ? '↑' : '↓'} {Math.abs(Math.round(d * 100))}%</span>;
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
function Bars({ data, color }: { data: { date: string; sessions: number }[]; color: string }) {
  if (!data.length) return <p className="text-sm text-gray-400">No AI-assistant visits in this period.</p>;
  const max = Math.max(1, ...data.map(d => d.sessions));
  return (
    <div>
      <div className="flex h-32 items-end gap-[2px]">
        {data.map(d => <div key={d.date} title={`${day(d.date)}: ${d.sessions} visits`} className="flex-1 rounded-t" style={{ height: `${Math.max(2, (d.sessions / max) * 100)}%`, background: color }} />)}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-gray-400"><span>{day(data[0]!.date)}</span><span>max {n(max)}/day</span><span>{day(data[data.length - 1]!.date)}</span></div>
    </div>
  );
}
function QTable({ rows }: { rows: QRow[] }) {
  if (!rows.length) return <p className="text-sm text-gray-400">None in this period.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead><tr className="text-left text-[11px] text-gray-400"><th className="py-1 font-medium">Search</th><th className="py-1 text-right font-medium">Impressions</th><th className="py-1 text-right font-medium">Clicks</th><th className="py-1 text-right font-medium">CTR</th><th className="py-1 text-right font-medium">Position</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.query} className="border-t border-gray-50">
            <td className="py-1.5 pr-3 text-gray-800">{r.query}{r.kind === 'conversational' && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">long</span>}</td>
            <td className="py-1.5 text-right text-gray-600">{n(r.impressions)}</td><td className="py-1.5 text-right font-medium text-gray-900">{n(r.clicks)}</td>
            <td className="py-1.5 text-right text-gray-500">{pct(r.ctr)}</td><td className={`py-1.5 text-right ${r.position <= 3 ? 'text-emerald-700' : r.position > 10 ? 'text-red-600' : 'text-gray-700'}`}>{r.position}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function AeoSection({ site, days, color }: { site: 'pp' | 'etz'; days: number; color: string }) {
  const [d, setD] = useState<Aeo | null>(null);
  useEffect(() => {
    let cancelled = false; setD(null);
    fetch(`/api/seo?aeo=1&site=${site}&days=${days}`).then(r => r.json()).then(j => { if (!cancelled) setD(j); })
      .catch(e => { if (!cancelled) setD({ error: e instanceof Error ? e.message : 'Failed to load' } as Aeo); });
    return () => { cancelled = true; };
  }, [site, days]);

  if (!d) return <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />;
  if (d.error) return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Couldn&rsquo;t load AEO data: {d.error}</div>;
  const ai = d.ai, prev = d.aiPrev, q = d.questions;
  const aiOk = ai && !ai.error, qOk = q && !q.error;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-3 text-xs leading-relaxed text-blue-900">
        AI companies don&rsquo;t share what people type into ChatGPT, Gemini or Perplexity, so no tool can show real AI prompts. This page shows the closest real signals:
        <b> visits that AI assistants send you</b> (and the pages they send people to), and the <b>question-style Google searches</b> people also ask AI, which are what trigger Google&rsquo;s AI Overviews.
      </div>

      {aiOk ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {([
              ['Visits from AI assistants', n(ai.aiSessions), <Delta key="a" cur={ai.aiSessions} prev={prev && !prev.error ? prev.aiSessions : null} />, `Previous: ${prev && !prev.error ? n(prev.aiSessions) : '–'}`],
              ['Share of all visits', ai.totalSessions ? pct(ai.aiSessions / ai.totalSessions) : '–', null, `${n(ai.totalSessions)} visits in total`],
              ['People', n(ai.aiUsers), null, `${n(ai.aiNewUsers)} new to the site`],
              ['Engaged visits', ai.aiEngagementRate != null ? pct(ai.aiEngagementRate) : '–', null, 'stayed 10s+, viewed 2+ pages or converted'],
            ] as const).map(([label, value, delta, sub]) => (
              <div key={label} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{label}</p>
                <p className="mt-1 flex items-baseline gap-2"><span className="text-2xl font-bold tabular-nums text-gray-900">{value}</span>{delta}</p>
                <p className="text-xs text-gray-400">{sub}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2"><Card title="Visits from AI assistants by day"><Bars data={ai.byDate} color={color} /></Card></div>
            <Card title="Which assistants" note="Visits each AI assistant sent to the site">
              {ai.byAssistant.length === 0 ? <p className="text-sm text-gray-400">None yet.</p> : (
                <ul className="space-y-2">{ai.byAssistant.map(a => {
                  const share = a.sessions / Math.max(1, ai.aiSessions);
                  return (
                    <li key={a.assistant}>
                      <div className="flex justify-between text-sm"><span className="text-gray-800">{a.assistant}</span><span className="tabular-nums font-medium text-gray-900">{n(a.sessions)}</span></div>
                      <div className="mt-1 h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full" style={{ width: `${share * 100}%`, background: ASSISTANT_COLOR[a.assistant] ?? '#64748b' }} /></div>
                    </li>
                  );
                })}</ul>
              )}
            </Card>
          </div>

          <Card title="Pages AI assistants send people to" note="What AI recommends you for. Strengthen and keep these pages up to date; similar pages are your next opportunities">
            {ai.landingPages.length === 0 ? <p className="text-sm text-gray-400">None yet.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm tabular-nums">
                <thead><tr className="text-left text-[11px] text-gray-400"><th className="py-1 font-medium">Page</th><th className="py-1 font-medium">From</th><th className="py-1 text-right font-medium">Visits</th></tr></thead>
                <tbody>{ai.landingPages.map(p => (
                  <tr key={p.page} className="border-t border-gray-50">
                    <td className="max-w-[460px] truncate py-1.5 pr-3 text-gray-800">{p.page}</td>
                    <td className="py-1.5 pr-3 text-xs text-gray-500">{p.assistants.join(', ')}</td>
                    <td className="py-1.5 text-right font-medium text-gray-900">{n(p.sessions)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </Card>
        </>
      ) : <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Couldn&rsquo;t read AI-assistant traffic from Google Analytics: {ai?.error ?? 'no data'}</div>}

      {qOk ? (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Question-style searches" note="Searches phrased as questions (how / what / best / which…) or 6+ word conversational searches">
              <p className="flex items-baseline gap-2"><span className="text-2xl font-bold tabular-nums text-gray-900">{n(q.impressions)}</span><span className="text-sm text-gray-500">impressions</span><Delta cur={q.impressions} prev={q.prevImpressions} /></p>
              <p className="mt-1 text-sm text-gray-600"><b className="tabular-nums">{n(q.clicks)}</b> clicks <Delta cur={q.clicks} prev={q.prevClicks} /> · {n(q.questionCount)} different questions</p>
            </Card>
            <div className="lg:col-span-2">
              <Card title="What people ask about" note="Topics in those question-style searches, by impressions">
                {q.topics.length === 0 ? <p className="text-sm text-gray-400">None yet.</p> : (
                  <ul className="space-y-1.5">{q.topics.map(t => {
                    const max = Math.max(1, ...q.topics.map(x => x.impressions));
                    return (
                      <li key={t.topic} className="grid grid-cols-[150px_1fr_auto] items-center gap-3 text-sm">
                        <span className="text-gray-800">{t.topic}</span>
                        <div className="h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full" style={{ width: `${(t.impressions / max) * 100}%`, background: color }} /></div>
                        <span className="tabular-nums text-xs text-gray-500">{n(t.impressions)} impr · {n(t.clicks)} clicks · {t.questions} q</span>
                      </li>
                    );
                  })}</ul>
                )}
              </Card>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Top questions people search" note="By impressions. These are the questions to answer clearly on your pages, which also helps AI assistants cite you"><QTable rows={q.top} /></Card>
            <Card title="Question gaps" note="Asked often, but you're not in the top 5: write or improve a page that answers each directly"><QTable rows={q.gaps} /></Card>
          </div>
        </>
      ) : <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Couldn&rsquo;t read question searches from Search Console: {q?.error ?? 'no data'}</div>}

      <p className="pb-2 text-center text-xs text-gray-400">{day(d.period.start)} – {day(d.period.end)} vs {day(d.previous.start)} – {day(d.previous.end)}. Sources: Google Analytics (AI-assistant referrals) and Google Search Console. Refreshes every 6 hours.</p>
    </div>
  );
}
