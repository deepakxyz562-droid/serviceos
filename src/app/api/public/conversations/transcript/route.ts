import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyConversationActionToken } from '@/lib/emails/bgos/conversation-alert';

export const runtime = 'nodejs';

function safeFilenamePart(raw: string): string {
  return (raw || 'transcript')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'transcript';
}

export async function GET(request: NextRequest) {
  const token = new URL(request.url).searchParams.get('t');
  const payload = verifyConversationActionToken(token, 'transcript');
  if (!payload) {
    return NextResponse.json(
      { error: 'Invalid or expired transcript link.' },
      { status: 400 },
    );
  }

  const lines: string[] = [];

  try {
    if (payload.channel === 'whatsapp') {
      const conv = await db.conversation.findFirst({
        where: {
          conversationId: payload.targetId,
          ...(payload.tenantId ? { tenantId: payload.tenantId } : {}),
        },
        select: {
          conversationId: true,
          customerPhone: true,
          status: true,
          createdAt: true,
          messagesJson: true,
          tenantId: true,
        },
      });

      if (!conv) {
        return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
      }

      const inboxMessages = await db.inboxMessage
        .findMany({
          where: {
            conversationId: conv.conversationId,
            tenantId: conv.tenantId,
          },
          orderBy: { createdAt: 'asc' },
          select: {
            direction: true,
            senderName: true,
            content: true,
            createdAt: true,
          },
        })
        .catch(() => []);

      lines.push('BGOS WhatsApp Conversation Transcript');
      lines.push(`Conversation ID: ${conv.conversationId}`);
      lines.push(`Customer Phone: ${conv.customerPhone || 'Unknown'}`);
      lines.push(`Status: ${conv.status}`);
      lines.push(`Started: ${conv.createdAt.toISOString()}`);
      lines.push('');
      lines.push('--- Messages ---');

      if (inboxMessages.length > 0) {
        for (const msg of inboxMessages) {
          const who = msg.direction === 'inbound' ? msg.senderName || conv.customerPhone || 'Visitor' : 'BGOS AI / Team';
          lines.push(`[${msg.createdAt.toISOString()}] ${who}: ${msg.content}`);
        }
      } else {
        try {
          const rawMsgs = JSON.parse(conv.messagesJson || '[]') as Array<{
            direction?: string;
            body?: string;
            timestamp?: string;
          }>;
          for (const msg of rawMsgs) {
            const who = msg.direction === 'inbound' ? conv.customerPhone || 'Visitor' : 'BGOS AI / Team';
            lines.push(`[${msg.timestamp || ''}] ${who}: ${msg.body || ''}`);
          }
        } catch {
          lines.push('(No messages available)');
        }
      }
    } else {
      const session = await db.publicChatSession.findFirst({
        where: {
          id: payload.targetId,
          ...(payload.tenantId ? { tenantId: payload.tenantId } : {}),
        },
        include: {
          messages: {
            orderBy: { createdAt: 'asc' },
            select: {
              senderType: true,
              senderName: true,
              body: true,
              createdAt: true,
            },
          },
        },
      });

      if (!session) {
        return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
      }

      lines.push('BGOS Chat Conversation Transcript');
      lines.push(`Session ID: ${session.id}`);
      lines.push(`Visitor: ${session.visitorName || 'Visitor'}`);
      if (session.visitorEmail) lines.push(`Email: ${session.visitorEmail}`);
      if (session.visitorPhone) lines.push(`Phone: ${session.visitorPhone}`);
      lines.push(`Status: ${session.status}`);
      lines.push(`Started: ${session.createdAt.toISOString()}`);
      lines.push('');
      lines.push('--- Messages ---');

      for (const msg of session.messages) {
        const who =
          msg.senderType === 'visitor'
            ? session.visitorName || 'Visitor'
            : msg.senderType === 'system'
              ? 'System'
              : msg.senderName || 'BGOS AI / Team';
        lines.push(`[${msg.createdAt.toISOString()}] ${who}: ${msg.body}`);
      }
    }
  } catch (err) {
    console.error('[conversations/transcript] Failed to load transcript:', err);
    return NextResponse.json({ error: 'Failed to export transcript.' }, { status: 500 });
  }

  const filename = `bgos-conversation-${safeFilenamePart(payload.targetId)}.txt`;
  return new NextResponse(`${lines.join('\n')}\n`, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
