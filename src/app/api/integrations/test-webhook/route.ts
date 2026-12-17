import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { testExternalConnectorEndpoint } from '@/lib/agent/connectors-runtime';

export const runtime = 'nodejs';

/**
 * POST /api/integrations/test-webhook
 * Runs SSRF-safe HTTP reachability & verification tests for:
 *  - Custom Outbound Webhook / Zapier URL
 *  - Custom REST Lookup API Endpoint (+ optional Bearer key)
 *  - Calendly / Cal.com / Google Calendar booking URL
 *  - WordPress live embed.js script detection
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await testExternalConnectorEndpoint({
    webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl : undefined,
    lookupEndpointUrl:
      typeof body.lookupEndpointUrl === 'string' ? body.lookupEndpointUrl : undefined,
    lookupApiKey: typeof body.lookupApiKey === 'string' ? body.lookupApiKey : undefined,
    bookingUrl: typeof body.bookingUrl === 'string' ? body.bookingUrl : undefined,
    wordpressUrl: typeof body.wordpressUrl === 'string' ? body.wordpressUrl : undefined,
    agentSlugOrId: typeof body.agentSlugOrId === 'string' ? body.agentSlugOrId : undefined,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
