import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveBgosDownloadTarget } from '@/lib/bgos/open-handoff';

/**
 * BGOS entry route (Option A: 100% Mobile / App-First).
 * Redirects iOS visitors to the App Store, Android visitors to Google Play,
 * and desktop visitors to `/download` (dual-store chooser + QR).
 * Preserves OAuth code/token callbacks if triggered by integrations.
 */
export default async function BgosLogin({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, hdrs] = await Promise.all([
    searchParams,
    headers().catch(() => null),
  ]);
  if (params && ('code' in params || 'token' in params)) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
    }
    query.set('product', 'bgos');
    redirect(`/app${query.size ? `?${query}` : ''}`);
  }

  const { storeUrl } = resolveBgosDownloadTarget({
    userAgent: hdrs?.get('user-agent') || '',
  });
  redirect(storeUrl || '/download');
}
