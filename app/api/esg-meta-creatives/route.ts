/**
 * GET /api/esg-meta-creatives?days=30   (or ?start=YYYY-MM-DD&end=YYYY-MM-DD)
 *
 * Excel Study Guides Meta ads at AD level: spend, results (as Meta reports them), ROAS, video watch rates and the creative
 * (type, video id/length, headline, text). Used to find which campaigns / ads / videos work so they can be reused.
 * Planner login only; never cached. Read-only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { META_ESG_ACCOUNT_ID } from '@/lib/meta-ads';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const GRAPH = 'https://graph.facebook.com/v22.0';
const ymd = /^\d{4}-\d{2}-\d{2}$/;

type Act = { action_type: string; value: string }[] | undefined;
const act = (a: Act, type: string) => parseFloat(a?.find(x => x.action_type === type)?.value ?? '0') || 0;
const scrub = (s: unknown) => String(s ?? '').replace(/access_token=[^&\s"]+/g, 'access_token=…');

async function graph(url: string): Promise<any> {
  const res = await fetch(url, { cache: 'no-store' });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.error) throw new Error(scrub(json?.error?.message ?? `HTTP ${res.status}`).slice(0, 240));
  return json;
}

export async function GET(req: NextRequest) {
  const sitePassword = process.env.SITE_PASSWORD;
  if (sitePassword && req.cookies.get('pp_auth')?.value !== sitePassword) {
    return NextResponse.json({ error: 'Please sign in to the planner first.' }, { status: 401, headers: NO_STORE });
  }
  const token = process.env.META_ADS_ACCESS_TOKEN ?? '';
  if (!token || !META_ESG_ACCOUNT_ID) return NextResponse.json({ error: 'Meta is not configured' }, { status: 503, headers: NO_STORE });

  const sp = req.nextUrl.searchParams;
  let start = sp.get('start') ?? '', end = sp.get('end') ?? '';
  if (!ymd.test(start) || !ymd.test(end)) {
    const days = Math.max(1, Math.min(180, parseInt(sp.get('days') ?? '30', 10) || 30));
    const e = new Date(Date.now() - 86_400_000), s = new Date(e.getTime() - (days - 1) * 86_400_000);
    start = s.toISOString().slice(0, 10); end = e.toISOString().slice(0, 10);
  }

  try {
    const rows: any[] = [];
    let next: string | null = `${GRAPH}/${META_ESG_ACCOUNT_ID}/insights?${new URLSearchParams({
      level: 'ad', time_range: JSON.stringify({ since: start, until: end }), limit: '200', access_token: token,
      fields: 'ad_id,ad_name,campaign_name,adset_name,spend,impressions,reach,frequency,clicks,inline_link_clicks,ctr,cpm,actions,action_values,purchase_roas,video_play_actions,video_thruplay_watched_actions,video_p25_watched_actions,video_p75_watched_actions,video_avg_time_watched_actions',
    })}`;
    for (let i = 0; next && i < 10; i++) {
      const j: any = await graph(next);
      rows.push(...(j.data ?? []));
      const raw: string | undefined = j.paging?.next;
      if (raw) { const u = new URL(raw); if (!u.searchParams.get('access_token')) u.searchParams.set('access_token', token); next = u.toString(); } else next = null;
    }

    const ads = rows.map(r => {
      const spend = parseFloat(r.spend ?? '0') || 0, imp = parseInt(r.impressions ?? '0', 10) || 0;
      const purchases = act(r.actions, 'omni_purchase') || act(r.actions, 'purchase');
      const value = act(r.action_values, 'omni_purchase') || act(r.action_values, 'purchase');
      const plays = act(r.video_play_actions, 'video_view');
      return {
        adId: String(r.ad_id), ad: String(r.ad_name ?? ''), campaign: String(r.campaign_name ?? ''), adset: String(r.adset_name ?? ''),
        spend: Math.round(spend * 100) / 100, impressions: imp, reach: parseInt(r.reach ?? '0', 10) || 0, freq: Math.round((parseFloat(r.frequency ?? '0') || 0) * 100) / 100,
        linkClicks: parseInt(r.inline_link_clicks ?? '0', 10) || 0, ctr: Math.round((parseFloat(r.ctr ?? '0') || 0) * 100) / 100,
        cpm: Math.round((parseFloat(r.cpm ?? '0') || 0) * 100) / 100,
        purchases, purchaseValue: Math.round(value * 100) / 100,
        roas: spend > 0 ? Math.round((value / spend) * 100) / 100 : 0, cpa: purchases > 0 ? Math.round((spend / purchases) * 100) / 100 : null,
        addToCart: act(r.actions, 'add_to_cart'), landingPageViews: act(r.actions, 'landing_page_view'),
        video: plays > 0 ? {
          plays, thruplayPct: Math.round((act(r.video_thruplay_watched_actions, 'video_view') / Math.max(1, imp)) * 10000) / 100,
          p25Pct: Math.round((act(r.video_p25_watched_actions, 'video_view') / Math.max(1, imp)) * 10000) / 100,
          p75Pct: Math.round((act(r.video_p75_watched_actions, 'video_view') / Math.max(1, imp)) * 10000) / 100,
          avgSecs: Math.round((parseFloat(r.video_avg_time_watched_actions?.[0]?.value ?? '0') || 0) * 10) / 10,
        } : null,
      };
    }).sort((a, b) => b.spend - a.spend);

    // creative details for the ads that spent money
    const creative: Record<string, any> = {};
    const ids = ads.filter(a => a.spend > 0).slice(0, 60).map(a => a.adId);
    for (let i = 0; i < ids.length; i += 25) {
      try {
        const j = await graph(`${GRAPH}/?${new URLSearchParams({
          ids: ids.slice(i, i + 25).join(','), access_token: token,
          fields: 'effective_status,creative{object_type,video_id,title,body,call_to_action_type,thumbnail_url,image_url,object_story_spec,asset_feed_spec}',
        })}`);
        for (const [id, v] of Object.entries<any>(j)) {
          const c = v?.creative ?? {};
          const oss = c.object_story_spec ?? {}, vd = oss.video_data ?? {}, ld = oss.link_data ?? {}, afs = c.asset_feed_spec ?? {};
          creative[id] = {
            status: v?.effective_status, type: c.object_type ?? null,
            videoId: c.video_id ?? vd.video_id ?? afs.videos?.[0]?.video_id ?? null,
            headline: c.title ?? vd.title ?? ld.name ?? afs.titles?.[0]?.text ?? null,
            text: String(c.body ?? vd.message ?? ld.message ?? afs.bodies?.[0]?.text ?? '').slice(0, 220) || null,
            cta: c.call_to_action_type ?? vd.call_to_action?.type ?? ld.call_to_action?.type ?? null,
            link: vd.call_to_action?.value?.link ?? ld.link ?? afs.link_urls?.[0]?.website_url ?? null,
            thumbnail: c.thumbnail_url ?? c.image_url ?? null,
          };
        }
      } catch (e) { creative._error = e instanceof Error ? e.message : 'failed'; }
    }
    // video titles / lengths
    const vids = Array.from(new Set(Object.values(creative).map((c: any) => c?.videoId).filter(Boolean))) as string[];
    const videos: Record<string, { title?: string; length?: number }> = {};
    for (let i = 0; i < vids.length; i += 25) {
      try {
        const j = await graph(`${GRAPH}/?${new URLSearchParams({ ids: vids.slice(i, i + 25).join(','), fields: 'title,length', access_token: token })}`);
        for (const [id, v] of Object.entries<any>(j)) videos[id] = { title: v?.title, length: v?.length };
      } catch { /* video titles are optional */ }
    }

    // campaign roll-up
    const byCamp = new Map<string, { campaign: string; spend: number; purchases: number; purchaseValue: number; impressions: number; linkClicks: number }>();
    for (const a of ads) {
      const c = byCamp.get(a.campaign) ?? { campaign: a.campaign, spend: 0, purchases: 0, purchaseValue: 0, impressions: 0, linkClicks: 0 };
      c.spend += a.spend; c.purchases += a.purchases; c.purchaseValue += a.purchaseValue; c.impressions += a.impressions; c.linkClicks += a.linkClicks;
      byCamp.set(a.campaign, c);
    }
    const campaigns = Array.from(byCamp.values()).map(c => ({
      ...c, spend: Math.round(c.spend * 100) / 100, purchaseValue: Math.round(c.purchaseValue * 100) / 100,
      roas: c.spend > 0 ? Math.round((c.purchaseValue / c.spend) * 100) / 100 : 0, cpa: c.purchases > 0 ? Math.round((c.spend / c.purchases) * 100) / 100 : null,
    })).sort((a, b) => b.spend - a.spend);

    return NextResponse.json({ range: { start, end }, note: 'Purchases and value are as Meta reports them (its own attribution window), not Shopify.', campaigns, ads, creative, videos }, { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 502, headers: NO_STORE });
  }
}
