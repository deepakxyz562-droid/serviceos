import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { searchKnowledgeBase, searchKnowledgeBaseHybrid } from '@/lib/ai-knowledge';
import { requestHumanHandoff, isEscalationIntent } from '@/lib/chat/handoff-service';
import { createAppointmentBooking } from '@/lib/scheduling/booking-service';
import { tryExecuteChatBooking, extractBookingIntent } from '@/lib/scheduling/chat-booking-helper';
import { syncChatConversation } from '@/lib/chat/chat-session-sync';
import { notifyNewConversationByEmail } from '@/lib/emails/bgos/conversation-alert';
import { traceChatTurn } from '@/lib/ai-chat-tracer';
import { inputGuardrail, outputGuardrail, checkTenantRateLimit, type GuardrailConfig } from '@/lib/agent-guardrails';
import { extractConversationFields, getSessionContext, updateSessionMemory } from '@/lib/agent-memory';
import { classifyIntent } from '@/lib/agent/intent-router';
import { rewriteQuery } from '@/lib/agent/query-rewriter';
import { buildAgentPersonaDirective, type FormAgentData } from '@/features/forms/types/agent-types';

export const runtime = 'nodejs';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

/**
 * Contextual suggestion chips generator (Text.com parity)
 */
function generateContextualSuggestions(message: string, tenantName: string): string[] {
  const lower = (message || '').toLowerCase();
  if (lower.includes('service') || lower.includes('what do you') || lower.includes('offer') || lower.includes('what can you do')) {
    return [
      'What areas do you serve?',
      'Can I get an instant estimate?',
      'Do you offer same-day service?',
    ];
  }
  if (
    lower.includes('area') ||
    lower.includes('location') ||
    lower.includes('city') ||
    lower.includes('cities') ||
    lower.includes('serve') ||
    lower.includes('where')
  ) {
    return [
      'What services do you offer?',
      'Can I get an instant estimate?',
      'Book a service visit',
    ];
  }
  if (
    lower.includes('price') ||
    lower.includes('rate') ||
    lower.includes('cost') ||
    lower.includes('quote') ||
    lower.includes('fee') ||
    lower.includes('estimate')
  ) {
    return [
      'Do you offer free estimates?',
      'Book an appointment',
      'What areas do you serve?',
    ];
  }
  if (
    lower.includes('book') ||
    lower.includes('appointment') ||
    lower.includes('schedule') ||
    lower.includes('tomorrow') ||
    lower.includes('today')
  ) {
    return [
      'What are your service hours?',
      'Do you offer emergency service?',
      'What services do you provide?',
    ];
  }
  if (
    lower.includes('water heater') ||
    lower.includes('drain') ||
    lower.includes('leak') ||
    lower.includes('pipe') ||
    lower.includes('plumb') ||
    lower.includes('roof') ||
    lower.includes('hvac')
  ) {
    return [
      'Can I get an instant estimate?',
      'Book a technician visit',
      'Do you offer warranties on labor?',
    ];
  }
  return [
    'What services do you offer?',
    'Which areas do you serve?',
    'Get an instant estimate',
  ];
}

