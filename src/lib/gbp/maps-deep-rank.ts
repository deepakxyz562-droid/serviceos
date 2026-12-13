export interface DeepMapsRankResult {
  rank: number | null;
  totalScanned: number;
  source: 'playwright_maps' | 'unavailable' | 'blocked' | 'error';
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

/**
 * Self-built zero-DataForSEO center-pin Google Maps feed lookup (up to 250 results).
 * Only called when official Google Places API returns 60+ (due to Google's 60-result cap).
 * Fails open cleanly to `{ rank: null, source: 'unavailable' | 'blocked' }` if Chromium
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

  const pw = loadPlaywrightDynamic();
  if (!pw?.chromium) {
    return { rank: null, totalScanned: 0, source: 'unavailable' };
  }

  const maxResults = Math.min(300, Math.max(80, params.maxResults ?? 250));
  const timeoutMs = Math.min(30000, Math.max(8000, params.timeoutMs ?? 20000));
  const deadline = Date.now() + timeoutMs;

  let browser: any = null;
  try {
    const fs = eval('require')('node:fs') as typeof import('node:fs');
    const configured = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    const executablePath = configured && fs.existsSync(configured) ? configured : undefined;
    browser = await pw.chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'en-US',
    });
    const page = await context.newPage();
    const targetUrl = `https://www.google.com/maps/search/${encodeURIComponent(cleanKeyword)}/@${params.centerLat},${params.centerLng},14z?hl=en`;

    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: Math.min(12000, timeoutMs) });

    const currentUrl = page.url();
    if (/sorry\/index|consent\.google\.com/i.test(currentUrl)) {
      return { rank: null, totalScanned: 0, source: 'blocked' };
    }

    const feedLocator = page.locator('[role="feed"]').first();
    try {
      await feedLocator.waitFor({ state: 'visible', timeout: 6000 });
    } catch {
      const bodyText = await page.textContent('body').catch(() => '') || '';
      if (/unusual traffic|not a robot|captcha/i.test(bodyText)) {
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

    const checkMatch = (item: { name: string; href: string }) => {
      const chijMatch = item.href.match(/(ChI[A-Za-z0-9_-]+)/);
      const candId = chijMatch?.[1] || null;
      if (params.isMatch && params.isMatch({ id: candId, name: item.name })) {
        return true;
      }
      const cleanPid = (params.placeId || '').replace(/^places\//, '').trim();
      if (cleanPid && candId && cleanPid === candId) return true;
      const normCand = item.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      const normClean = cleanName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      return Boolean(normClean && (normCand === normClean || normCand.includes(normClean)));
    };

    let items = await extractItems();
    let stagnantRounds = 0;

    while (items.length < maxResults && Date.now() < deadline && stagnantRounds < 4) {
      const prevLen = items.length;
      await page.evaluate(() => {
        const feed = document.querySelector('[role="feed"]');
        if (feed) feed.scrollTop = feed.scrollHeight;
      });
      await page.waitForTimeout(750);
      items = await extractItems();

      const hitIdx = items.findIndex(checkMatch);
      if (hitIdx >= 0) {
        return {
          rank: hitIdx + 1,
          totalScanned: items.length,
          source: 'playwright_maps',
        };
      }

      if (items.length <= prevLen) {
        stagnantRounds += 1;
      } else {
        stagnantRounds = 0;
      }
    }

    const finalIdx = items.findIndex(checkMatch);

    return {
      rank: finalIdx >= 0 ? finalIdx + 1 : null,
      totalScanned: items.length,
      source: 'playwright_maps',
    };
  } catch {
    return { rank: null, totalScanned: 0, source: 'error' };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
