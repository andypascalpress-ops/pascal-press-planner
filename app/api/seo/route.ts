/**
 * GET /api/seo?site=pp|etz&days=7|28|90   Search Console report for the SEO tab.
 * GET /api/seo?status=1                    Setup check: the service account email to add in Search Console, and which
 *                                          properties it can already see.
 * Planner login required. Responses are private (never stored in a shared cache); reports are cached server-side for 6 h.
 */
import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { fetchSeoReport, listSites, serviceAccountEmail, siteProperty, type SeoSite } from '@/lib/search-console';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

const cachedReport = unstable_cache(async (site: SeoSite, days: number) => fetchSeoReport(site, days), ['seo-report-v1'], { revalidate: 21_600 });

export async function GET(req: NextRequest) {
  const sitePassword = process.env.SITE_PASSWORD;
  if (!sitePassword || req.cookies.get('pp_auth')?.value !== sitePassword) {
    return NextResponse.json({ error: 'Please sign in to the planner first.' }, { status: 401, headers: NO_STORE });
  }
  const sp = req.nextUrl.searchParams;

  if (sp.get('status')) {
    const email = serviceAccountEmail();
    let sites: { siteUrl: string; permissionLevel: string }[] | null = null, error: string | null = null;
    if (email) { try { sites = await listSites(); } catch (e) { error = e instanceof Error ? e.message : String(e); } }
    return NextResponse.json({
      serviceAccountEmail: email, sites, error,
      expected: { pp: siteProperty('pp'), etz: siteProperty('etz') },
    }, { headers: NO_STORE });
  }

  const site = sp.get('site') === 'etz' ? 'etz' : 'pp';
  const days = [7, 28, 90].includes(Number(sp.get('days'))) ? Number(sp.get('days')) : 28;
  try {
    return NextResponse.json(await cachedReport(site, days), { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : 'failed' }, { status: 502, headers: NO_STORE });
  }
}
