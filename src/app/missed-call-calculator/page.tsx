import type { Metadata } from 'next';
import { CornerstoneLayout, CornerstoneHero } from '@/components/seo/cornerstone-layout';
import { getSoftwareApplicationSchema } from '@/lib/seo/schemas';
import { MissedCallCalculatorClient } from './missed-call-calculator-client';

export const metadata: Metadata = {
  title: 'Missed-Call Cost Calculator for Tradies & Contractors | Fieseros',
  description:
    'Calculate how much revenue your plumbing, HVAC, electrical, or roofing business loses every month to missed calls — and see how a 24/7 AI Receptionist pays for itself.',
  alternates: { canonical: 'https://fieseros.com/missed-call-calculator' },
};

export default function MissedCallCalculatorPage() {
  const schema = getSoftwareApplicationSchema({
    name: 'Fieseros Missed-Call Cost Calculator',
    description:
      'Free calculator for trades and home service businesses to estimate monthly revenue lost from missed calls.',
    url: 'https://fieseros.com/missed-call-calculator',
    applicationCategory: 'BusinessApplication',
    offers: { price: '0', priceCurrency: 'USD' },
  });

  return (
    <CornerstoneLayout
      activePath="/missed-call-calculator"
      breadcrumbs={[
        { name: 'Home', url: 'https://fieseros.com' },
        { name: 'Free Tools', url: 'https://fieseros.com/tools' },
        { name: 'Missed-Call Cost Calculator', url: 'https://fieseros.com/missed-call-calculator' },
      ]}
      additionalSchema={[schema]}
    >
      <CornerstoneHero
        eyebrow="Free ROI Calculator for Tradies"
        title="How Much Revenue Are Missed Calls Costing You?"
        subtitle="Adjust the 3 sliders below to see how many jobs slip to competitors while you're on the tools — and how 1 AI-booked job pays for months of Fieseros."
      />
      <section className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pb-16">
        <MissedCallCalculatorClient />
      </section>
    </CornerstoneLayout>
  );
}
