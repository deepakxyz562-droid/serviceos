export interface DeepMapsRankResult {
  rank: number | null;
  totalScanned: number;
  source: 'playwright_maps' | 'unavailable' | 'blocked' | 'timeout' | 'error';
}

function loadPlaywrightDynamic(): { chromium: any } | null {
  try {
    // Dynamic runtime require prevents Next.js/Webpack from bundling dev/server Chromium binaries.
    const runtimeRequire = eval('require') as NodeRequire;
    for (const modName of [
      'playwright',
      'playwright-core',
      '/opt/playwright/node_modules/playwright-core',
      '@playwright/test',
    ]) {
      try {
        const pw = runtimeRequire(modName);
        if (pw?.chromium) return pw;
      } catch {
        // try next package
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isDeepMapsScraperAvailable(): boolean {
  if (process.env.DISABLE_DEEP_MAPS_SCRAPER === '1' || process.env.VERCEL === '1') {
    return false;
  }
  const pw = loadPlaywrightDynamic();
  if (!pw?.chromium) return false;
  try {
    const fs = eval('require')('node:fs') as typeof import('node:fs');
    const configured = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    if (configured) return fs.existsSync(configured);
    const execPath = typeof pw.chromium.executablePath === 'function' ? pw.chromium.executablePath() : '';
    if (execPath && fs.existsSync(execPath)) return true;
    return ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].some((p) =>
      fs.existsSync(p),
    );
  } catch {
    return false;
  }
}

async function launchMapsDeepContext(params: { centerLat: number; centerLng: number }) {
  const pw = loadPlaywrightDynamic();
  if (!pw?.chromium) return null;

  const fs = eval('require')('node:fs') as typeof import('node:fs');
  const configured = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const executablePath = configured && fs.existsSync(configured) ? configured : undefined;
  const browser = await pw.chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
    geolocation: { latitude: params.centerLat, longitude: params.centerLng },
    permissions: ['geolocation'],
  });
  // Skip heavy map tiles, images, media, and fonts so deep feed scrolling runs 2x faster on VPS.
  await context.route('**/*', (route: any) => {
    const rt = route.request().resourceType();
    if (rt === 'image' || rt === 'media' || rt === 'font') {
      return route.abort();
    }
    return route.continue();
  });
  return { browser, context };
}

async function scanSingleKeywordOnPage(
  page: any,
  params: {
    keyword: string;
    businessName: string;
    placeId?: string | null;
    centerLat: number;
    centerLng: number;
    maxResults: number;
    timeoutMs: number;
    isMatch?: (candidate: { id?: string | null; name?: string | null }) => boolean;
  },
): Promise<DeepMapsRankResult> {
  const cleanKeyword = params.keyword.trim();
  const cleanName = params.businessName.trim();
  const deadline = Date.now() + params.timeoutMs;
  const targetUrl = `https://www.google.com/maps/search/${encodeURIComponent(cleanKeyword)}/@${params.centerLat},${params.centerLng},14z?hl=en`;

  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: Math.min(15000, params.timeoutMs) });

  const currentUrl = page.url();
  if (/sorry\/index|consent\.google\.com/i.test(currentUrl)) {
    return { rank: null, totalScanned: 0, source: 'blocked' };
  }

  const feedLocator = page.locator('[role="feed"]').first();
  try {
    await feedLocator.waitFor({ state: 'visible', timeout: 8000 });
  } catch {
    const bodyText = (await page.textContent('body').catch(() => '')) || '';
    if (/unusual traffic|not a robot|captcha|before you continue/i.test(bodyText)) {
      return { rank: null, totalScanned: 0, source: 'blocked' };
    }
    return { rank: null, totalScanned: 0, source: 'unavailable' };
  }

  const extractItems = async (): Promise<Array<{ name: string; href: string }>> =>
    page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('[role="feed"] a[href*="/maps/place/"]'));
      const seen = new Set<string>();
      const out: Array<{ name: string; href: string }> = [];
      for (const a of anchors) {
        const href = a.getAttribute('href') || '';
        const label = (a.getAttribute('aria-label') || a.textContent || '').trim();
        if (!label || !href || seen.has(href)) continue;
        seen.add(href);
        out.push({ name: label, href });
      }
      return out;
    });

  const normClean = cleanName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanPid = (params.placeId || '').replace(/^places\//, '').trim();

  const checkMatch = (item: { name: string; href: string }) => {
    const chijMatch = item.href.match(/(ChI[A-Za-z0-9_-]+)/);
    const candId = chijMatch?.[1] || null;
    if (params.isMatch && params.isMatch({ id: candId, name: item.name })) {
      return true;
    }
    if (cleanPid && candId && cleanPid === candId) return true;
    const normCand = item.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return Boolean(normClean && (normCand === normClean || normCand.includes(normClean)));
  };

  let items = await extractItems();
  const initialHit = items.findIndex(checkMatch);
  if (initialHit >= 0) {
    return {
      rank: initialHit + 1,
      totalScanned: items.length,
      source: 'playwright_maps',
    };
  }

  let stagnantRounds = 0;
  let reachedListEnd = false;

  while (items.length < params.maxResults && Date.now() < deadline && stagnantRounds < 4) {
    const atEnd = await page
      .evaluate(() => /reached the end of the list/i.test(document.querySelector('[role="feed"]')?.textContent || ''))
      .catch(() => false);
    if (atEnd) {
      reachedListEnd = true;
      break;
    }

    const prevCount = items.length;
    await page
      .evaluate(() => {
        const feed = document.querySelector('[role="feed"]');
        if (feed) feed.scrollTop = feed.scrollHeight;
      })
      .catch(() => {});

    // Adaptive poll: advance immediately once Google appends the next batch instead of fixed 1.5s sleeps.
    let grew = false;
    for (let tick = 0; tick < 10 && Date.now() < deadline; tick++) {
      await page.waitForTimeout(250);
      const nowCount = await page
        .evaluate(() => document.querySelectorAll('[role="feed"] a[href*="/maps/place/"]').length)
        .catch(() => prevCount);
      if (nowCount > prevCount) {
        grew = true;
        break;
      }
    }

    items = await extractItems();
    const hitIdx = items.findIndex(checkMatch);
    if (hitIdx >= 0) {
      return {
        rank: hitIdx + 1,
        totalScanned: items.length,
        source: 'playwright_maps',
      };
    }

    stagnantRounds = grew ? 0 : stagnantRounds + 1;
  }

  const finalIdx = items.findIndex(checkMatch);
  if (finalIdx >= 0) {
    return {
      rank: finalIdx + 1,
      totalScanned: items.length,
      source: 'playwright_maps',
    };
  }

  const timedOut = Date.now() >= deadline && !reachedListEnd && items.length < params.maxResults;
  return {
    rank: null,
    totalScanned: items.length,
    source: timedOut ? 'timeout' : 'playwright_maps',
  };
}

