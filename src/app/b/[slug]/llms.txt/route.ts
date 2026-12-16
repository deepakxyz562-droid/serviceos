import { NextRequest, NextResponse } from 'next/server';
import { getBgosPublicBusinessProfile } from '@/lib/bgos-public-business';
import { formatCurrency } from '@/lib/currency';

export const dynamic = 'force-dynamic';

/**
 * Serves machine-readable llms.txt markdown for AI crawlers & search assistants
 * (OpenAI Search / ChatGPT, Perplexity, Gemini, Google AI Mode).
 */
export function buildBusinessLlmsTxt(profile: Awaited<ReturnType<typeof getBgosPublicBusinessProfile>>): string {
  if (!profile) return '';

  const lines: string[] = [
    `# ${profile.businessName}`,
    '',
    `> ${profile.seoDescription || `${profile.category} in ${profile.city || 'your area'}`}`,
    '',
    `- Category: ${profile.category}${profile.additionalCategories?.length ? ` (${profile.additionalCategories.join(', ')})` : ''}`,
    `- Official Page: ${profile.canonicalUrl}`,
    profile.bookingEnabled
      ? `- Book Online: ${profile.canonicalUrl}?book=1&utm_source=chatgpt`
      : null,
    profile.phone ? `- Phone: ${profile.phone}` : null,
    profile.whatsappPhone ? `- WhatsApp: ${profile.whatsappPhone}` : null,
    profile.email ? `- Email: ${profile.email}` : null,
    profile.address ? `- Address: ${profile.address}` : null,
    profile.rating > 0 && profile.reviewCount > 0
      ? `- Rating: ${profile.rating.toFixed(1)}/5 (${profile.reviewCount} reviews)`
      : null,
  ].filter((x): x is string => Boolean(x));

  if (profile.hours?.length) {
    lines.push('', '## Business Hours');
    for (const h of profile.hours) {
      lines.push(`- ${h.day}: ${h.open ? `${h.openTime} - ${h.closeTime}` : 'Closed'}`);
    }
  }

  if (profile.pageVisibility.showServices !== false && profile.services.length > 0) {
    lines.push('', '## Services & Pricing');
    for (const svc of profile.services.slice(0, 30)) {
      const price =
        svc.price !== null && svc.price > 0
          ? formatCurrency(svc.price, profile.currency, { compact: true })
          : 'Quote on request';
      lines.push(`- ${svc.name} (${price})${svc.description ? `: ${svc.description}` : ''}`);
    }
  }

  if (profile.pageVisibility.showProducts !== false && profile.products.length > 0) {
    lines.push('', '## Products');
    lines.push(`- Product Feed JSON: https://bgos.site/api/public/business/${encodeURIComponent(profile.slug)}/products-feed`);
    for (const prod of profile.products.slice(0, 30)) {
      const price =
        prod.price !== null && prod.price > 0
          ? formatCurrency(prod.price, profile.currency, { compact: true })
          : 'Price on inquiry';
      lines.push(`- ${prod.name} (${price})${prod.description ? `: ${prod.description}` : ''}`);
    }
  }

  if (profile.pageVisibility.showFaqs !== false && profile.faqs.length > 0) {
    lines.push('', '## Frequently Asked Questions');
    for (const faq of profile.faqs.slice(0, 20)) {
      lines.push(`- Q: ${faq.question}`, `  A: ${faq.answer}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const profile = await getBgosPublicBusinessProfile(slug).catch(() => null);
  if (!profile || profile.pageVisibility.published === false) {
    return new NextResponse('# Business Not Found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  return new NextResponse(buildBusinessLlmsTxt(profile), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  });
}
