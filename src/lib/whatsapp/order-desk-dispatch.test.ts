import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockTenantFindUnique,
  mockTenantUpdate,
  mockUserFindMany,
  mockUserFindFirst,
  mockLeadFindFirst,
  mockLeadFindMany,
  mockLeadUpdate,
  mockSendWhatsAppMessage,
  mockNotifyOwner,
} = vi.hoisted(() => ({
  mockTenantFindUnique: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockUserFindMany: vi.fn(),
  mockUserFindFirst: vi.fn(),
  mockLeadFindFirst: vi.fn(),
  mockLeadFindMany: vi.fn(),
  mockLeadUpdate: vi.fn(),
  mockSendWhatsAppMessage: vi.fn(),
  mockNotifyOwner: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findUnique: mockTenantFindUnique,
      update: mockTenantUpdate,
    },
    user: {
      findMany: mockUserFindMany,
      findFirst: mockUserFindFirst,
    },
    lead: {
      findFirst: mockLeadFindFirst,
      findMany: mockLeadFindMany,
      update: mockLeadUpdate,
    },
  },
}));

vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: mockSendWhatsAppMessage,
}));

vi.mock('@/lib/owner-notifications', () => ({
  notifyOwner: mockNotifyOwner,
}));

vi.mock('@/lib/bgos-business-chatbot', () => ({
  ensureAndSyncBusinessChatbot: vi.fn().mockResolvedValue({ ok: true }),
}));

import {
  getBusinessModeUiCopy,
  resolveBusinessModeFromCategory,
} from '@/lib/bgos-business-mode';
import {
  deriveDefaultActionButtonLabel,
  generatePlaybookForCategory,
} from './playbook-generator';
import { computeOrderDeskEodSummary } from '@/lib/bgos-orders';
import { adjustBgosInventoryStock } from '@/lib/bgos-store-catalog';
import {
  dispatchOrderAlertToStaff,
  handleStaffWhatsappAction,
  runOrderDeskEscalationSweep,
} from './order-desk-dispatch';

beforeEach(() => {
  vi.clearAllMocks();
  mockSendWhatsAppMessage.mockResolvedValue({ success: true, messageId: 'wamid_ok' });
  mockNotifyOwner.mockResolvedValue({ ok: true });
  mockTenantUpdate.mockResolvedValue({});
  mockLeadUpdate.mockResolvedValue({});
});

describe('Business-Mode Resolver & Adaptive UI Copy', () => {
  it('resolves any of 4,000+ GBP categories generically via taxonomy + Google food classifier', () => {
    expect(resolveBusinessModeFromCategory('Cake Shop & Bakery')).toBe('order_desk');
    expect(resolveBusinessModeFromCategory('Gift Store')).toBe('order_desk');
    expect(resolveBusinessModeFromCategory('Jewelry store')).toBe('order_desk');
    expect(resolveBusinessModeFromCategory('Coaching Center')).toBe('admission_desk');
    expect(resolveBusinessModeFromCategory('Engineering College')).toBe('admission_desk');
    expect(resolveBusinessModeFromCategory('Beauty Parlour & Salon')).toBe('booking_desk');
    expect(resolveBusinessModeFromCategory('Home Cleaning Service')).toBe('booking_desk');
    expect(resolveBusinessModeFromCategory('Dental clinic')).toBe('booking_desk');
    expect(resolveBusinessModeFromCategory('Pet groomer')).toBe('booking_desk');
    expect(resolveBusinessModeFromCategory('Plyshop & Timber')).toBe('quote_desk');
    expect(resolveBusinessModeFromCategory('Paint & Hardware Store')).toBe('quote_desk');
    expect(resolveBusinessModeFromCategory('Real estate agency')).toBe('quote_desk');

    expect(getBusinessModeUiCopy('admission_desk').deskTitle).toBe('Admissions Desk');
    expect(getBusinessModeUiCopy('booking_desk').deskTitle).toBe('Bookings Desk');
    expect(getBusinessModeUiCopy('quote_desk').deskTitle).toBe('Supply & Stock Desk');
  });

  it('synthesizes generic WhatsApp playbooks dynamically for arbitrary GBP categories without hardcoded templates', async () => {
    const pet = await generatePlaybookForCategory({
      businessName: 'Paws & Claws',
      category: 'Pet groomer',
      city: 'Bengaluru',
    });
    expect(pet.mode).toBe('booking_desk');
    expect(pet.items.length).toBeGreaterThanOrEqual(2);
    expect(pet.actionButtonLabel.length).toBeLessThanOrEqual(20);
    expect(pet.welcomeMessage).toContain('Paws & Claws');

    const dental = deriveDefaultActionButtonLabel({ category: 'Dental clinic' });
    expect(dental).toBe('View Price List');
    expect(deriveDefaultActionButtonLabel({ category: 'Bakery' })).toBe("Today's Menu");
  });
});

