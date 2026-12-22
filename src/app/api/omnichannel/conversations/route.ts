import { canUseInbox } from '@/lib/conversation-access'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getAuthUser } from '@/lib/auth'
import { resolveTenantId } from '@/lib/api-auth'
import { toISOString } from '@/lib/utils'

// GET /api/omnichannel/conversations - List all conversations in the format the frontend expects
// SECURITY: requires authentication. tenantId is derived from the session,
// never from ?tenantId= (closes a cross-tenant read vector).
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthUser()
    if (!canUseInbox(authUser)) {
      return NextResponse.json({ error: 'Authentication required', code: 'UNAUTHENTICATED' }, { status: 401 })
    }
    const { searchParams } = new URL(request.url)

    const channel = searchParams.get('channel')
    const status = searchParams.get('status')
    const search = searchParams.get('search')
    const page = parseInt(searchParams.get('page') || '1')
    const limit = parseInt(searchParams.get('limit') || '50')

    const tenantId = resolveTenantId(authUser, searchParams.get('tenantId'))

    // Build where clause (never overwrite OR filters — collect under AND)
    const where: Record<string, unknown> = {}
    const andConditions: Record<string, unknown>[] = []

    // Scope to tenant & active workspace (include legacy/webhook rows with workspaceId = null,
    // matching canAccessConversation() so inbound WhatsApp threads appear in Unified Inbox)
    if (tenantId) {
      andConditions.push({ tenantId })
      if (authUser.workspaceId && !authUser.isSuperAdmin) {
        andConditions.push({
          OR: [{ workspaceId: authUser.workspaceId }, { workspaceId: null }],
        })
      }
    }

    // Filter by channel
    if (channel) {
      andConditions.push({ channel })
    }

    // Filter by status
    if (status) {
      andConditions.push({ status })
    }

    // Search across name and phone
    if (search) {
      andConditions.push({
        OR: [
          { customerName: { contains: search } },
          { customerPhone: { contains: search } },
          { lastMessageBody: { contains: search } },
        ],
      })
    }

    if (andConditions.length > 0) {
      where.AND = andConditions
    }

    const conversations = await db.conversation.findMany({
      where,
      include: {
        lead: {
          select: {
            id: true,
            name: true,
            status: true,
            source: true,
            value: true,
            createdAt: true,
          },
        },
      },
      orderBy: { lastMessageAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    })

    // Get inbox messages for each conversation (match both conversationId string and legacy cuid id)
    const conversationIds = conversations.map((c) => c.conversationId)
    const allMessageLookupIds = Array.from(
      new Set(conversations.flatMap((c) => [c.conversationId, c.id]))
    )

    // Fetch active assignments separately (ConversationAssignment.conversationId
    // stores the Conversation.conversationId STRING field, not the id cuid —
    // verified against the seed script which maps `c.conversationId`).
    const convIdStrings = conversations.map((c) => c.conversationId)
    const activeAssignments = convIdStrings.length > 0
      ? await db.conversationAssignment.findMany({
          where: { conversationId: { in: convIdStrings }, status: 'active' },
          orderBy: { createdAt: 'desc' },
          select: { conversationId: true, agentId: true, agentName: true },
        })
      : []
    // Map: conversationId string → first active assignment (most recent wins)
    const assignmentMap = new Map<string, { agentId: string; agentName: string | null }>()
    for (const a of activeAssignments) {
      if (!assignmentMap.has(a.conversationId)) {
        assignmentMap.set(a.conversationId, { agentId: a.agentId, agentName: a.agentName })
      }
    }

    // Get messages for these conversations. PERF-P1: added `take` cap so a
    // conversation with thousands of messages doesn't pull the entire history
    // into the list response. The inbox detail view lazy-loads older messages
    // on scroll, so the list only needs the most recent batch.
    // Fetch only the latest 5 messages per conversation for list previews/unread counts
    // (full history loads on demand via /api/omnichannel/conversations/[id]/messages).
    const MESSAGES_PER_CONV = 5;
    const allMessages = allMessageLookupIds.length > 0
      ? await db.inboxMessage.findMany({
          where: {
            conversationId: { in: allMessageLookupIds },
          },
          orderBy: { createdAt: 'desc' },
          take: Math.max(25, conversationIds.length * MESSAGES_PER_CONV),
          select: {
            id: true,
            conversationId: true,
            content: true,
            senderType: true,
            senderName: true,
            direction: true,
            status: true,
            messageType: true,
            createdAt: true,
            metadataJson: true,
          },
        })
      : []
    // Reverse to oldest→newest for display (we fetched desc for the LIMIT).
    allMessages.reverse()

    // Group messages by conversationId
    const messagesByConvId = new Map<string, typeof allMessages>()
    for (const msg of allMessages) {
      const existing = messagesByConvId.get(msg.conversationId) || []
      existing.push(msg)
      messagesByConvId.set(msg.conversationId, existing)
    }

    // Transform to the format the frontend expects
    const result = conversations.map((conv) => {
      const byConvId = messagesByConvId.get(conv.conversationId) || []
      const byDbId = messagesByConvId.get(conv.id) || []
      const seenMsgIds = new Set<string>()
      const msgs = [...byConvId, ...byDbId].filter((m) => {
        if (seenMsgIds.has(m.id)) return false
        seenMsgIds.add(m.id)
        return true
      })

      // Check if there was an auto-lead-creation system message
      const autoLeadMsg = msgs.find(m => m.senderType === 'system' && m.metadataJson?.includes('autoLeadCreated'))

      // Transform messages to the ConversationMessage format (fall back to messagesJson if InboxMessage is empty)
      let transformedMessages = msgs.map((msg) => ({
        id: msg.id,
        conversationId: conv.id, // Use the database id, not conversationId
        content: msg.content,
        sender: msg.senderType === 'system' ? 'system' as const
          : msg.senderType === 'bot' || msg.direction === 'outbound' ? 'agent' as const
          : 'customer' as const,
        senderName: msg.senderName || undefined,
        timestamp: toISOString(msg.createdAt as Date | string),
        channel: conv.channel as string,
      }))

      if (transformedMessages.length === 0 && conv.messagesJson) {
        try {
          const parsed = JSON.parse(conv.messagesJson)
          if (Array.isArray(parsed)) {
            transformedMessages = parsed
              .filter((m: any) => m && typeof (m.body ?? m.content) === 'string')
              .map((m: any, idx: number) => ({
                id: String(m.id || `${conv.id}_json_${idx}`),
                conversationId: conv.id,
                content: String(m.body ?? m.content ?? ''),
                sender: m.direction === 'outbound' ? ('agent' as const) : ('customer' as const),
                senderName: m.direction === 'outbound' ? 'Team' : conv.customerName || undefined,
                timestamp: toISOString(m.timestamp || conv.lastMessageAt || conv.createdAt),
                channel: conv.channel as string,
              }))
          }
        } catch {
          // ignore malformed messagesJson
        }
      }

      if (transformedMessages.length === 0 && conv.lastMessageBody) {
        transformedMessages = [
          {
            id: `${conv.id}_last`,
            conversationId: conv.id,
            content: conv.lastMessageBody,
            sender: conv.lastDirection === 'outbound' ? ('agent' as const) : ('customer' as const),
            senderName: conv.lastDirection === 'outbound' ? 'Team' : conv.customerName || undefined,
            timestamp: toISOString(conv.lastMessageAt || conv.createdAt),
            channel: conv.channel as string,
          },
        ]
      }

      const fallbackPreview =
        transformedMessages.length > 0
          ? transformedMessages[transformedMessages.length - 1]?.content || ''
          : '';
      const latestMsgTimestamp =
        transformedMessages.length > 0
          ? transformedMessages[transformedMessages.length - 1]?.timestamp || ''
          : '';
      const isMetaSyncedChannel = conv.channel === 'instagram' || conv.channel === 'messenger';
      const resolvedLastMessageTime =
        (isMetaSyncedChannel && latestMsgTimestamp) ||
        toISOString(conv.lastMessageAt as Date | string | null) ||
        latestMsgTimestamp ||
        toISOString(conv.createdAt as Date | string) ||
        '';
      const unreadCount = msgs.filter(
        (m) => m.direction === 'inbound' && (m.status === 'sent' || m.status === 'delivered'),
      ).length;

      return {
        id: conv.id,
        externalConversationId: conv.conversationId,
        aiPaused: conv.aiPaused,
        customerName: conv.customerName || conv.customerPhone || 'Unknown',
        customerPhone: conv.customerPhone || undefined,
        customerEmail: conv.lead?.source ? undefined : undefined,
        channel: conv.channel,
        lastMessage: conv.lastMessageBody || fallbackPreview,
        lastMessageTime: resolvedLastMessageTime,
        unreadCount,
        status: conv.status === 'completed' || conv.status === 'archived' ? 'closed' as const : conv.status as 'active' | 'closed' | 'pending',
        leadId: conv.leadId || undefined,
        lead: conv.lead ? {
          id: conv.lead.id,
          name: conv.lead.name,
          status: conv.lead.status,
          value: conv.lead.value || undefined,
          source: conv.lead.source,
          createdAt: toISOString(conv.lead.createdAt as Date | string),
        } : undefined,
        messages: transformedMessages,
        autoLeadCreated: !!autoLeadMsg,
        // Active assignee (if any) — surfaces on the conversation card icon.
        // Looked up from ConversationAssignment by conversationId string field.
        assigneeId: assignmentMap.get(conv.conversationId)?.agentId || undefined,
        assigneeName: assignmentMap.get(conv.conversationId)?.agentName || undefined,
      }
    })

    // Include Mini-Site / Web Chat PublicChatSession threads when not filtered to another channel
    const includePublicChatSessions =
      !channel || channel === 'web' || channel === 'web_chat' || channel === 'website' || channel === 'live_chat'
    const publicSessions = includePublicChatSessions && tenantId && (db as any).publicChatSession?.findMany
      ? await (db as any).publicChatSession
          .findMany({
            where: {
              tenantId,
              ...(status === 'closed'
                ? { status: 'closed' }
                : status === 'active'
                  ? { status: { in: ['active', 'claimed'] } }
                  : {}),
            },
            include: {
              messages: {
                orderBy: { createdAt: 'desc' },
                take: 5,
              },
            },
            orderBy: { updatedAt: 'desc' },
            take: 25,
          })
          .catch(() => [])
      : []

    const existingConvExtIds = new Set(result.map((r) => r.externalConversationId || r.id))
    const filteredPublicSessions = publicSessions.filter((s: any) => {
      if (existingConvExtIds.has(s.id)) return false
      if (!s.messages || s.messages.length === 0) return false
      if (search) {
        const q = search.toLowerCase()
        const hay = `${s.visitorName || ''} ${s.visitorEmail || ''} ${s.visitorPhone || ''} ${s.messages.map((m: any) => m.body ?? m.content ?? '').join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const mappedPublicSessions = filteredPublicSessions.map((session: any) => {
      const msgs = [...(session.messages || [])].reverse()
      const lastMsg = msgs[msgs.length - 1]
      return {
        id: session.id,
        externalConversationId: session.id,
        aiPaused: session.status === 'claimed',
        customerName: session.visitorName || session.visitorEmail || session.visitorPhone || `Visitor #${session.id.slice(-4)}`,
        customerPhone: session.visitorPhone || undefined,
        customerEmail: session.visitorEmail || undefined,
        channel: 'web',
        lastMessage: lastMsg?.body ?? lastMsg?.content ?? '',
        lastMessageTime:
          toISOString((lastMsg?.createdAt || session.updatedAt || session.createdAt) as Date | string) || '',
        unreadCount: lastMsg && (lastMsg.senderType === 'visitor' || lastMsg.role === 'user') ? 1 : 0,
        status: session.status === 'closed' ? ('closed' as const) : ('active' as const),
        messages: msgs.map((m: any) => ({
          id: m.id,
          conversationId: session.id,
          content: m.body ?? m.content ?? '',
          sender:
            m.senderType === 'visitor' || m.role === 'user'
              ? ('customer' as const)
              : m.senderType === 'system'
                ? ('system' as const)
                : ('agent' as const),
          senderName: m.senderType === 'admin' || m.senderType === 'agent' ? m.senderName || 'Team' : session.visitorName || undefined,
          timestamp: toISOString(m.createdAt as Date | string),
          channel: 'web',
        })),
        autoLeadCreated: false,
      }
    })

    const merged = [...result, ...mappedPublicSessions].sort((a, b) => {
      const ta = new Date(a.lastMessageTime || 0).getTime()
      const tb = new Date(b.lastMessageTime || 0).getTime()
      return tb - ta
    })

    // Return a flat array (the frontend expects Conversation[], not { conversations: [...] })
    return NextResponse.json(merged)
  } catch (error) {
    console.error('[Omnichannel] Error listing conversations:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
