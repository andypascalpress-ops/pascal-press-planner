/** @type {import('next').NextConfig} */

// Read-only data routes the dashboard calls on every page load. Without a cache header each call runs the server code;
// with one, Vercel serves a saved copy for a while and the function only runs when that copy has expired.
// Not included: routes that can be edited through the dashboard (campaigns, spend, spend-board) and the chat routes.
// stale-while-revalidate: after the fresh period, keep serving the last saved copy instantly (for up to a day) while
// Vercel rebuilds it in the background, so nobody waits for the slow upstream APIs on a cold cache.
const TEN_MINUTES = 'public, s-maxage=600, stale-while-revalidate=86400';
const FIVE_MINUTES = 'public, s-maxage=300, stale-while-revalidate=86400';
const ONE_HOUR = 'public, s-maxage=3600, stale-while-revalidate=86400';
const cachedRoutes = [
  ['ga4-revenue', TEN_MINUTES], ['ga4-channel-revenue', TEN_MINUTES], ['ga-email-revenue', TEN_MINUTES],
  ['google-ads-campaigns', TEN_MINUTES], ['google-ads-history', TEN_MINUTES], ['google-ads-spend', TEN_MINUTES],
  ['revenue', TEN_MINUTES], ['website-conversion', TEN_MINUTES],
  ['hubspot-contacts-breakdown', TEN_MINUTES], ['hubspot-contacts-growth', TEN_MINUTES], ['hubspot-email', TEN_MINUTES],
  ['pp-contacts-segments', TEN_MINUTES], ['pp-marketing-contacts', TEN_MINUTES], ['pp-coupons', TEN_MINUTES],
  ['bc-performance', TEN_MINUTES], ['bc-product-yoy', TEN_MINUTES], ['bc-abandoned-carts', TEN_MINUTES],
  ['etz-app-traffic', TEN_MINUTES], ['etz-funnel-traffic', TEN_MINUTES], ['etz-monthly-update', TEN_MINUTES],
  ['daily-pulse', FIVE_MINUTES],
  // slow history and trend routes (4-6 s each) that had no cache at all
  ['revenue-history', ONE_HOUR], ['ga4-revenue-history', ONE_HOUR], ['etz-trend', ONE_HOUR],
  ['etz-sources', TEN_MINUTES], ['etz-trial-funnel', TEN_MINUTES], ['hubspot-subscribers', TEN_MINUTES],
];

const nextConfig = {
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  experimental: {
    // headless Chrome for the ETZ executive report PDF: keep it out of the bundle and ship its binary with that route
    serverComponentsExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
    outputFileTracingIncludes: { '/api/etz-exec-report': ['./node_modules/@sparticuz/chromium/bin/**'] },
  },
  async headers() {
    return cachedRoutes.map(([route, value]) => ({
      source: `/api/${route}`,
      headers: [{ key: 'Cache-Control', value }],
    }));
  },
};

module.exports = nextConfig;