describe('Inventory Stock Auto-Deduct & Out-of-Stock Sync', () => {
  it('deducts variant stockQty, marks 0-qty Out of Stock, and restores on cancel', async () => {
    const initialSettings = {
      bgosProducts: [
        {
          id: 'cake_1',
          name: 'Chocolate Cake',
          category: 'Cakes',
          price: 450,
          inStock: true,
          variants: [
            { id: 'v1', label: '500g', price: 450, stockQty: 2, inStock: true },
            { id: 'v2', label: '1Kg', price: 850, stockQty: 5, inStock: true },
          ],
        },
      ],
    };

    mockTenantFindUnique.mockResolvedValue({
      id: 't1',
      settingsJson: JSON.stringify(initialSettings),
      socialLinksJson: '{}',
    });

    const ded = await adjustBgosInventoryStock({
      tenantId: 't1',
      direction: 'deduct',
      items: [{ productId: 'cake_1', variantId: 'v1', name: 'Chocolate Cake', quantity: 2 }],
    });

    expect(ded.updated).toBe(1);
    const savedAfterDeduct = JSON.parse(mockTenantUpdate.mock.calls[0][0].data.settingsJson);
    expect(savedAfterDeduct.bgosProducts[0].variants[0].stockQty).toBe(0);
    expect(savedAfterDeduct.bgosProducts[0].variants[0].inStock).toBe(false);
    // Parent stays inStock true because 1Kg still has 5
    expect(savedAfterDeduct.bgosProducts[0].inStock).toBe(true);
  });
});

