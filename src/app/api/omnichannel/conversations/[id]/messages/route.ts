import { canUseInbox, canAccessConversation } from '@/lib/conversation-access'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getAuthUser } from '@/lib/auth'
import { toISOString } from '@/lib/utils'

// GET /api/omnichannel/conversations/[id]/messages - Load messages for a conversation
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser()
    if (!canUseInbox(authUser)) return NextResponse.json({ error: 'Operator authentication required' }, { status: authUser ? 403 : 401 })
    const { id } = await params
    const tenantId = authUser?.tenantId || null

    // Find the conversation by database id
    const conversation = await db.conversation.findUnique({
      where: { id },
    })

    if (!conversation) {
      const publicSession = await db.publicChatSession
        .findFirst({
          where: { id, ...(tenantId ? { tenantId } : {}) },
        })
        .catch(() => null)
      if (!publicSession) {
        return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
      }
      const sessionMsgs = await db.publicChatMessage.findMany({
        where: { sessionId: publicSession.id },
        orderBy: { createdAt: 'asc' },
      })
      return NextResponse.json(
        sessionMsgs.map((msg: any) => ({
          id: msg.id,
          conversationId: publicSession.id,
          content: msg.body ?? msg.content ?? '',
          sender:
            msg.senderType === 'visitor' || msg.role === 'user'
              ? ('customer' as const)
              : msg.senderType === 'system'
                ? ('system' as const)
                : ('agent' as const),
          senderName: msg.senderType === 'admin' || msg.senderType === 'agent' ? msg.senderName || 'Team' : publicSession.visitorName || undefined,
          timestamp: toISOString(msg.createdAt as Date | string),
          channel: 'web',
        })),
      )
    }

    // Tenant scope check
    if (!canAccessConversation(authUser, conversation)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // Load all messages for this conversation from InboxMessage table
    // (parent Conversation access was already verified via canAccessConversation)
    const messages = await db.inboxMessage.findMany({
      where: {
        conversationId: { in: [conversation.conversationId, conversation.id] },
      },
      orderBy: { createdAt: 'asc' },
    })

    // Transform to the frontend's ConversationMessage format
    let transformed = messages.map((msg) => ({
      id: msg.id,
      conversationId: conversation.id,
      content: msg.content,
      sender: msg.senderType === 'system' ? 'system' as const
        : msg.senderType === 'bot' || msg.direction === 'outbound' ? 'agent' as const
        : 'customer' as const,
      senderName: msg.senderName || undefined,
      timestamp: toISOString(msg.createdAt as Date | string),
      channel: conversation.channel,
    }))

    if (transformed.length === 0 && conversation.messagesJson) {
      try {
        const parsed = JSON.parse(conversation.messagesJson)
        if (Array.isArray(parsed)) {
          transformed = parsed
            .filter((m: any) => m && typeof m.body === 'string')
            .map((m: any, idx: number) => ({
              id: String(m.id || `${conversation.id}_json_${idx}`),
              conversationId: conversation.id,
              content: String(m.body || m.content || ''),
              sender: m.direction === 'outbound' ? ('agent' as const) : ('customer' as const),
              senderName: m.direction === 'outbound' ? 'Team' : conversation.customerName || undefined,
              timestamp: toISOString(m.timestamp || conversation.lastMessageAt || conversation.createdAt),
              channel: conversation.channel,
            }))
        }
      } catch {
        // ignore malformed messagesJson
      }
    }

    if (transformed.length === 0 && conversation.lastMessageBody) {
      transformed = [
        {
          id: `${conversation.id}_last`,
          conversationId: conversation.id,
          content: conversation.lastMessageBody,
          sender: conversation.lastDirection === 'outbound' ? ('agent' as const) : ('customer' as const),
          senderName: conversation.lastDirection === 'outbound' ? 'Team' : conversation.customerName || undefined,
          timestamp: toISOString(conversation.lastMessageAt || conversation.createdAt),
          channel: conversation.channel,
        },
      ]
    }

    return NextResponse.json(transformed)
  } catch (error) {
    console.error('[Omnichannel] Error loading messages:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/omnichannel/conversations/[id]/messages - Send a new message (outbound)
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser()
    if (!canUseInbox(authUser)) return NextResponse.json({ error: 'Operator authentication required' }, { status: authUser ? 403 : 401 })
    const { id } = await params
    const tenantId = authUser?.tenantId || null
    const workspaceId = authUser?.workspaceId || null

    const body = await request.json()
    const { content } = body

    if (typeof content !== 'string' || !content.trim() || content.length > 10000) {
      return NextResponse.json({ error: 'content is required' }, { status: 400 })
    }

    // This endpoint delivers to customers. Never accept private-note intent,
    // including legacy mobile clients that encode it in the message body.
    if (/^\s*\[INTERNAL NOTE\]/i.test(content) || body.mode === 'note' ||
        body.messageType === 'note' || body.isInternal === true || body.isPrivate === true) {
      return NextResponse.json({ error: 'Private notes cannot be sent through the customer message endpoint.' }, { status: 400 })
    }

    // Find the conversation by database id
    const conversation = await db.conversation.findUnique({
      where: { id },
    })

    if (!conversation) {
      const publicSession = await db.publicChatSession
        .findFirst({
          where: { id, ...(tenantId ? { tenantId } : {}) },
        })
        .catch(() => null)
      if (!publicSession) {
        return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
      }
      const created = await db.publicChatMessage.create({
        data: {
          sessionId: publicSession.id,
          senderType: 'admin',
          senderId: authUser?.id || null,
          senderName: authUser?.name || 'Team',
          body: content.trim(),
        },
      })
      await db.publicChatSession
        .update({
          where: { id: publicSession.id },
          data: { status: 'claimed', lastMessageAt: new Date(), updatedAt: new Date() },
        })
        .catch(() => {})
      return NextResponse.json({
        id: created.id,
        conversationId: publicSession.id,
        content: (created as any).body ?? (created as any).content ?? content.trim(),
        sender: 'agent',
        senderName: authUser?.name || 'Agent',
        timestamp: toISOString(created.createdAt as Date | string),
        channel: 'web',
      })
    }

    // Tenant scope check
    if (!canAccessConversation(authUser, conversation)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const mediaUrl = body.mediaUrl || (Array.isArray(body.mediaUrls) ? body.mediaUrls[0] : null) || null;
    const mediaCaption = body.mediaCaption || null;
    const messageType = mediaUrl ? (/\.(png|jpe?g|webp|gif)$/i.test(mediaUrl) ? 'image' : 'document') : 'text';

    // Create the outbound InboxMessage
    const message = await db.inboxMessage.create({
      data: {
        conversationId: conversation.conversationId,
        senderType: 'agent',
        senderId: authUser?.id || null,
        senderName: authUser?.name || 'Agent',
        content: content.trim(),
        messageType,
        mediaUrl,
        mediaCaption,
        direction: 'outbound',
        status: 'sent',
        metadataJson: JSON.stringify({ sentBy: 'agent', agentId: authUser?.id, mediaUrl }),
        tenantId,
        workspaceId,
      },
    })

    // Update the conversation's last message info
    await db.conversation.update({
      where: { id: conversation.id },
      data: {
        aiPaused: true,
        tookOverById: authUser.id,
        tookOverAt: new Date(),
        lastMessageBody: content.trim(),
        lastDirection: 'outbound',
        lastMessageAt: new Date(),
      },
    })

    // ── Dispatch the reply via the appropriate channel ──────────────────────
    // The message is saved to the DB (above); now actually deliver it to the
    // customer's phone/email. Best-effort: if dispatch fails, the message is
    // still saved (the agent can retry from the UI). We log failures but don't
    // roll back the InboxMessage — the agent's intent is preserved.
    //
    // InboxMessage model has no `deliveredAt` field, so we use the existing
    // `status` column ('sent' → 'delivered' | 'failed') and append delivery
    // details to `metadataJson`.
    const messageBody = content.trim()
    const channel = conversation.channel
    const dispatchMeta: Record<string, unknown> = { sentBy: 'agent', agentId: authUser?.id }

    // Channels with no external send-back capability — in-app only.
    const IN_APP_CHANNELS = new Set(['website', 'live_chat', 'livechat', 'manual'])
    // Channels that have no outbound dispatcher wired up yet (only ingest).
    const UNSUPPORTED_OUTBOUND = new Set(['google_ads', 'justdial', 'phone'])

    try {
      if (IN_APP_CHANNELS.has(channel) || conversation.conversationId.startsWith('live_chat_')) {
        // Mirror outbound reply back to PublicChatMessage so visitor widgets receive owner replies
        const { mirrorInboxReplyToLiveChat } = await import('@/lib/live-chat-bridge')
        const mirrored = await mirrorInboxReplyToLiveChat({
          conversationId: conversation.conversationId,
          senderType: 'admin',
          senderId: authUser?.id || null,
          senderName: authUser?.name || 'Business Owner',
          body: messageBody,
        }).catch(() => null)

        dispatchMeta.dispatch = {
          channel,
          status: 'delivered',
          reason: 'in_app_live_chat',
          mirroredSessionId: mirrored?.sessionId || null,
          mirroredMessageId: mirrored?.messageId || null,
        }
        await db.inboxMessage.update({
          where: { id: message.id },
          data: { status: 'delivered', metadataJson: JSON.stringify(dispatchMeta) },
        })
      } else if (UNSUPPORTED_OUTBOUND.has(channel)) {
        console.warn(`[omnichannel/reply] No outbound dispatcher for channel "${channel}" — message ${message.id} saved but not delivered.`)
        dispatchMeta.dispatch = { channel, status: 'skipped', reason: `no outbound dispatcher for ${channel}` }
        await db.inboxMessage.update({
          where: { id: message.id },
          data: { metadataJson: JSON.stringify(dispatchMeta) },
        }).catch(() => {})
      } else {
        // Resolve destination contact (Customer row or direct phone saved on Conversation)
        const customer = conversation.customerId
          ? await db.customer.findUnique({ where: { id: conversation.customerId } })
          : null
        const destinationPhone = customer?.phone || conversation.customerPhone || null

        if (channel === 'whatsapp') {
          if (!destinationPhone) {
            console.warn(`[omnichannel/reply] Conversation ${conversation.id} has no customer phone — WhatsApp reply skipped (msg ${message.id}).`)
            dispatchMeta.dispatch = { channel, status: 'skipped', reason: 'customer has no phone' }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: { metadataJson: JSON.stringify(dispatchMeta) },
            }).catch(() => {})
          } else {
            const { sendWhatsAppMessage } = await import('@/lib/whatsapp-send')
            const waType = mediaUrl ? (messageType === 'image' ? 'image' : 'document') : 'text'
            const result = await sendWhatsAppMessage({
              tenantId: conversation.tenantId || tenantId || undefined,
              to: destinationPhone,
              message: messageBody,
              type: waType,
              mediaUrl: mediaUrl || undefined,
              mediaFilename: typeof body.mediaFilename === 'string' ? body.mediaFilename : undefined,
            })
            dispatchMeta.dispatch = {
              channel,
              status: result.success ? 'delivered' : 'failed',
              providerMessageId: result.messageId,
              simulated: result.simulated,
              credentialUsed: result.credentialUsed,
              error: result.error,
            }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: {
                status: result.success ? 'delivered' : 'failed',
                externalId: result.messageId || null,
                metadataJson: JSON.stringify(dispatchMeta),
              },
            })
            if (!result.success) {
              console.error(`[omnichannel/reply] WhatsApp dispatch failed (msg ${message.id} saved): ${result.error}`)
            }
          }
        } else if (channel === 'instagram' || channel === 'messenger' || channel === 'facebook') {
          const recipientId = conversation.customerWhatsappId || conversation.customerPhone || null
          if (!recipientId || !conversation.tenantId) {
            dispatchMeta.dispatch = { channel, status: 'skipped', reason: 'missing recipientId or tenantId' }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: { metadataJson: JSON.stringify(dispatchMeta) },
            }).catch(() => {})
          } else {
            const { sendMetaDmReply } = await import('@/lib/meta/meta-inbox-bridge')
            const metaRes = await sendMetaDmReply({
              tenantId: conversation.tenantId,
              channel,
              recipientId,
              messageText: messageBody,
            })
            dispatchMeta.dispatch = {
              channel,
              status: metaRes.ok ? 'delivered' : 'failed',
              providerMessageId: metaRes.messageId,
              error: metaRes.error,
            }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: {
                status: metaRes.ok ? 'delivered' : 'failed',
                externalId: metaRes.messageId || null,
                metadataJson: JSON.stringify(dispatchMeta),
              },
            }).catch(() => {})
          }
        } else if (channel === 'sms') {
          if (!destinationPhone) {
            console.warn(`[omnichannel/reply] Conversation ${conversation.id} has no customer phone — SMS reply skipped (msg ${message.id}).`)
            dispatchMeta.dispatch = { channel, status: 'skipped', reason: 'customer has no phone' }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: { metadataJson: JSON.stringify(dispatchMeta) },
            }).catch(() => {})
          } else {
            const { sendSmsMessage } = await import('@/lib/sms-send')
            const result = await sendSmsMessage({
              tenantId: conversation.tenantId || tenantId || undefined,
              to: destinationPhone,
              message: messageBody,
            })
            dispatchMeta.dispatch = {
              channel,
              status: result.success ? 'delivered' : 'failed',
              providerMessageId: result.messageId,
              simulated: result.simulated,
              credentialUsed: result.credentialUsed,
              provider: result.provider,
              error: result.error,
            }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: {
                status: result.success ? 'delivered' : 'failed',
                externalId: result.messageId || null,
                metadataJson: JSON.stringify(dispatchMeta),
              },
            })
            if (!result.success) {
              console.error(`[omnichannel/reply] SMS dispatch failed (msg ${message.id} saved): ${result.error}`)
            }
          }
        } else if (channel === 'email') {
          if (!customer.email) {
            console.warn(`[omnichannel/reply] Customer ${customer.id} has no email — Email reply skipped (msg ${message.id}).`)
            dispatchMeta.dispatch = { channel, status: 'skipped', reason: 'customer has no email' }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: { metadataJson: JSON.stringify(dispatchMeta) },
            }).catch(() => {})
          } else {
            const { sendEmail } = await import('@/lib/email-send')
            // Conversation has no `subject` field — use a generic subject.
            const subject = `Re: Your inquiry`
            const result = await sendEmail({
              tenantId: conversation.tenantId || tenantId || undefined,
              to: customer.email,
              subject,
              text: messageBody,
              usageType: 'transactional',
            })
            dispatchMeta.dispatch = {
              channel,
              status: result.success ? 'delivered' : 'failed',
              providerMessageId: result.messageId,
              simulated: result.simulated,
              providerUsed: result.providerUsed,
              error: result.error,
              emailSubject: subject,
            }
            await db.inboxMessage.update({
              where: { id: message.id },
              data: {
                status: result.success ? 'delivered' : 'failed',
                externalId: result.messageId || null,
                metadataJson: JSON.stringify(dispatchMeta),
              },
            })
            if (!result.success) {
              console.error(`[omnichannel/reply] Email dispatch failed (msg ${message.id} saved): ${result.error}`)
            }
          }
        } else {
          console.warn(`[omnichannel/reply] Unknown channel "${channel}" — message ${message.id} saved but not delivered.`)
          dispatchMeta.dispatch = { channel, status: 'skipped', reason: 'unknown channel' }
          await db.inboxMessage.update({
            where: { id: message.id },
            data: { metadataJson: JSON.stringify(dispatchMeta) },
          }).catch(() => {})
        }
      }
    } catch (dispatchErr) {
      // Dispatch threw unexpectedly — log it but don't fail the request.
      // The InboxMessage is already saved; mark it failed for visibility.
      console.error('[omnichannel/reply] Dispatch threw (message still saved):', dispatchErr)
      dispatchMeta.dispatch = {
        channel,
        status: 'failed',
        error: dispatchErr instanceof Error ? dispatchErr.message : String(dispatchErr),
      }
      await db.inboxMessage.update({
        where: { id: message.id },
        data: {
          status: 'failed',
          metadataJson: JSON.stringify(dispatchMeta),
        },
      }).catch(() => {}) // don't let the error-update fail the request
    }

    return NextResponse.json({
      id: message.id,
      conversationId: conversation.id,
      content: message.content,
      sender: 'agent' as const,
      senderName: message.senderName || undefined,
      timestamp: toISOString(message.createdAt as Date | string),
      channel: conversation.channel,
      messageType: message.messageType,
      mediaUrl: message.mediaUrl || undefined,
      delivery: dispatchMeta.dispatch,
    }, { status: 201 })
  } catch (error) {
    console.error('[Omnichannel] Error sending message:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
