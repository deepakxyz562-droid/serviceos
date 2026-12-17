import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const LEAD_IMPORT_TEMPLATE_CSV = [
  'Name,Phone,Email,Source,Notes',
  'Rahul Sharma,+919876543210,rahul@example.com,Walk-in,Interested in annual maintenance plan',
  'Priya Verma,+919811122333,priya@example.com,WhatsApp,Requested callback this week',
].join('\n');

/**
 * GET /api/leads/import/template
 * Serves a downloadable CSV template so users can prepare local leads in the exact import format.
 */
export async function GET() {
  return new NextResponse(LEAD_IMPORT_TEMPLATE_CSV, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="leads-import-template.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