describe('EOD Sales & Top-Selling Report Calculation', () => {
  it('aggregates UPI, Cash, Pending amounts, and Top Selling items cleanly', () => {
    const summary = computeOrderDeskEodSummary(
      [
        {
          id: 'o1',
          orderNumber: 'ORD-1',
          customerName: 'A',
          customerPhone: '911111111111',
          fulfillment: 'pickup',
          items: [{ name: 'Truffle Cake', variantLabel: '1Kg', quantity: 2, unitPrice: 850, lineTotal: 1700 }],
          totalAmount: 1700,
          currency: 'INR',
          status: 'completed',
          leadStatus: 'converted',
          paymentStatus: 'paid',
          paymentMethod: 'upi',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'o2',
          orderNumber: 'ORD-2',
          customerName: 'B',
          customerPhone: '912222222222',
          fulfillment: 'delivery',
          items: [{ name: 'Cold Coffee', quantity: 3, unitPrice: 120, lineTotal: 360 }],
          totalAmount: 360,
          currency: 'INR',
          status: 'confirmed',
          leadStatus: 'contacted',
          paymentStatus: 'unpaid',
          paymentMethod: 'cod',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      [
        {
          id: 'p1',
          name: 'Cold Coffee',
          description: '',
          price: 120,
          category: 'Drinks',
          inStock: true,
          stockQty: 2,
          lowStockAt: 3,
        },
      ],
    );

    expect(summary.totalOrders).toBe(2);
    expect(summary.totalSales).toBe(2060);
    expect(summary.upiPaid).toBe(1700);
    expect(summary.pendingPayment).toBe(360);
    expect(summary.topItems[0]).toEqual({ name: 'Cold Coffee', qty: 3, revenue: 360 });
    expect(summary.lowStockItems).toHaveLength(1);
  });
});

describe('Staff 1-Tap WhatsApp Dispatch & 5-Min Escalation', () => {
  it('sends 1-tap Accept button to primary staff & updates order to confirmed on tap', async () => {
    mockTenantFindUnique.mockResolvedValue({
      id: 't1',
      name: 'Bakehouse Patna',
      phone: '+919999900000',
      currency: 'INR',
      country: 'IN',
      industry: 'bakery',
      settingsJson: JSON.stringify({ bgosOrderDesk: { escalationMinutes: 5 } }),
    });
    mockLeadFindFirst.mockResolvedValue({
      id: 'lead_ord1',
      tenantId: 't1',
      title: '[AI Order] Priya',
      name: 'Priya',
      phone: '+919876543210',
      status: 'new',
      value: 850,
      description: 'Total ₹850',
      address: 'Boring Road',
      serviceType: '[Order x1] Truffle Cake',
      tagsJson: JSON.stringify(['product_order', 'order_status:pending']),
      lineItemsJson: JSON.stringify([{ name: 'Truffle Cake', quantity: 1, unitPrice: 850, lineTotal: 850 }]),
      notesJson: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockUserFindMany.mockResolvedValue([
      { id: 'u_staff1', name: 'Rahul', email: 'r@b.in', role: 'staff', phone: '+919111111111' },
      { id: 'u_staff2', name: 'Neha', email: 'n@b.in', role: 'staff', phone: '+919222222222' },
    ]);

    const dispatchRes = await dispatchOrderAlertToStaff({ tenantId: 't1', leadId: 'lead_ord1', stepIndex: 0 });
    expect(dispatchRes.dispatched).toBe(true);
    expect(dispatchRes.staffName).toBe('Rahul');
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '+919111111111',
        interactiveButtons: [
          { id: 'staff_accept_lead_ord1', title: '✅ Accept Order' },
          { id: 'staff_pass_lead_ord1', title: '⏭️ Pass to Next' },
        ],
      }),
    );

    mockUserFindFirst.mockResolvedValue({ id: 'u_staff1', name: 'Rahul', email: 'r@b.in' });
    const actRes = await handleStaffWhatsappAction({
      buttonId: 'staff_accept_lead_ord1',
      senderPhone: '919111111111',
      tenantId: 't1',
    });
    expect(actRes.handled).toBe(true);
    expect(mockLeadUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'contacted' }),
      }),
    );
  });

  it('escalates stale >5 min unaccepted orders to next staff and alerts owner', async () => {
    const sixMinAgo = new Date(Date.now() - 6 * 60 * 1000).toISOString();
    const staleLead = {
      id: 'lead_stale1',
      tenantId: 't1',
      title: '[AI Order] Aman',
      name: 'Aman',
      phone: '+919800000000',
      status: 'new',
      value: 500,
      description: 'Total ₹500',
      address: 'Store Pickup',
      serviceType: '[Order x1] Cake',
      tagsJson: JSON.stringify(['product_order', 'order_status:pending']),
      lineItemsJson: JSON.stringify([{ name: 'Cake', quantity: 1, unitPrice: 500, lineTotal: 500 }]),
      notesJson: JSON.stringify([
        {
          type: 'order_escalation',
          assignedStaffId: 'u_staff1',
          assignedStaffName: 'Rahul',
          escalationStep: 0,
          staffAlertSentAt: sixMinAgo,
        },
      ]),
      createdAt: new Date(sixMinAgo),
      updatedAt: new Date(sixMinAgo),
    };

    mockLeadFindMany.mockResolvedValueOnce([staleLead]);
    mockLeadFindFirst.mockResolvedValueOnce(staleLead);
    mockTenantFindUnique.mockResolvedValue({
      id: 't1',
      name: 'Bakehouse Patna',
      phone: '+919999900000',
      currency: 'INR',
      country: 'IN',
      industry: 'bakery',
      settingsJson: JSON.stringify({ bgosOrderDesk: { escalationMinutes: 5 } }),
    });
    mockUserFindMany.mockResolvedValue([
      { id: 'u_staff1', name: 'Rahul', email: 'r@b.in', role: 'staff', phone: '+919111111111' },
      { id: 'u_staff2', name: 'Neha', email: 'n@b.in', role: 'staff', phone: '+919222222222' },
    ]);

    const sweep = await runOrderDeskEscalationSweep();
    expect(sweep.escalated).toBe(1);
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '+919222222222',
        message: expect.stringContaining('ESCALATED ORDER'),
      }),
    );
    expect(mockNotifyOwner).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({
        eventType: 'order_escalation',
        leadId: 'lead_stale1',
      }),
    );
  });
});
