import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 15;

function escapeXml(val: string): string {
  return (val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateAtWordBoundary(val: string, maxLen: number): string {
  const clean = (val || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,\s.-]+$/, '')}...`;
}

function scoreTone(score: number, invert = false): { label: string; color: string } {
  if (invert) {
    if (score <= 5) return { label: 'Good', color: '#16a34a' };
    if (score <= 10) return { label: 'Average', color: '#d97706' };
    return { label: 'Poor', color: '#dc2626' };
  }
  if (score >= 75) return { label: 'Good', color: '#16a34a' };
  if (score >= 50) return { label: 'Average', color: '#d97706' };
  return { label: 'Poor', color: '#dc2626' };
}

/**
 * GET /api/bgos/rank-card
 * Renders a crisp PNG Rank Report card (used by BGOS WhatsApp Growth Concierge).
 */
export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const biz = escapeXml(truncateAtWordBoundary(sp.get('biz') || 'Your Business', 36));
    const address = escapeXml(truncateAtWordBoundary(sp.get('address') || 'Google Business Profile', 54));
    const ratingNum = Number(sp.get('rating') || 0);
    const reviewsNum = Math.max(0, Math.round(Number(sp.get('reviews') || 0)));
    const rankNum = Math.max(1, Math.round(Number(sp.get('rank') || 21)));
    const completionNum = Math.min(100, Math.max(0, Math.round(Number(sp.get('completion') || 42))));
    const seoNum = Math.min(100, Math.max(0, Math.round(Number(sp.get('seo') ?? Math.max(3, completionNum - 25)))));
    const replyPctNum = Math.min(100, Math.max(0, Math.round(Number(sp.get('replyPct') ?? (reviewsNum >= 10 ? 75 : 0)))));
    const rawMissing = sp.get('missing');
    const missingCount = Math.max(0, Math.round(Number(rawMissing === null ? 4 : rawMissing)));

    const rankTone = scoreTone(rankNum, true);
    const compTone = scoreTone(completionNum);
    const seoTone = scoreTone(seoNum);
    const reviewTone = scoreTone(reviewsNum >= 15 ? 80 : reviewsNum >= 5 ? 55 : 20);
    const replyTone = scoreTone(replyPctNum);
    const hasRating = ratingNum > 0;
    const completionSub =
      missingCount === 0
        ? 'All core fields verified'
        : `${missingCount} key field${missingCount === 1 ? '' : 's'} to improve`;
    const seoSub =
      seoNum >= 75 ? 'Keywords well optimized' : 'High-intent keywords missing';

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="720" height="820" viewBox="0 0 720 820" xmlns="http://www.w3.org/2000/svg">
  <rect width="720" height="820" rx="28" fill="#f8fafc"/>
  <rect x="24" y="24" width="672" height="772" rx="24" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>

  <!-- Header -->
  <text x="52" y="76" font-family="DejaVu Sans,Arial,sans-serif" font-size="30" font-weight="800" fill="#0f172a">${biz}</text>
  ${
    hasRating
      ? `<text x="52" y="108" font-family="DejaVu Sans,Arial,sans-serif" font-size="18" font-weight="700" fill="#475569">${ratingNum.toFixed(1)}/5</text>
  <polygon points="108,92 111,99 119,99 113,104 115,111 108,107 101,111 103,104 97,99 105,99" fill="#f59e0b"/>
  <text x="128" y="108" font-family="DejaVu Sans,Arial,sans-serif" font-size="18" font-weight="600" fill="#64748b">${reviewsNum} Reviews</text>`
      : `<text x="52" y="108" font-family="DejaVu Sans,Arial,sans-serif" font-size="17" font-weight="600" fill="#64748b">Google Business Listing · ${reviewsNum} Reviews</text>`
  }
  <text x="52" y="136" font-family="DejaVu Sans,Arial,sans-serif" font-size="15" fill="#94a3b8">${address}</text>

  <!-- Google Search Rank Card -->
  <rect x="48" y="164" width="624" height="170" rx="18" fill="#f8fafc" stroke="#3b82f6" stroke-width="2"/>
  <circle cx="96" cy="216" r="24" fill="#eff6ff" stroke="#bfdbfe" stroke-width="1.5"/>
  <text x="96" y="225" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="26" font-weight="900" fill="#2563eb">G</text>
  <text x="136" y="210" font-family="system-ui,-apple-system,sans-serif" font-size="22" font-weight="800" fill="#0f172a">Google Search Rank</text>
  <text x="136" y="236" font-family="system-ui,-apple-system,sans-serif" font-size="15" fill="#64748b">Avg. position of your business on Google Search</text>

  <text x="636" y="224" text-anchor="end" font-family="system-ui,-apple-system,sans-serif" font-size="44" font-weight="900" fill="${rankTone.color}">#${rankNum}</text>
  <text x="636" y="252" text-anchor="end" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700" fill="${rankTone.color}">${rankTone.label}</text>

  <text x="72" y="294" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="700" fill="#16a34a">Good: Top 5</text>
  <text x="270" y="294" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="700" fill="#d97706">Average: 6 - 10</text>
  <text x="480" y="294" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="700" fill="#dc2626">Poor: Beyond 10</text>

  <!-- 2x2 Metric Grid -->
  <!-- Card 1: Profile Completion -->
  <rect x="48" y="358" width="300" height="164" rx="18" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5"/>
  <text x="72" y="396" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700" fill="#334155">Profile Completion</text>
  <text x="72" y="454" font-family="system-ui,-apple-system,sans-serif" font-size="44" font-weight="900" fill="#0f172a">${completionNum}%</text>
  <text x="190" y="450" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700" fill="${compTone.color}">${compTone.label}</text>
  <text x="72" y="494" font-family="DejaVu Sans,Arial,sans-serif" font-size="15" fill="#64748b">${escapeXml(completionSub)}</text>

  <!-- Card 2: SEO Score -->
  <rect x="372" y="358" width="300" height="164" rx="18" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5"/>
  <text x="396" y="396" font-family="DejaVu Sans,Arial,sans-serif" font-size="18" font-weight="700" fill="#334155">SEO Score</text>
  <text x="396" y="454" font-family="DejaVu Sans,Arial,sans-serif" font-size="44" font-weight="900" fill="#0f172a">${seoNum}%</text>
  <text x="514" y="450" font-family="DejaVu Sans,Arial,sans-serif" font-size="18" font-weight="700" fill="${seoTone.color}">${seoTone.label}</text>
  <text x="396" y="494" font-family="DejaVu Sans,Arial,sans-serif" font-size="15" fill="#64748b">${escapeXml(seoSub)}</text>

  <!-- Card 3: Review Score -->
  <rect x="48" y="544" width="300" height="164" rx="18" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5"/>
  <text x="72" y="582" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700" fill="#334155">Review Score</text>
  <text x="72" y="640" font-family="system-ui,-apple-system,sans-serif" font-size="40" font-weight="900" fill="#0f172a">${reviewsNum > 0 ? Math.max(1, Math.round(reviewsNum / 4)) : 0}<tspan font-size="20" font-weight="600" fill="#64748b">/mo</tspan></text>
  <text x="200" y="636" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700" fill="${reviewTone.color}">${reviewTone.label}</text>
  <text x="72" y="680" font-family="system-ui,-apple-system,sans-serif" font-size="15" fill="#64748b">Ideal - 2+ per week</text>

  <!-- Card 4: Review Reply Score -->
  <rect x="372" y="544" width="300" height="164" rx="18" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5"/>
  <text x="396" y="582" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700" fill="#334155">Review Reply Score</text>
  <text x="396" y="640" font-family="system-ui,-apple-system,sans-serif" font-size="40" font-weight="900" fill="#0f172a">${replyPctNum}%</text>
  <text x="514" y="636" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700" fill="${replyTone.color}">${replyTone.label}</text>
  <text x="396" y="680" font-family="system-ui,-apple-system,sans-serif" font-size="15" fill="#64748b">Ideal - above 80% AI replies</text>

  <!-- Footer -->
  <text x="360" y="746" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="600" fill="#64748b">Powered By</text>
  <rect x="290" y="758" width="140" height="30" rx="8" fill="#0f172a"/>
  <text x="360" y="778" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="16" font-weight="900" fill="#10b981">BGOS AI</text>
</svg>`;

    const sharpModule = await import('sharp');
    const sharp = sharpModule.default || sharpModule;
    const pngBuffer = await sharp(Buffer.from(svg, 'utf8')).png().toBuffer();

    return new Response(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=3600',
        'Content-Length': String(pngBuffer.length),
      },
    });
  } catch (err) {
    console.error('[api/bgos/rank-card] error:', err);
    return NextResponse.json({ error: 'Failed to render rank card' }, { status: 500 });
  }
}