/**
 * Self-built zero-DataForSEO center-pin Google Maps feed lookup (up to 250 results).
 * Only called when official Google Places API returns 60+ (due to Google's 60-result cap).
 * Fails open cleanly to `{ rank: null, source: 'unavailable' | 'blocked' | 'timeout' }` if Chromium
 * is absent (serverless) or if Google presents a consent/anti-bot gate (never bypassed).
 */
export async function findDeepGoogleMapsCenterRank(params: {
  keyword: string;
  businessName: string;
  placeId?: string | null;
  centerLat: number;
  centerLng: number;
  maxResults?: number;
  timeoutMs?: number;
  isMatch?: (candidate: { id?: string | null; name?: string | null }) => boolean;
}): Promise<DeepMapsRankResult> {
  if (process.env.DISABLE_DEEP_MAPS_SCRAPER === '1' || process.env.VERCEL === '1') {
    return { rank: null, totalScanned: 0, source: 'unavailable' };
  }

  const cleanKeyword = params.keyword.trim();
  const cleanName = params.businessName.trim();
  if (!cleanKeyword || !cleanName || !Number.isFinite(params.centerLat) || !Number.isFinite(params.centerLng)) {
    return { rank: null, totalScanned: 0, source: 'unavailable' };
  }

  const maxResults = Math.min(300, Math.max(80, params.maxResults ?? 250));
  const timeoutMs = Math.min(45000, Math.max(8000, params.timeoutMs ?? 38000));

  let session: Awaited<ReturnType<typeof launchMapsDeepContext>> = null;
  try {
    session = await launchMapsDeepContext({ centerLat: params.centerLat, centerLng: params.centerLng });
    if (!session) return { rank: null, totalScanned: 0, source: 'unavailable' };
    const page = await session.context.newPage();
    return await scanSingleKeywordOnPage(page, {
      keyword: cleanKeyword,
      businessName: cleanName,
      placeId: params.placeId,
      centerLat: params.centerLat,
      centerLng: params.centerLng,
      maxResults,
      timeoutMs,
      isMatch: params.isMatch,
    });
  } catch {
    return { rank: null, totalScanned: 0, source: 'error' };
  } finally {
    if (session?.browser) {
      await session.browser.close().catch(() => {});
    }
  }
}

/**
 * Shared-browser batch deep lookup for multiple 60+ keywords in one Chromium session.
 */
export async function findDeepGoogleMapsCenterRanksBatch(params: {
  keywords: string[];
  businessName: string;
  placeId?: string | null;
  centerLat: number;
  centerLng: number;
  maxResults?: number;
  perKeywordTimeoutMs?: number;
  isMatch?: (candidate: { id?: string | null; name?: string | null }) => boolean;
}): Promise<Record<string, DeepMapsRankResult>> {
  const results: Record<string, DeepMapsRankResult> = {};
  if (
    process.env.DISABLE_DEEP_MAPS_SCRAPER === '1' ||
    process.env.VERCEL === '1' ||
    !params.businessName?.trim() ||
    !Number.isFinite(params.centerLat) ||
    !Number.isFinite(params.centerLng)
  ) {
    return results;
  }

  const unique = Array.from(new Set(params.keywords.map((k) => k.trim()).filter(Boolean))).slice(0, 6);
  if (unique.length === 0) return results;

  const maxResults = Math.min(250, Math.max(80, params.maxResults ?? 200));
  const timeoutMs = Math.min(35000, Math.max(8000, params.perKeywordTimeoutMs ?? 24000));

  let session: Awaited<ReturnType<typeof launchMapsDeepContext>> = null;
  try {
    session = await launchMapsDeepContext({ centerLat: params.centerLat, centerLng: params.centerLng });
    if (!session) return results;
    const page = await session.context.newPage();
    for (const kw of unique) {
      const key = kw.toLowerCase();
      try {
        const r = await scanSingleKeywordOnPage(page, {
          keyword: kw,
          businessName: params.businessName,
          placeId: params.placeId,
          centerLat: params.centerLat,
          centerLng: params.centerLng,
          maxResults,
          timeoutMs,
          isMatch: params.isMatch,
        });
        results[key] = r;
        if (r.source === 'blocked') break;
      } catch {
        results[key] = { rank: null, totalScanned: 0, source: 'error' };
      }
    }
  } catch {
    // return partial results
  } finally {
    if (session?.browser) {
      await session.browser.close().catch(() => {});
    }
  }
  return results;
}
