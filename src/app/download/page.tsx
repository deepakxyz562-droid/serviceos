import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import {
  DEFAULT_BGOS_DOWNLOAD_URL,
  resolveBgosDownloadTarget,
} from '@/lib/bgos/open-handoff';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const metadata: Metadata = {
  title: 'Download BGOS App — iPhone & Android',
  description:
    'Install BGOS (Business Growth Operating System) on iPhone (App Store) or Android (Google Play).',
};

function firstParam(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return (val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

export default async function BgosDownloadPage({
  searchParams,
}: {
  searchParams?: SearchParams;
}) {
  const [params, hdrs] = await Promise.all([
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>),
    headers(),
  ]);

  const userAgent = hdrs.get('user-agent') || '';
  const platformOverride = firstParam(params.platform);
  const { storeUrl, iosUrl, androidUrl } = resolveBgosDownloadTarget({
    userAgent,
    platformOverride,
  });

  if (storeUrl) {
    redirect(storeUrl);
  }

  const qrDataUrl = await QRCode.toDataURL(DEFAULT_BGOS_DOWNLOAD_URL, {
    margin: 2,
    width: 240,
  }).catch(() => null);

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-lg border border-slate-200 p-7 text-center space-y-5">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold uppercase tracking-wide">
          BGOS Mobile App
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Download BGOS App
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Manage Google Business reviews, Geo-Grid local rankings, and 24/7 AI WhatsApp replies from your phone.
          </p>
        </div>

        <div className="space-y-3 pt-1">
          <a
            href={iosUrl}
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm py-3.5 px-5 transition"
          >
            Download on the App Store (iPhone / iPad)
          </a>

          <a
            href={androidUrl}
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm py-3.5 px-5 transition"
          >
            Get it on Google Play (Android)
          </a>
        </div>

        {qrDataUrl ? (
          <div className="pt-2 space-y-2">
            <div className="inline-block p-3 rounded-2xl bg-white border border-slate-200 shadow-sm">
              <img
                src={qrDataUrl}
                alt="Scan with your iPhone or Android camera to install BGOS"
                className="w-40 h-40 mx-auto"
              />
            </div>
            <p className="text-xs text-slate-500">
              Scan with your phone camera to open the right store automatically
            </p>
          </div>
        ) : null}

        <div className="pt-2 border-t border-slate-100">
          <a
            href="https://bgos.site?region=international"
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline"
          >
            Continue to bgos.site →
          </a>
        </div>
      </div>
    </main>
  );
}
