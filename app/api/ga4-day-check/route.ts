/**
 * GET /api/ga4-day-check?date=YYYY-MM-DD
 *
 * Diagnostic: Pascal Press GA4 revenue for one day against BigCommerce orders for the same Sydney day.
 * Lists GA4 transaction ids and BigCommerce order ids so missing orders can be matched. No customer details are read.
 * Planner login only; never cached. Read-only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { runPpDiagnosticReport } from '@/lib/google-analytics';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const ymd = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const num = (v: unknown) => parseFloat(String(v ?? '0')) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

function rowsOf(rep: any) {
  const dh = (rep.dimensionHeaders ?? []).map((h: any) => h.name), mh = (rep.metricHeaders ?? []).map((h: any) => h.name);
  return (rep.rows ?? []).map((r: any) => {
    const o: Record<string, any> = {};
    (r.dimensionValues ?? []).forEach((v: any, i: number) => { o[dh[i]] = v.value; });
    (r.metricValues ?? []).forEach((v: any, i: number) => { o[mh[i]] = num(v.value); });
    return o;
  });
}

export async function GET(req: NextRequest) {
  const sitePassword = process.env.SITE_PASSWORD;
  if (sitePassword && req.cookies.get('pp_auth')?.value !== sitePassword) {
    return NextResponse.json({ error: 'Please sign in to the planner first.' }, { status: 401, headers: NO_STORE });
  }
  const date = req.nextUrl.searchParams.get('date') ?? '';
  if (!ymd.test(date)) return NextResponse.json({ error: 'date=YYYY-MM-DD required' }, { status: 400, headers: NO_STORE });
  const out: Record<string, any> = { date };

  // ---- GA4 ----
  try {
    const dr = [{ startDate: date, endDate: date }];
    const [bySource, daily, tx, hosts, events] = await Promise.all([
      runPpDiagnosticReport({ dateRanges: dr, dimensions: [{ name: 'sessionSourceMedium' }], metrics: [{ name: 'totalRevenue' }, { name: 'purchaseRevenue' }, { name: 'ecommercePurchases' }, { name: 'transactions' }, { name: 'sessions' }], orderBys: [{ metric: { metricName: 'totalRevenue' }, desc: true }], limit: 40 }),
      runPpDiagnosticReport({ dateRanges: [{ startDate: addDays(date, -9), endDate: addDays(date, 1) }], dimensions: [{ name: 'date' }], metrics: [{ name: 'totalRevenue' }, { name: 'ecommercePurchases' }, { name: 'transactions' }, { name: 'sessions' }], orderBys: [{ dimension: { dimensionName: 'date' } }] }),
      runPpDiagnosticReport({ dateRanges: dr, dimensions: [{ name: 'transactionId' }, { name: 'sessionSourceMedium' }], metrics: [{ name: 'purchaseRevenue' }], orderBys: [{ metric: { metricName: 'purchaseRevenue' }, desc: true }], limit: 250 }),
      runPpDiagnosticReport({ dateRanges: dr, dimensions: [{ name: 'hostName' }], metrics: [{ name: 'sessions' }, { name: 'totalRevenue' }], limit: 15 }),
      runPpDiagnosticReport({ dateRanges: [{ startDate: addDays(date, -4), endDate: addDays(date, 1) }], dimensions: [{ name: 'date' }, { name: 'eventName' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: ['purchase', 'begin_checkout', 'add_payment_info', 'add_shipping_info', 'view_cart'] } } }, metrics: [{ name: 'eventCount' }, { name: 'eventValue' }], orderBys: [{ dimension: { dimensionName: 'date' } }] }),
    ]);
    const txRows = rowsOf(tx);
    out.ga4 = {
      bySourceMedium: rowsOf(bySource),
      dailyLast10: rowsOf(daily),
      hosts: rowsOf(hosts),
      checkoutEventsByDay: rowsOf(events),
      transactions: { count: txRows.length, notSet: txRows.filter((t: any) => !t.transactionId || t.transactionId === '(not set)').length, totalPurchaseRevenue: r2(txRows.reduce((s: number, t: any) => s + t.purchaseRevenue, 0)), ids: txRows.map((t: any) => `${t.transactionId}|${t.sessionSourceMedium}|${r2(t.purchaseRevenue)}`) },
      totalRevenueDay: r2(rowsOf(bySource).reduce((s: number, r: any) => s + r.totalRevenue, 0)),
    };
  } catch (e) { out.ga4 = { error: e instanceof Error ? e.message.slice(0, 300) : 'failed' }; }

  // ---- BigCommerce ----
  try {
    const hash = process.env.BIGCOMMERCE_STORE_HASH ?? '', token = process.env.BIGCOMMERCE_ACCESS_TOKEN ?? '';
    const tz = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', timeZoneName: 'shortOffset' }).formatToParts(new Date(`${date}T12:00:00Z`)).find(p => p.type === 'timeZoneName')?.value ?? 'GMT+11';
    const m = tz.match(/GMT([+-]\d+)/); const off = `${(m?.[1] ?? '+11').replace(/^([+-])(\d)$/, '$10$2')}:00`;
    const orders: any[] = [];
    for (let page = 1; page <= 6; page++) {
      const url = `https://api.bigcommerce.com/stores/${hash}/v2/orders?min_date_created=${encodeURIComponent(`${date}T00:00:00${off}`)}&max_date_created=${encodeURIComponent(`${date}T23:59:59${off}`)}&limit=250&page=${page}&sort=date_created:asc`;
      const res = await fetch(url, { headers: { 'X-Auth-Token': token, Accept: 'application/json' }, cache: 'no-store' });
      if (res.status === 204) break;
      if (!res.ok) throw new Error(`BigCommerce ${res.status}`);
      const batch = await res.json() as any[];
      orders.push(...batch);
      if (batch.length < 250) break;
    }
    const slim = orders.map(o => ({ id: o.id, status_id: o.status_id, status: o.status, total: r2(num(o.total_inc_tax)), ex: r2(num(o.total_ex_tax)), pay: o.payment_method, src: o.order_source, ch: o.channel_id, created: o.date_created }));
    const byStatus: Record<string, { n: number; total: number }> = {}, byPay: Record<string, { n: number; total: number }> = {};
    for (const o of slim) {
      const s = `${o.status_id} ${o.status}`; byStatus[s] = byStatus[s] ?? { n: 0, total: 0 }; byStatus[s].n++; byStatus[s].total = r2(byStatus[s].total + o.total);
      byPay[o.pay] = byPay[o.pay] ?? { n: 0, total: 0 }; byPay[o.pay].n++; byPay[o.pay].total = r2(byPay[o.pay].total + o.total);
    }
    out.bigcommerce = { window: `${date} 00:00-23:59 ${off}`, orders: slim.length, totalIncTax: r2(slim.reduce((s, o) => s + o.total, 0)), byStatus, byPaymentMethod: byPay, list: slim.map(o => `${o.id}|${o.status_id}|${o.total}|${o.pay}|${o.src}|${o.created}`) };
  } catch (e) { out.bigcommerce = { error: e instanceof Error ? e.message.slice(0, 300) : 'failed' }; }

  return NextResponse.json(out, { headers: NO_STORE });
}