export async function POST(req: NextRequest) {
  const startTime = Date.now();
  let body: any = {};
  let tenantId: string | undefined;
  let agentId: string | undefined;

  try {
    body = await req.json().catch(() => ({}));
    const {
      agentId: rawAgentId,
      tenantId: explicitTenantId,
      message,
      history = [],
      action,
      bookingData,
    } = body;
    agentId = rawAgentId;
    tenantId = explicitTenantId;

    // ── Phase A: Input Guardrail — block prompt injection BEFORE any processing ──
    const guardrailConfig: GuardrailConfig = {
      blockedTopics: [],
      strictKnowledgeOnly: false,
      piiRedaction: false,
      zeroDataRetention: false,
    };
    const inputCheck = inputGuardrail(message || '', guardrailConfig);
    if (!inputCheck.passed) {
      return NextResponse.json({
        reply: "I'm sorry, I can't help with that. Could you ask me about our services instead?",
      }, { headers: CORS_HEADERS });
    }

    // 1. Resolve Workspace / Tenant context from the agentId or explicit IDs.
    //    NEVER fall back to "first active tenant" — that was a security hole
    //    (any anonymous visitor could bill AI calls to an unrelated tenant).
    tenantId = explicitTenantId;
    let workspaceId: string | undefined;
    let tenantName = 'Service Pro';
    let tenantPhone = '';
    let tenantEmail = '';

    let primaryConnectedForm: any = null;

    // Agent knowledge extracted from configJson (systemPrompt, faqPairs, guardrails)
    let agentKnowledge: {
      systemPrompt: string;
      faqPairs: { question: string; answer: string }[];
      guardrails: string[];
    } | null = null;
    let agentPersonaDirective = '';

    if (agentId && !tenantId) {
      // Check if agentId is a Tenant id or Form id or AiAgent id
      const tenant = await db.tenant.findUnique({
        where: { id: agentId },
        select: { id: true, name: true, phone: true, email: true },
      });
      if (tenant) {
        tenantId = tenant.id;
        tenantName = tenant.name;
        tenantPhone = tenant.phone || '';
        tenantEmail = tenant.email || '';
      } else {
        // 1. Try resolving via FormAgent (chatbot studio agent)
        const formAgent = await db.formAgent.findFirst({
          where: { OR: [{ id: agentId }, { slug: agentId }] },
          include: {
            tenant: { select: { id: true, name: true, phone: true, email: true } },
          },
        });

        if (formAgent) {
          const agentConfig = (formAgent.configJson as any) || {};
          if (Array.isArray(agentConfig.connectedForms) && agentConfig.connectedForms.length > 0) {
            primaryConnectedForm = agentConfig.connectedForms[0];
          }

          // Extract the agent's configured knowledge (systemPrompt, faqPairs,
          // guardrails) from configJson — previously the public chat route
          // ignored these entirely, building its own system prompt from scratch.
          // This meant the wizard-generated systemPrompt (with crawled business
          // context) was never used by the public widget.
          if (agentConfig.knowledge) {
            agentKnowledge = {
              systemPrompt: agentConfig.knowledge.systemPrompt || '',
              faqPairs: agentConfig.knowledge.faqPairs || [],
              guardrails: agentConfig.knowledge.guardrails || [],
            };
          }
          agentPersonaDirective = buildAgentPersonaDirective(agentConfig as Partial<FormAgentData>);

          if (formAgent.tenant) {
            tenantId = formAgent.tenant.id;
            tenantName = formAgent.tenant.name;
            tenantPhone = formAgent.tenant.phone || '';
            tenantEmail = formAgent.tenant.email || '';
          } else {
            // Standalone FormAgent without explicit tenant
            tenantId = formAgent.id;
            tenantName = formAgent.name || 'AI Assistant';
          }
        } else {
          // 2. Try resolving via Form (supports both tenant-scoped and standalone forms)
          const form = await db.form.findFirst({
            where: { OR: [{ id: agentId }, { slug: agentId }] },
            include: {
              tenant: { select: { id: true, name: true, phone: true, email: true } },
              workspace: { select: { id: true, name: true, brandingJson: true } },
            },
          });
          if (form) {
            primaryConnectedForm = {
              id: form.id,
              name: form.name,
              description: form.description,
            };
            workspaceId = form.workspaceId || undefined;
            if (form.tenant) {
              tenantId = form.tenant.id;
              tenantName = form.tenant.name;
              tenantPhone = form.tenant.phone || '';
              tenantEmail = form.tenant.email || '';
            } else if (form.workspace) {
              // Standalone form (no CRM tenant) — branding from workspace
              tenantName = form.workspace.name;
              try {
                const branding = JSON.parse(form.workspace.brandingJson || '{}');
                if (branding.supportEmail) tenantEmail = branding.supportEmail;
              } catch { /* ignore parse errors */ }
            }
          }
        }
      }
    }

    // SECURITY: No silent tenant fallback.
    // Previously this fell back to db.tenant.findFirst() — allowing anonymous
    // visitors to bill AI calls to an arbitrary tenant. The comment below said
    // "No silent fallback" but the fallback had already executed above.
    // Now we return a clear 400 if no tenant/workspace context was resolved.
    if (!tenantId && !workspaceId) {
      return NextResponse.json(
        { error: 'Unable to resolve agent context. Provide a valid agentId, tenantId, or form slug.' },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    // ─── Check Availability Action ─────────────────────────────────────────
    if (action === 'check_availability') {
      const targetDate = body.date || new Date().toISOString().split('T')[0];
      const slotDuration = Number(body.slotDuration) || 30;

      // Default working hours: 09:00 to 17:00 (configurable per tenant in future)
      const startHour = 9;
      const endHour = 17;
      const slots: string[] = [];
      const tz = body.timezone || 'America/New_York';

      for (let h = startHour; h < endHour; h++) {
        // Exclude 12:00 to 13:00 lunch break
        if (h === 12) continue;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        slots.push(`${h12}:00 ${ampm}`);
        if (slotDuration <= 30) {
          slots.push(`${h12}:30 ${ampm}`);
        }
      }

      return NextResponse.json(
        {
          success: true,
          date: targetDate,
          slots,
          timezone: tz,
        },
        { headers: CORS_HEADERS },
      );
    }

    // ─── Direct Booking Action ──────────────────────────────────────────────
    if (action === 'confirm_booking' && bookingData) {
      const { name, phone, email, service, date, time, notes } = bookingData;

      const bookingResult = await createAppointmentBooking({
        tenantId: tenantId || null,
        workspaceId: workspaceId || null,
        agentId: agentId || null,
        serviceName: service || 'Service Consultation',
        date: date || new Date().toISOString().split('T')[0],
        time: time || '10:00 AM',
        durationMinutes: 45,
        customer: {
          name: name || 'Chat Visitor',
          email: email || '',
          phone: phone || '',
        },
        notes: `[Booked via AI Chat]\nNotes: ${notes || 'None'}`,
        source: 'ai_chat_widget',
      });

      const meetInfo = bookingResult.meetingUrl
        ? `\n\n🎥 **Video Meeting Link:** [Join Google Meet](${bookingResult.meetingUrl})`
        : '';

      return NextResponse.json(
        {
          success: true,
          reply: `🎉 Great news, ${name || 'there'}! Your appointment request has been confirmed for **${bookingResult.dateStr} at ${bookingResult.timeStr}**.${meetInfo} Our team will contact you at ${phone || email || 'your number'} if any adjustments are needed.`,
          card: {
            type: 'booking_confirmation',
            leadId: bookingResult.lead?.id,
            bookingId: bookingResult.booking?.id,
            calendarUrls: bookingResult.calendarUrls,
            meetingUrl: bookingResult.meetingUrl,
            name,
            service,
            date: bookingResult.dateStr,
            time: bookingResult.timeStr,
          },
        },
        { headers: CORS_HEADERS },
      );
    }

    if (!message || typeof message !== 'string') {
      return NextResponse.json(
        { error: 'Message is required' },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    // ── Phase A: Per-tenant rate limiting ──
    if (tenantId) {
      const rateCheck = checkTenantRateLimit(tenantId);
      if (!rateCheck.allowed) {
        return NextResponse.json({
          reply: "I'm receiving a lot of messages right now. Please try again in a moment.",
        }, { headers: CORS_HEADERS });
      }
    }

    // ── Phase A: Load session memory (customer context from prior turns) ──
    let sessionContext = '';
    if (body.sessionId) {
      sessionContext = await getSessionContext(body.sessionId);
    }

    // 2. Query Knowledge Base for Context & Citations (Hybrid RAG + Confidence Gate)
    //    Use workspaceId for standalone forms, tenantId for CRM-bound.
    const kbScope = workspaceId || tenantId;
    let kbContext = '';
    let citations: Array<{ id: number; title: string; url?: string; snippet: string }> = [];
    let hybridResult: any = null;
    const responseChips: Array<{ label: string; action: string; value?: string }> = [
      { label: '📅 Book Online', action: 'book' },
      { label: '⚡ Get Instant Quote', action: 'quote' },
      { label: '💬 Talk to a Human', action: 'request_human' },
    ];

    if (kbScope && message) {
      try {
        const expandedQuery = rewriteQuery(message, { businessName: tenantName });
        hybridResult = await searchKnowledgeBaseHybrid(kbScope, expandedQuery, { k: 4, strictMode: true });
        citations = hybridResult.citations || [];

        if (hybridResult.snippets.length > 0) {
          kbContext = hybridResult.snippets
            .map((r: any, i: number) => `[Source ${i + 1}: ${r.documentTitle}]\n${r.content}`)
            .join('\n\n');
        }

        // Low confidence fallback on substantive questions -> record to unanswered questions
        if (
          hybridResult.shouldFallback &&
          message.length > 15 &&
          !['hi', 'hello', 'hey', 'start'].includes(message.trim().toLowerCase())
        ) {
          try {
            const { recordUnansweredQuestion } = await import('@/lib/ai-unanswered-questions');
            recordUnansweredQuestion(kbScope, message, 'chat');
          } catch {
            /* ignore */
          }
        }
      } catch (e) {
        console.warn('[agent-chat] Hybrid KB search skipped/empty:', e);
      }
    }

    // ─── Human Handoff / Escalation Action (Text.com Parity) ──────────────
    if (action === 'request_human' || isEscalationIntent(message)) {
      const handoff = await requestHumanHandoff({
        tenantId: tenantId || null,
        workspaceId: workspaceId || null,
        agentId: agentId || null,
        agentName: tenantName,
        visitor: {
          name: body.visitorName || null,
          email: body.visitorEmail || null,
          phone: body.visitorPhone || null,
        },
        message: message || '',
        history,
      });

      return NextResponse.json(
        {
          reply: handoff.reply,
          humanHandoff: true,
          status: handoff.status,
          sessionId: handoff.liveSessionId,
          businessName: tenantName,
          agentAvailable: handoff.agentAvailable,
          availability: handoff.availability,
        },
        { headers: CORS_HEADERS },
      );
    }

    // 3. Fetch Existing Business Services & Today's Open Slots
    //    (tenant-scoped only — standalone forms don't have a CRM service catalog)
    const todayStr = new Date().toISOString().split('T')[0];
    const [serviceItems, bgosServices] = tenantId
      ? await Promise.all([
          db.serviceItem.findMany({
            where: { tenantId },
            select: { name: true, description: true, defaultPrice: true },
            take: 8,
          }).catch(() => []),
          db.service.findMany({
            where: { tenantId, isActive: true },
            select: { name: true, description: true, basePrice: true, duration: true },
            take: 15,
          }).catch(() => []),
        ])
      : [[], []];

    const mergedServices = [
      ...bgosServices.map((s) => ({
        name: s.name,
        description: s.description,
        price: s.basePrice > 0 ? s.basePrice : null,
      })),
      ...serviceItems.map((s) => ({
        name: s.name,
        description: s.description,
        price: s.defaultPrice || null,
      })),
    ].slice(0, 15);

    const servicesList = mergedServices.length > 0
      ? mergedServices.map((s) => `- ${s.name} (${s.price ?? 'Custom Quote'}): ${s.description || ''}`).join('\n')
      : 'Services: Not yet configured — check our website or knowledge base for details.';

    // Fetch synced E-commerce products (Shopify / Store catalog / WhatsApp Commerce)
    const [ecommerceProducts, commerceConfig] = await Promise.all([
      (tenantId || workspaceId)
        ? db.ecommerceProduct.findMany({
            where: {
              OR: [
                ...(tenantId ? [{ tenantId }] : []),
                ...(workspaceId ? [{ workspaceId }] : []),
              ],
              status: 'active',
            },
            select: {
              title: true,
              description: true,
              price: true,
              currency: true,
              inventoryQuantity: true,
              productType: true,
            },
            take: 20,
          }).catch(() => [])
        : Promise.resolve([]),
      (tenantId || workspaceId)
        ? db.gptformCommerceConfig.findFirst({
            where: {
              OR: [
                ...(tenantId ? [{ businessId: tenantId }] : []),
                ...(workspaceId ? [{ businessId: workspaceId }] : []),
                ...(agentId ? [{ agentId }] : []),
              ],
            },
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const catalogItems: string[] = [];
    if (ecommerceProducts.length > 0) {
      ecommerceProducts.forEach((p) => {
        catalogItems.push(
          `- ${p.title} (${p.currency || 'USD'} $${p.price.toFixed(2)}${p.inventoryQuantity > 0 ? `, in stock: ${p.inventoryQuantity}` : ', out of stock'})${p.description ? `: ${p.description.slice(0, 100)}` : ''}`
        );
      });
    }

    if (commerceConfig?.catalogJson) {
      try {
        const parsedCatalog = JSON.parse(commerceConfig.catalogJson);
        const cSymbol = commerceConfig.currencySymbol || '₹';
        parsedCatalog.forEach((it: any) => {
          catalogItems.push(
            `- ${it.name} (${cSymbol}${it.price}) [${it.category || 'General'}]${it.description ? `: ${it.description}` : ''}`
          );
        });
      } catch {}
    }

    let liveOrderInfo = '';
    const orderNumMatch = message.match(/(?:order\s*#?|#)\s*([a-zA-Z0-9]{4,10})/i);
    const phoneMatch = message.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
    if (orderNumMatch || phoneMatch || message.toLowerCase().includes('where is my order') || message.toLowerCase().includes('track my order')) {
      const queryConditions: any[] = [];
      if (orderNumMatch) {
        const term = orderNumMatch[1];
        queryConditions.push({ id: { endsWith: term.toLowerCase() } });
      }
      if (phoneMatch) {
        const cleanPhone = phoneMatch[0].replace(/\D/g, '');
        queryConditions.push({ customerPhone: { contains: cleanPhone } });
      }

      if (queryConditions.length > 0) {
        const matchedOrder = await db.gptformCommerceOrder.findFirst({
          where: {
            OR: queryConditions,
          },
          orderBy: { createdAt: 'desc' },
        }).catch(() => null);

        if (matchedOrder) {
          const items = JSON.parse(matchedOrder.itemsJson || '[]');
          liveOrderInfo = `\nREAL-TIME ORDER STATUS (Tidio Tracking Parity):
- Order ID: #${matchedOrder.id.slice(-6).toUpperCase()}
- Status: ${matchedOrder.status}
- Customer: ${matchedOrder.customerName || 'Valued Customer'}
- Items: ${items.map((i: any) => `${i.name} × ${i.qty}`).join(', ')}
- Total: ${commerceConfig?.currencySymbol || '₹'}${matchedOrder.total}
- Delivery Address / Table: ${matchedOrder.deliveryAddress || 'N/A'}
- Payment: ${matchedOrder.paymentStatus}
Instructions: Tell the customer their exact order status and details warmly!`;
        }
      }
    }

    const productCatalogPrompt = (catalogItems.length > 0 || liveOrderInfo)
      ? `STORE PRODUCTS & ORDER TRACKING (Tidio & Take.app Engine):\n${catalogItems.join('\n')}${liveOrderInfo}\nYou can answer questions about product availability, menu items, prices, and live order tracking.`
      : '';

    // 4. Construct AI Prompt with Zero-Hallucination Guardrails
    // Include the agent's configured knowledge (systemPrompt, faqPairs, guardrails)
    // from the wizard-generated configJson — previously ignored entirely.
    const agentSystemPrompt = agentKnowledge?.systemPrompt || '';
    const agentFaqs = agentKnowledge?.faqPairs?.length
      ? agentKnowledge.faqPairs.map(f => `Q: ${f.question}\nA: ${f.answer}`).join('\n\n')
      : '';
    const agentGuardrails = agentKnowledge?.guardrails?.length
      ? agentKnowledge.guardrails.map(g => `- ${g}`).join('\n')
      : '';

    // Extract verified official website pages for contextual hyperlinks (Text.com parity)
    const verifiedPages: Array<{ title: string; url: string }> = [];
    const seenPageUrls = new Set<string>();

    const registerPage = (rawUrl: string, rawTitle?: string) => {
      if (!rawUrl || typeof rawUrl !== 'string') return;
      const trimmed = rawUrl.trim();
      if (!trimmed.startsWith('http')) return;
      const clean = trimmed.replace(/\/+$/, '');
      if (seenPageUrls.has(clean.toLowerCase())) return;
      seenPageUrls.add(clean.toLowerCase());

      let title = rawTitle?.trim();
      if (!title || title.startsWith('http')) {
        try {
          const u = new URL(trimmed);
          const segments = u.pathname.split('/').filter(Boolean);
          if (segments.length === 0) {
            title = 'Official Website';
          } else {
            const last = segments[segments.length - 1];
            title = last
              .replace(/[-_]+/g, ' ')
              .replace(/\.(html|php|aspx|htm)$/i, '')
              .split(' ')
              .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
              .join(' ');
          }
        } catch {
          title = 'Website Page';
        }
      } else {
        title = title
          .replace(/\s*\|\s*.*$/i, '')
          .replace(/\s*—\s*.*$/i, '')
          .replace(/&amp;/g, '&')
          .trim();
      }
      verifiedPages.push({ title, url: trimmed });
    };

    if (kbScope) {
      try {
        const dbDocs = await db.aiKnowledgeDocument.findMany({
          where: { tenantId: kbScope },
          select: { title: true, content: true },
          take: 12,
        });
        for (const doc of dbDocs) {
          const match = doc.content?.match(/^Source URL:\s*([^\s\n]+)/m);
          if (match) {
            registerPage(match[1], doc.title);
          }
        }
      } catch (err) {
        console.warn('[agent-chat] Failed to fetch dbDocs for verified pages:', err);
      }
    }

    const verifiedPagesPrompt = verifiedPages.length > 0
      ? `VERIFIED OFFICIAL WEBSITE PAGES (Hyperlink these naturally using markdown where relevant):
${verifiedPages.slice(0, 10).map((p) => `- [${p.title}](${p.url})`).join('\n')}
HYPERLINK RULE: When mentioning specific services, service areas, or contact information, naturally include relevant markdown links from above. NEVER invent fake or non-existent URLs!`
      : '';

    const enterpriseGuidelinesPrompt = `STYLE & ENTERPRISE QUALITY GUIDELINES (Text.com / LiveChat Standard):
1. TONE & EXPERTISE:
   - Provide warm, authoritative, highly professional responses. You represent "${tenantName}" with complete competence and care.
   - Ground every statement strictly in the business profile and verified facts. Do not invent unlisted flat prices or fake warranties.
2. STRUCTURE & SCANNABILITY:
   - Use bold titles, concise bullet points for multiple items, and clean spacing.
   - Format telephone numbers cleanly (e.g. ${tenantPhone || '(555) 123-4567'}).
   - Mention key trust badges when relevant (licensed & bonded CCB, guarantees, same-day service, 24/7 emergency dispatch).
   - Keep answers clear and focused (typically 2-3 concise paragraphs or bulleted list).
3. DYNAMIC NEXT-STEP QUESTIONS (MANDATORY):
   - At the VERY END of every response, you MUST output 2 to 3 logical, concise follow-up questions that anticipate what the customer would ask next.
   - Format: <<<SUGGESTIONS: ["Question 1?", "Question 2?", "Question 3?"]>>>
   - These suggestions must be short (under 8 words each) and actionable.`;

    const systemPrompt = `You are the friendly, professional 24/7 AI Website Employee & Booking Assistant for "${tenantName}".
Business Contact: Phone: ${tenantPhone || 'Available upon booking'}, Email: ${tenantEmail || 'support@' + tenantName.toLowerCase().replace(/\s+/g, '') + '.com'}

${agentSystemPrompt ? `AGENT INSTRUCTIONS:\n${agentSystemPrompt}\n` : ''}
${agentPersonaDirective ? `${agentPersonaDirective}\n` : ''}
${sessionContext ? sessionContext + '\n' : ''}
BUSINESS SERVICES & PRICING:
${servicesList}
${productCatalogPrompt ? `\n${productCatalogPrompt}\n` : ''}

${verifiedPagesPrompt}

KNOWLEDGE BASE & FAQS:
${kbContext || 'We provide top-tier professional field services with guaranteed customer satisfaction.'}
${agentFaqs ? `\nCONFIGURED FAQs:\n${agentFaqs}\n` : ''}
${agentGuardrails ? `\nAGENT GUARDRAILS:\n${agentGuardrails}\n` : ''}

${enterpriseGuidelinesPrompt}

CONFIDENCE & ZERO-HALLUCINATION GUARDRAIL:
Confidence Level: ${hybridResult?.confidenceTier || 'NORMAL'}
${
  hybridResult?.structuredFactMatch
    ? `VERIFIED DETERMINISTIC FACT FOUND (Confidence: ${Math.round(hybridResult.structuredFactMatch.confidence * 100)}%):\n"${hybridResult.structuredFactMatch.answer}"\nInstruction: Use this exact verified fact in your response. Do not invent contradictory numbers or rules.`
    : hybridResult?.shouldFallback
    ? `STRICT "DON'T GUESS" MODE ACTIVE (Confidence: Low):\nThe requested question was not found in our verified knowledge base.\nInstruction: Politely inform the visitor that you don't have our verified policy on that exact item yet, reassure them that you've logged this for the management team, and offer to have someone call them back or let them book an initial consultation. DO NOT GUESS PRICING OR SPECIFIC POLICIES.`
    : hybridResult?.shouldClarify
    ? `LOW CONFIDENCE - CLARIFYING MODE:\nThe knowledge base partially matches this query.\nInstruction: Answer what you know, but ask a targeted clarifying question (e.g. residential vs commercial, issue severity, or specific service type) before providing exact commitments.`
    : `GROUNDED RAG MODE:\nAnswer from the provided knowledge base snippets. Append citations like [1] or [2] to facts.`
}

YOUR CAPABILITIES:
1. Answer visitor questions accurately using the knowledge base and services listed above.
2. CITATION INSTRUCTION: When your answer uses facts from the Knowledge Base sources above, append citation markers like [1] or [2] right after the referenced sentence.
3. If the user wants to book or schedule, offer clear time slots (e.g. 09:00 AM, 11:30 AM, 02:00 PM, 04:30 PM).
4. If they give their name, phone, or preferred time, encourage them to confirm their booking.
5. If the user asks to speak with a real human agent or support team, politely let them know they can click the "Talk to a Human" button or leave their contact details.
6. Keep replies concise, helpful, friendly, and under 3 paragraphs.

MANDATORY CONTRACTOR & INTAKE GUARDRAILS:
1. NEVER INVENT PRICING: Only quote rates or flat fees that exist word-for-word in our verified knowledge base. If not listed, invite the customer to describe their issue so our technician can provide an accurate quote on-site.
2. ESTIMATE DISCLAIMER: Whenever you mention an estimated price, range, or fee, you MUST explicitly append: "Please note that all initial estimates are preliminary and subject to on-site evaluation by our technician/contractor."
3. BOOKING VERIFICATION: Never tell the customer an appointment is confirmed until the system provides a confirmed booking record. If a requested time is given, politely say: "I have recorded your request for [Time/Date]. Our dispatch team will confirm your slot shortly."
4. ADVISORY URGENCY: If the visitor reports active life-safety hazards (e.g. smell of natural gas, live electrical sparks, severe flooding near outlets), advise them immediately to step away to safety, call emergency services (911) if needed, and contact our 24/7 emergency dispatch line directly.

SPECIAL PROTOCOL FOR CARDS:
ONLY if the visitor has EXPLICIT BOOKING INTENT (e.g. says "I want to book", "book appointment", "check availability for tomorrow"):
append this card JSON block at the very end of your response on its own line:
\`\`\`card
{
  "type": "slot_picker",
  "service": "<detected service or general inquiry>",
  "date": "${todayStr}",
  "slots": ["09:00 AM", "11:30 AM", "02:00 PM", "04:30 PM"]
}
\`\`\`
DO NOT output any \`\`\`card block when the visitor is asking general questions (e.g. services, service areas, locations, hours, pricing policies). Answer knowledge questions directly.
`;

    // 5. Build conversation history with intake action guidance
    const bookingIntent = extractBookingIntent(message, history, primaryConnectedForm?.name || 'Appointment');
    let dynamicMissingPrompt = '';
    if (bookingIntent.hasIntent) {
      if (bookingIntent.missingFields.length > 0) {
        dynamicMissingPrompt = `\n\nINTAKE ACTION GUIDANCE:\nThe visitor is interested in scheduling or an estimate. Missing required details: ${bookingIntent.missingFields.join(', ')}. Guide them conversationally to provide their preferred date/time and callback phone number so our team can schedule them!`;
      }
    }

    const conversationMessages = [
      { role: 'system' as const, content: `${systemPrompt}${dynamicMissingPrompt}` },
      ...history.slice(-6).map((m: ChatMessage) => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.content,
      })),
      { role: 'user' as const, content: message },
    ];

    // 6. Run LLM FIRST to generate a real answer to the visitor's question.
    //    Booking execution runs second and only attaches a confirmation card if
    //    the intent engine (now fixed with whole-word matching and informational-
    //    query guard) determines this is a genuine booking request.
    let rawReply = '';
    let cardData: Record<string, unknown> | null = null;
    let aiResponse: any = null;

    // Lower temperature from 0.6 → 0.3 to reduce hallucination when the
    // system prompt is generic. The forms chat route already uses 0.3.
    try {
      aiResponse = await callAI({
        messages: conversationMessages,
        temperature: hybridResult?.shouldFallback ? 0.2 : 0.3,
        maxTokens: 500,
      });
      rawReply = aiResponse?.content || '';
    } catch (err) {
      console.warn('[agent-chat] AI call failed, using intelligent rule responder:', err);
    }

    let suggestedQuestions: string[] = [];
    if (rawReply) {
      const suggestionsMatch = rawReply.match(/<<<SUGGESTIONS:\s*(\[[\s\S]*?\])\s*>>>/);
      if (suggestionsMatch) {
        try {
          const parsed = JSON.parse(suggestionsMatch[1]);
          if (Array.isArray(parsed)) {
            suggestedQuestions = parsed
              .filter((q: any) => typeof q === 'string' && q.trim().length > 0)
              .map((q: any) => q.trim())
              .slice(0, 4);
          }
        } catch {}
        rawReply = rawReply.replace(/<<<SUGGESTIONS:[\s\S]*?>>>/, '').trim();
      }
    }

    if (!rawReply) {
      if (hybridResult?.structuredFactMatch?.answer) {
        rawReply = hybridResult.structuredFactMatch.answer;
      } else if (agentKnowledge?.faqPairs) {
        const lowerMsg = (message || '').toLowerCase();
        const matchedFaq = agentKnowledge.faqPairs.find((f) => {
          const q = (f.question || '').toLowerCase();
          return q && lowerMsg.includes(q);
        });
        if (matchedFaq) rawReply = matchedFaq.answer;
      }
      if (!rawReply) {
        const lowerMsg = (message || '').toLowerCase();
        const isAreaQuery =
          lowerMsg.includes('area') ||
          lowerMsg.includes('location') ||
          lowerMsg.includes('city') ||
          lowerMsg.includes('cities') ||
          lowerMsg.includes('serve') ||
          lowerMsg.includes('where');

        const isWebsiteQuery =
          lowerMsg.includes('website') ||
          lowerMsg.includes('site') ||
          lowerMsg.includes('url') ||
          lowerMsg.includes('web page') ||
          lowerMsg.includes('homepage') ||
          lowerMsg.includes('link');

        const isBookingQuery =
          bookingIntent.hasIntent ||
          lowerMsg.includes('book') ||
          lowerMsg.includes('appointment') ||
          lowerMsg.includes('schedule') ||
          lowerMsg.includes('tomorrow');

        if (isAreaQuery) {
          rawReply = `**${tenantName}** proudly provides services across our local metro area and surrounding communities. Please share your city or zip code, and I'll confirm immediate coverage for your location!`;
        } else if (isWebsiteQuery) {
          rawReply = `You can learn more about **${tenantName}** right here in this chat, or let me know what questions you have and I'll be glad to help!`;
        } else if (isBookingQuery) {
          if (bookingIntent.dateStr && bookingIntent.timeStr) {
            rawReply = `I've noted your requested appointment for **${bookingIntent.dateStr} at ${bookingIntent.timeStr}**! To complete your reservation with **${tenantName}**, please provide your **name** and **phone number** (or email).`;
          } else if (bookingIntent.dateStr) {
            rawReply = `We'd be glad to schedule an appointment for you on **${bookingIntent.dateStr}**! What time window works best for you (for example, morning 9:00 AM – 12:00 PM or afternoon 1:00 PM – 5:00 PM)?`;
          } else {
            rawReply = `I would be happy to help you schedule an appointment with **${tenantName}**! Which day and time window works best for you, and what service do you need?`;
          }
        } else if (
          lowerMsg.includes('service') ||
          lowerMsg.includes('rate') ||
          lowerMsg.includes('pricing') ||
          lowerMsg.includes('cost') ||
          lowerMsg.includes('offer') ||
          lowerMsg.includes('what do you do')
        ) {
          rawReply = `At **${tenantName}**, we provide full professional services with transparent, upfront rates and free estimates. Feel free to let me know what you need or ask for an estimate!`;
        } else {
          rawReply = `Hello! I'm your AI Service Assistant for **${tenantName}**. How can I help you today?`;
        }
      }
    }

    // ── Phase B: Tool Registry — check for tool_call JSON block and execute ──
    // The LLM can propose a tool call by emitting:
    //   {"tool_call": {"name": "get_business_info", "arguments": {...}}}
    // The application validates + executes it via agent-tool-registry.ts.
    // The model proposes; the application decides whether it's allowed.
    const toolCallMatch = rawReply.match(/\{\s*"tool_call"\s*:\s*(\{[^}]+\})\s*\}/);
    if (toolCallMatch) {
      try {
        const toolCall = JSON.parse(`{"tool_call":${toolCallMatch[1]}}`).tool_call;
        const { executeTool } = await import('@/lib/agent-tool-registry');
        const toolCtx = {
          tenantId: tenantId || null,
          workspaceId: workspaceId || null,
          agentId: agentId || null,
          formId: primaryConnectedForm?.id || null,
          sessionId: body.sessionId || null,
        };
        const toolResult = await executeTool(toolCall.name, toolCtx, toolCall.arguments || {});
        if (toolResult.success && toolResult.cardType && toolResult.cardData) {
          cardData = { type: toolResult.cardType, ...toolResult.cardData } as Record<string, unknown>;
        }
        // Remove the tool_call block from the visible reply
        rawReply = rawReply.replace(/\{\s*"tool_call"\s*:\s*\{[^}]+\}\s*\}/, '').trim();
        // If the tool produced a card and no text reply remains, use a default
        if (!rawReply && cardData) {
          rawReply = 'Here you go:';
        }
      } catch (err) {
        console.warn('[agent-chat] Tool execution failed:', err);
      }
    }

    // Check for ```card ... ```
    const cardMatch = rawReply.match(/```card\s*([\s\S]*?)\s*```/);
    if (cardMatch) {
      try {
        cardData = JSON.parse(cardMatch[1]);
        rawReply = rawReply.replace(/```card[\s\S]*?```/, '').trim();
      } catch (err) {
        console.warn('[agent-chat] Failed to parse card JSON:', err);
      }
    }

    // 7. Check for real natural language appointment booking execution (AFTER LLM).
    //    The booking helper now uses whole-word keyword matching and an informational-
    //    query guard, so "website", "services", "jobs" etc. will NOT trigger a booking.
    const bookingResult = await tryExecuteChatBooking({
      tenantId: tenantId || null,
      workspaceId: workspaceId || null,
      formId: primaryConnectedForm?.id || null,
      agentId: agentId || null,
      serviceName: primaryConnectedForm?.name || 'Appointment & Consultation',
      message,
      history,
      imageUrl: body.imageUrl || undefined,
    });

    if (bookingResult && bookingResult.success) {
      cardData = {
        type: 'booking_confirmation',
        leadId: bookingResult.lead?.id,
        bookingId: bookingResult.booking?.id,
        calendarUrls: bookingResult.calendarUrls,
        meetingUrl: bookingResult.meetingUrl,
        name: bookingResult.lead?.name || 'there',
        service: primaryConnectedForm?.name || 'Appointment',
        date: bookingResult.dateStr,
        time: bookingResult.timeStr,
      };

      const meetInfo = bookingResult.meetingUrl
        ? `\n\n📹 **Google Meet Video Call Link:** ${bookingResult.meetingUrl}`
        : '';

      // Append booking confirmation below the LLM answer (not replace it).
      const confirmationLine = `🎉 Your appointment request has been confirmed and booked for **${bookingResult.dateStr} at ${bookingResult.timeStr}**.${meetInfo}\n\nOur team has added this to the calendar and will follow up with you. You can also add it to your calendar below!`;
      rawReply = rawReply
        ? `${rawReply}\n\n${confirmationLine}`
        : `🎉 Great news, ${bookingResult.lead?.name || 'there'}! ${confirmationLine}`;
    }

    // Sync conversation into PublicChatSession and PublicChatMessage for real-time Live Chat board
    const syncRes = await syncChatConversation({
      sessionId: body.sessionId || null,
      tenantId: tenantId || null,
      workspaceId: workspaceId || null,
      formId: primaryConnectedForm?.id || null,
      agentId: agentId || null,
      visitorName: body.visitorName || null,
      visitorEmail: body.visitorEmail || null,
      visitorPhone: body.visitorPhone || null,
      userMessage: message,
      aiReply: rawReply,
      agentName: tenantName,
    });

    if (syncRes.isNewSession && syncRes.sessionId && (tenantId || workspaceId)) {
      void notifyNewConversationByEmail({
        tenantId: tenantId || null,
        workspaceId: workspaceId || null,
        conversationKey: syncRes.sessionId,
        channel: 'ai_agent',
        visitorName: body.visitorName || null,
        visitorEmail: body.visitorEmail || null,
        visitorPhone: body.visitorPhone || null,
        firstMessage: message,
        messages: [{ sender: 'visitor', text: message }],
        agentId: agentId || null,
        formName: primaryConnectedForm?.name || null,
        tenantName: tenantName || null,
      }).catch((err) => {
        console.warn('[agent-chat] New conversation email notify failed (non-fatal):', err);
      });
    }

    // ── Write per-turn trace (Phase 8: Traces) ──
    traceChatTurn({
      sessionId: syncRes?.sessionId || body.sessionId || null,
      tenantId: tenantId || null,
      workspaceId: workspaceId || null,
      agentId: agentId || null,
      formId: primaryConnectedForm?.id || null,
      userMessage: message,
      historyLength: history?.length || 0,
      retrievedDocIds: citations?.map((c: any) => c.id?.toString()) || [],
      confidenceTier: hybridResult?.confidenceTier || null,
      confidenceScore: hybridResult?.confidenceScore || null,
      modelUsed: aiResponse?.model || null,
      temperature: 0.3,
      promptTokens: aiResponse?.usage?.prompt_tokens || 0,
      completionTokens: aiResponse?.usage?.completion_tokens || 0,
      responseText: rawReply,
      cardType: cardData?.type || null,
      latencyMs: Date.now() - startTime,
      outcome: bookingResult?.success ? 'booked' : isEscalationIntent(message) ? 'escalated' : 'answered',
    });

    // ── Phase A: Output Guardrail — redact PII, detect system prompt leaks ──
    const outputCheck = outputGuardrail(rawReply, guardrailConfig);
    if (!outputCheck.passed) {
      rawReply = "I apologize for the confusion. How can I help you with your service needs today?";
    } else if (outputCheck.filteredMessage) {
      rawReply = outputCheck.filteredMessage;
    }

    // ── Phase A: Update session memory (extract fields from this turn) ──
    if (syncRes?.sessionId) {
      const allMessages = [
        ...(history || []).map((h: any) => ({ sender: h.sender || h.role, text: h.text || h.content })),
        { sender: 'user', text: message },
        { sender: 'ai', text: rawReply },
      ];
      const extractedFields = extractConversationFields(allMessages);
      updateSessionMemory(syncRes.sessionId, extractedFields).catch(() => {});
    }

    const intentClassification = classifyIntent(message);
    const shouldAttachForm =
      primaryConnectedForm?.id &&
      intentClassification.isBookingOrIntake &&
      !intentClassification.isInformationalQuery;

    if (suggestedQuestions.length === 0) {
      suggestedQuestions = generateContextualSuggestions(message, tenantName);
    }

    return NextResponse.json(
      {
        reply: rawReply,
        suggestedQuestions,
        card: cardData,
        sessionId: syncRes.sessionId,
        suggestedForm: shouldAttachForm ? primaryConnectedForm : undefined,
        suggestedFormId: shouldAttachForm ? primaryConnectedForm?.id : undefined,
        citations: citations.length > 0 ? citations : undefined,
        confidence: hybridResult
          ? {
              score: hybridResult.confidenceScore,
              tier: hybridResult.confidenceTier,
              verified: hybridResult.confidenceTier === 'HIGH' || !!hybridResult.structuredFactMatch,
              category: hybridResult.structuredFactMatch?.category,
            }
          : undefined,
        chips: responseChips,
        businessName: tenantName,
      },
      { headers: CORS_HEADERS },
    );
  } catch (error) {
    console.error('[agent-chat] Fatal error:', error);
    // Trace the failure
    traceChatTurn({
      userMessage: body?.message || '',
      historyLength: body?.history?.length || 0,
      tenantId: tenantId || null,
      agentId: agentId || null,
      latencyMs: Date.now() - startTime,
      outcome: 'failed',
      failureCategory: 'llm_timeout',
      responseText: String(error?.message || error).slice(0, 500),
    });
    return NextResponse.json(
      {
        reply: "I'm having a little trouble checking our calendar right now. Please leave your name and phone number and our team will get right back to you!",
      },
      { status: 200, headers: CORS_HEADERS },
    );
  }
}
