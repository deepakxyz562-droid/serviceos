import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Industries — BGOS Local Business Solutions',
  description:
    'Built for dental clinics, salons & spas, restaurants & cafes, gyms, coaching centers, and home & auto service businesses ranking on Google Maps.',
  path: '/industries',
});

const SECTORS = [
  {
    id: 'healthcare',
    title: 'Dental Clinics & Healthcare',
    points: [
      'Patient appointment booking on WhatsApp & bgos.site',
      'Automated 5-star review collection after visits',
      'Verified clinic hours, doctor services, and map directions',
    ],
  },
  {
    id: 'salons',
    title: 'Salons, Spas & Wellness Studios',
    points: [
      'Publish bridal, skincare, and grooming service menus',
      'Festival & weekend offer posters pushed to Google Business',
      'Repeat-visit WhatsApp reminders for regulars',
    ],
  },
  {
    id: 'restaurants',
    title: 'Restaurants, Bakeries & Cafes',
    points: [
      'Digital QR menu link with direct table or WhatsApp orders',
      'Instant AI replies for customer dining reviews',
      'Geo-grid visibility across nearby neighborhoods',
    ],
  },
  {
    id: 'home-auto',
    title: 'Home Services, Auto Workshops & Gyms',
    points: [
      'Missed-call WhatsApp rescue so leads never go to competitors',
      'Quick quote intake forms and booking confirmations',
      'Multi-location dashboard for branches and franchise outlets',
    ],
  },
];

export default function BgosIndustriesPage() {
  return (
    <BgosMarketingShell activePath="/industries" pageName="Industries">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            Local Business Verticals
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Built for Every Local Storefront &amp; Service Brand
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Whether you manage one neighborhood storefront or multiple city branches, BGOS adapts review tone, posts, and booking workflows to your category.
          </p>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {SECTORS.map((sector) => (
            <article
              key={sector.id}
              id={sector.id}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h2 className="text-xl font-bold text-slate-900">{sector.title}</h2>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-700">
                {sector.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2">
                    <span className="mt-0.5 font-bold text-emerald-600">✓</span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </BgosMarketingShell>
  );
}
