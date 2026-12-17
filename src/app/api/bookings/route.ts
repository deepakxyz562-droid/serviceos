import { db } from '@/lib/db';
import { CI } from '@/lib/db-utils';
import { getAuthUser } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { notifyOwner } from '@/lib/owner-notifications';
import { createDepositInvoiceFromBooking, getInvoiceSettings } from '@/lib/invoice-automation';
import { EventBus } from '@/lib/event-bus';

// GET /api/bookings — List bookings with filters
//
// Customer sessions: scoped to the logged-in customer's own bookings
// (where.customerId = user.id). The tenantId filter is intentionally
// skipped for customers — if Customer.workspaceId is null (broken
// Customer→Workspace→Tenant chain), tenantId can't be resolved and the
// booking list would return empty. Filtering by customerId alone is both
// sufficient (privacy) and resilient (no workspace dependency).
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    // Customers don't need a tenantId — they're scoped by customerId.
    // Non-customers need either a tenantId (CRM) OR a workspaceId (standalone GPTForm).
    if (user.role !== 'customer' && !user.tenantId && !user.workspaceId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const employeeId = searchParams.get('employeeId');
    const serviceId = searchParams.get('serviceId');
    const source = searchParams.get('source');
    const dateFilter = searchParams.get('dateFilter');
    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    const search = searchParams.get('search');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '50');
    const sortBy = searchParams.get('sortBy') || 'scheduledAt';
    const sortOrder = searchParams.get('sortOrder') || 'asc';
    // PAGINATION-ARCHIVE-1: archived=true → only soft-deleted bookings.
    // Default (unset or 'false') → only active bookings (deletedAt IS NULL).
    // archived='all' → both active + archived (e.g. for dashboard aggregates).
    const archivedParam = searchParams.get('archived');
    const archivedOnly = archivedParam === 'true';
    const includeArchived = archivedParam === 'all';

    // Build where clause. Customers are scoped by customerId; admins/employees
    // are scoped by tenantId (+ optional customerId filter).
    const where: Record<string, unknown> = {};
    const andConditions: any[] = [];

    // Customers can only see their own bookings.
    // getAuthUser() already strips the `cust_` prefix, so user.id is the
    // raw Customer.id that matches Booking.customerId.
    if (user.role === 'customer') {
      where.customerId = user.id;
    } else if (user.tenantId) {
      andConditions.push({
        OR: [
          { tenantId: user.tenantId },
          { tenantId: null, workspaceId: user.workspaceId || undefined },
        ],
      });
      if (searchParams.get('customerId')) {
        where.customerId = searchParams.get('customerId');
      }
    } else if (user.workspaceId) {
      andConditions.push({
        OR: [
          { workspaceId: user.workspaceId },
          { tenantId: null, workspaceId: user.workspaceId },
        ],
      });
    }

    if (status) {
      const statuses = status.split(',');
      if (statuses.length === 1) {
        where.status = statuses[0];
      } else {
        where.status = { in: statuses };
      }
    }
    if (employeeId) where.employeeId = employeeId;
    if (serviceId) where.serviceId = serviceId;
    if (source) where.source = source;

    // PAGINATION-ARCHIVE-1: filter on deletedAt to support the Active vs
    // Archived tabs on the frontend.
    if (archivedOnly) {
      where.deletedAt = { not: null };
    } else if (!includeArchived) {
      where.deletedAt = null;
    }

    // Date range filtering (dateFilter preset or explicit dateFrom/dateTo)
    if (dateFilter && dateFilter !== 'all') {
      const now = new Date();
      const startOfDay = (d: Date) => {
        const res = new Date(d);
        res.setHours(0, 0, 0, 0);
        return res;
      };
      const endOfDay = (d: Date) => {
        const res = new Date(d);
        res.setHours(23, 59, 59, 999);
        return res;
      };

      if (dateFilter === 'today') {
        where.scheduledAt = {
          gte: startOfDay(now),
          lte: endOfDay(now),
        };
      } else if (dateFilter === 'tomorrow') {
        const tmr = new Date(now);
        tmr.setDate(tmr.getDate() + 1);
        where.scheduledAt = {
          gte: startOfDay(tmr),
          lte: endOfDay(tmr),
        };
      } else if (dateFilter === 'this_week') {
        const current = new Date(now);
        const day = current.getDay();
        const diffToMon = (day + 6) % 7;
        const monday = new Date(current);
        monday.setDate(current.getDate() - diffToMon);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        where.scheduledAt = {
          gte: startOfDay(monday),
          lte: endOfDay(sunday),
        };
      } else if (dateFilter === 'next_week') {
        const current = new Date(now);
        const day = current.getDay();
        const diffToMon = (day + 6) % 7;
        const nextMon = new Date(current);
        nextMon.setDate(current.getDate() - diffToMon + 7);
        const nextSun = new Date(nextMon);
        nextSun.setDate(nextMon.getDate() + 6);
        where.scheduledAt = {
          gte: startOfDay(nextMon),
          lte: endOfDay(nextSun),
        };
      } else if (dateFilter === 'overdue') {
        where.scheduledAt = {
          lt: now,
          not: null,
        };
        if (!where.status) {
          where.status = { notIn: ['completed', 'cancelled', 'no_show'] };
        }
      } else if (dateFilter === 'unscheduled') {
        where.scheduledAt = null;
      }
    } else if (dateFrom || dateTo) {
      const scheduledAt: Record<string, unknown> = {};
      if (dateFrom) scheduledAt.gte = new Date(dateFrom);
      if (dateTo) scheduledAt.lte = new Date(dateTo);
      where.scheduledAt = scheduledAt;
    }

    if (search) {
      andConditions.push({
        OR: [
          { title: { contains: search, ...CI } },
          { customerName: { contains: search, ...CI } },
          { customerPhone: { contains: search } },
          { customerEmail: { contains: search, ...CI } },
          { description: { contains: search, ...CI } },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const orderBy = sortBy === 'scheduledAt'
      ? [
          { scheduledAt: sortOrder === 'desc' ? 'desc' : 'asc' },
          { createdAt: 'desc' },
        ]
      : { [sortBy]: sortOrder === 'desc' ? 'desc' : 'asc' };

    const [bookings, total] = await Promise.all([
      db.booking.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          employee: {
            select: { id: true, name: true, phone: true, avatar: true },
          },
        },
      }),
      db.booking.count({ where }),
    ]);

    return NextResponse.json({
      bookings,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Error fetching bookings:', error);
    return NextResponse.json(
      { error: 'Failed to fetch bookings' },
      { status: 500 }
    );
  }
}

// POST /api/bookings — Create booking
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user || (!user.tenantId && !user.workspaceId)) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const {
      title,
      description,
      source,
      customerId,
      customerName,
      customerPhone,
      customerEmail,
      employeeId,
      serviceId,
      branchId,
      address,
      scheduledAt,
      scheduledEndTime,
      duration,
      notes,
      metadataJson,
    } = body;
    // SECURITY: workspaceId is always derived from the session, never from
    // the body (mirrors /api/customers). Prevents workspace→tenant invariant
    // breaks.
    const workspaceId = user.workspaceId;

    if (!title) {
      return NextResponse.json(
        { error: 'Title is required' },
        { status: 400 }
      );
    }

    // Customers can only create bookings for themselves
    let finalCustomerId = customerId || null;
    let finalCustomerName = customerName || null;
    let finalCustomerPhone = customerPhone || null;
    let finalCustomerEmail = customerEmail || null;
    let finalSource = source || 'manual';

    if (user.role === 'customer') {
      // Lock to the customer's own record
      const customer = await db.customer.findUnique({
        where: { id: user.id },
        select: { id: true, name: true, phone: true, email: true },
      });
      if (!customer) {
        return NextResponse.json(
          { error: 'Customer profile not found' },
          { status: 404 }
        );
      }
      finalCustomerId = customer.id;
      finalCustomerName = customer.name;
      finalCustomerPhone = customer.phone;
      finalCustomerEmail = customer.email || null;
      finalSource = 'website'; // customers always create website-source bookings
    } else if (finalCustomerId && (!finalCustomerPhone || !finalCustomerEmail || !finalCustomerName)) {
      try {
        const linkedCustomer = await db.customer.findUnique({
          where: { id: finalCustomerId },
          select: { name: true, phone: true, email: true },
        });
        if (linkedCustomer) {
          if (!finalCustomerName && linkedCustomer.name) finalCustomerName = linkedCustomer.name;
          if (!finalCustomerPhone && linkedCustomer.phone) finalCustomerPhone = linkedCustomer.phone;
          if (!finalCustomerEmail && linkedCustomer.email) finalCustomerEmail = linkedCustomer.email;
        }
      } catch {
        // Non-fatal fallback
      }
    }

    // Auto-confirm if source is manual
    const initialStatus = finalSource === 'manual' ? 'confirmed' : 'pending';

    const booking = await db.booking.create({
      data: {
        title,
        description: description || null,
        status: initialStatus,
        source: finalSource,
        customerId: finalCustomerId,
        customerName: finalCustomerName,
        customerPhone: finalCustomerPhone,
        customerEmail: finalCustomerEmail,
        employeeId: employeeId || null,
        serviceId: serviceId || null,
        branchId: branchId || null,
        address: address || null,
        scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
        scheduledEndTime: scheduledEndTime ? new Date(scheduledEndTime) : null,
        duration: duration || 60,
        notes: notes || null,
        confirmedAt: initialStatus === 'confirmed' ? new Date() : null,
        tenantId: user.tenantId || null,
        workspaceId: workspaceId || user.workspaceId || null,
        metadataJson: metadataJson || '{}',
      },
      include: {
        employee: {
          select: { id: true, name: true, phone: true, avatar: true },
        },
      },
    });

    // ─── Notify the tenant owner via Email + WhatsApp ──────────────
    if (user.tenantId) {
      try {
        const tenantRow = await db.tenant
          .findUnique({ where: { id: user.tenantId }, select: { name: true } })
          .catch(() => null);
        const bookingBrandName = tenantRow?.name?.trim() || 'Booking';
        const scheduledStr = booking.scheduledAt
          ? new Date(booking.scheduledAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
          : 'TBD';

        const waMessage = [
          '📅 *New Booking Created*',
          '',
          `*Title:* ${booking.title}`,
          `*Customer:* ${finalCustomerName || 'N/A'}`,
          finalCustomerPhone ? `*Phone:* ${finalCustomerPhone}` : '',
          finalCustomerEmail ? `*Email:* ${finalCustomerEmail}` : '',
          booking.address ? `*Address:* ${booking.address}` : '',
          `*Scheduled:* ${scheduledStr}`,
          `*Source:* ${finalSource}`,
          `*Status:* ${booking.status}`,
          booking.description ? `*Notes:* ${booking.description.slice(0, 120)}` : '',
        ].filter(Boolean).join('\n');

        const emailSubject = `📅 New Booking: ${booking.title}`;
        const emailHtml = [
          `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:24px">`,
          `<h2 style="color:#0f172a">📅 New Booking Created</h2>`,
          `<p>A new booking has been created for <strong>${bookingBrandName}</strong>. Here are the details:</p>`,
          `<table style="width:100%;border-collapse:collapse;margin:20px 0;font-size:14px">`,
          `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb;width:35%">Title</td><td style="padding:10px;border:1px solid #e5e7eb">${booking.title}</td></tr>`,
          `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb">Customer</td><td style="padding:10px;border:1px solid #e5e7eb">${finalCustomerName || 'N/A'}</td></tr>`,
          `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb">Phone</td><td style="padding:10px;border:1px solid #e5e7eb">${finalCustomerPhone ? `<a href="tel:${finalCustomerPhone}">${finalCustomerPhone}</a>` : 'Not provided'}</td></tr>`,
          `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb">Email</td><td style="padding:10px;border:1px solid #e5e7eb">${finalCustomerEmail ? `<a href="mailto:${finalCustomerEmail}">${finalCustomerEmail}</a>` : 'Not provided'}</td></tr>`,
          booking.address ? `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb">Address</td><td style="padding:10px;border:1px solid #e5e7eb">${booking.address}</td></tr>` : '',
          `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb">Scheduled</td><td style="padding:10px;border:1px solid #e5e7eb">${scheduledStr}</td></tr>`,
          `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb">Source</td><td style="padding:10px;border:1px solid #e5e7eb">${finalSource}</td></tr>`,
          `<tr><td style="padding:10px;background:#f9fafb;font-weight:600;border:1px solid #e5e7eb">Status</td><td style="padding:10px;border:1px solid #e5e7eb">${booking.status}</td></tr>`,
          `</table>`,
          `<p style="font-size:12px;color:#9ca3af">— Sent from ${bookingBrandName}</p>`,
          `</div>`,
        ].filter(Boolean).join('\n');
        const emailText = `New Booking Created\n\nTitle: ${booking.title}\nCustomer: ${finalCustomerName || 'N/A'}\nPhone: ${finalCustomerPhone || 'Not provided'}\nEmail: ${finalCustomerEmail || 'Not provided'}\n${booking.address ? `Address: ${booking.address}\n` : ''}Scheduled: ${scheduledStr}\nSource: ${finalSource}\nStatus: ${booking.status}`;

        await notifyOwner(user.tenantId, {
          eventType: 'booking.created',
          eventLabel: 'New Booking',
          whatsappMessage: waMessage,
          smsMessage: `New Booking: ${booking.title}, customer: ${finalCustomerName || 'N/A'}, scheduled: ${scheduledStr}, status: ${booking.status}.`,
          emailSubject,
          emailHtml,
          emailText,
          bookingId: booking.id,
          customerId: finalCustomerId || undefined,
          contactName: finalCustomerName,
          contactEmail: finalCustomerEmail,
          contactPhone: finalCustomerPhone,
          actorUserId: user.role === 'customer' ? null : user.id,
          actorName: user.role === 'customer' ? null : user.name,
          actorEmail: user.role === 'customer' ? null : user.email,
          actorPhone: user.role === 'customer' ? null : (user.phone || null),
          workspaceId: booking.workspaceId,
          pageUrl: request.headers.get('referer') || null,
          sourceLabel:
            finalSource === 'manual' && !request.headers.get('referer')
              ? 'manual (In-App / Mobile)'
              : finalSource,
          replyTo: finalCustomerEmail || user.email || undefined,
        });
      } catch (ownerErr) {
        console.error('[BookingsCreate] Owner notification notice:', ownerErr);
      }
    }

    // ─── Send WhatsApp confirmation to customer ────────────────────
    if (booking.status === 'confirmed' && finalCustomerPhone) {
      try {
        const { notifyCustomerBookingConfirmed } = await import('@/lib/whatsapp-notifications');
        await notifyCustomerBookingConfirmed({
          id: booking.id,
          bookingId: booking.id,
          bookingType: booking.bookingType || 'instant',
          isAppointment: true,
          title: booking.title,
          serviceName: booking.title,
          customerName: finalCustomerName,
          customerPhone: finalCustomerPhone,
          scheduledAt: booking.scheduledAt?.toISOString() || null,
          tenantId: booking.tenantId,
          customerId: finalCustomerId || undefined,
        });
      } catch (custNotifyErr) {
        console.error('[BookingsCreate] Customer WhatsApp notification failed:', custNotifyErr);
      }
    }

    // ─── Auto-create deposit invoice if setting enabled ───────────
    try {
      const invSettings = await getInvoiceSettings(user.tenantId)
      if (invSettings.createDepositOnBooking && booking.status === 'confirmed') {
        const dep = await createDepositInvoiceFromBooking(booking.id)
        if (dep.success) {
          console.log(`[BookingsCreate] Auto-created deposit invoice ${dep.number}`)
        } else if (!dep.skipped) {
          console.error(`[BookingsCreate] Deposit invoice failed: ${dep.error}`)
        }
      }
    } catch (depErr) {
      console.error('[BookingsCreate] Deposit invoice error:', depErr)
    }

    // ─── Emit booking events via EventBus (for workflow automations) ──
    try {
      await EventBus.emit('booking.created', {
        booking: { id: booking.id, title: booking.title, status: booking.status, source: booking.source, customerName: booking.customerName, customerPhone: booking.customerPhone, scheduledAt: booking.scheduledAt?.toISOString() || null },
        resourceType: 'booking', resourceId: booking.id,
        tenantId: user.tenantId,
        workspaceId: booking.workspaceId || undefined,
      }, { tenantId: user.tenantId })
      // If the booking was created already-confirmed (manual source), also emit booking.confirmed
      if (booking.status === 'confirmed') {
        await EventBus.emit('booking.confirmed', {
          booking: { id: booking.id, title: booking.title, status: booking.status, customerName: booking.customerName, customerPhone: booking.customerPhone, scheduledAt: booking.scheduledAt?.toISOString() || null },
          resourceType: 'booking', resourceId: booking.id,
          tenantId: user.tenantId,
          workspaceId: booking.workspaceId || undefined,
        }, { tenantId: user.tenantId })
      }
    } catch (evtErr) {
      console.error('[BookingsCreate] EventBus emit failed:', evtErr)
    }

    return NextResponse.json(booking, { status: 201 });
  } catch (error) {
    console.error('Error creating booking:', error);
    return NextResponse.json(
      { error: 'Failed to create booking' },
      { status: 500 }
    );
  }
}
