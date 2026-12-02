/**
 * GET /api/shopify-product-sales?month=YYYY-MM   (default: last full month)
 *   or ?start=YYYY-MM-DD&end=YYYY-MM-DD
 *
 * Product sales from the Shopify store (ShopifyQL sales report): product title, SKU, quantity, net sales.
 * Returns a CSV download. Guarded by the planner login cookie; never cached.
 */
import { NextRequest, NextResponse } from 'next/server';
import { shopifyGraphql } from '@/lib/shopify';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const ymd = /^\d{4}-\d{2}-\d{2}$/;

function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export async function GET(req: NextRequest) {
  const sitePassword = process.env.SITE_PASSWORD;
  if (sitePassword && req.cookies.get('pp_auth')?.value !== sitePassword) {
    return NextResponse.json({ error: 'Please sign in to the planner first.' }, { status: 401, headers: NO_STORE });
  }
  const sp = req.nextUrl.searchParams;
  let start = sp.get('start') ?? '', end = sp.get('end') ?? '';
  const month = sp.get('month');
  if (month && /^\d{4}-\d{2}$/.test(month)) ({ start, end } = monthRange(month));
  if (!ymd.test(start) || !ymd.test(end) || start > end) {
    return NextResponse.json({ error: 'Use ?month=YYYY-MM or ?start=YYYY-MM-DD&end=YYYY-MM-DD' }, { status: 400, headers: NO_STORE });
  }

  // metric / dimension names are tried in order; the first accepted combination wins
  const unitMetrics = ['net_items_sold', 'ordered_item_quantity'];
  const skuDims = ['product_variant_sku', 'variant_sku'];
  let lastErr = '';
  for (const um of unitMetrics) {
    for (const sd of skuDims) {
      const q = `FROM sales SHOW ${um}, net_sales GROUP BY product_title, ${sd} SINCE ${start} UNTIL ${end} ORDER BY net_sales DESC LIMIT 1000`;
      try {
        const data = await shopifyGraphql<{ shopifyqlQuery: { parseErrors?: unknown; tableData?: { columns?: { name: string }[]; rows?: unknown } | null } }>(
          `query($q: String!) { shopifyqlQuery(query: $q) { parseErrors tableData { columns { name } rows } } }`, { q });
        const res = data.shopifyqlQuery;
        if (Array.isArray(res?.parseErrors) && res.parseErrors.length) { lastErr = JSON.stringify(res.parseErrors).slice(0, 200); continue; }
        const cols = (res?.tableData?.columns ?? []).map(c => c.name);
        const rows = Array.isArray(res?.tableData?.rows) ? (res!.tableData!.rows as unknown[]) : [];
        const lines = ['Product title,SKU,Quantity,Net sales (AUD)'];
        for (const raw of rows) {
          const row: Record<string, unknown> = Array.isArray(raw) ? Object.fromEntries(cols.map((c, i) => [c, (raw as unknown[])[i]])) : (raw as Record<string, unknown>);
          const qty = Math.round(parseFloat(String(row[um] ?? '0')) || 0);
          const rev = Math.round((parseFloat(String(row.net_sales ?? '0')) || 0) * 100) / 100;
          if (!qty && !rev) continue;
          lines.push([row.product_title ?? '', row[sd] ?? '', qty, rev.toFixed(2)].map(csvCell).join(','));
        }
        return new NextResponse('﻿' + lines.join('\r\n') + '\r\n', {
          headers: { ...NO_STORE, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="shopify-product-sales-${start}-to-${end}.csv"` },
        });
      } catch (e) { lastErr = e instanceof Error ? e.message : 'failed'; }
    }
  }
  return NextResponse.json({ error: `Shopify product report failed: ${lastErr.slice(0, 250)}` }, { status: 502, headers: NO_STORE });
}
