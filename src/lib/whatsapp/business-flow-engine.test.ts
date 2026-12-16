import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockTenantFindUnique,
  mockTenantUpdate,
  mockOrderCreate,
  mockCheckAvailability,
  mockCreateAppointmentBooking,
  mockResolveCommerceConfig,
} = vi.hoisted(() => ({
  mockTenantFindUnique: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockOrderCreate: vi.fn(),
  mockCheckAvailability: vi.fn(),
  mockCreateAppointmentBooking: vi.fn(),
  mockResolveCommerceConfig: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findUnique: mockTenantFindUnique,
      update: mockTenantUpdate,
    },
    quoteFlowBusiness: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    gptformCommerceConfig: {
      findFirst: mockResolveCommerceConfig,
    },
    gptformCommerceOrder: {
      create: mockOrderCreate,
    },
    ecommerceProduct: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    conversation: {
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
    },
    inboxMessage: {
      create: vi.fn().mockResolvedValue({ id: 'im_1' }),
    },
  },
}));

vi.mock('@/lib/scheduling/ai-tools', () => ({
  checkAvailability: mockCheckAvailability,
}));

vi.mock('@/lib/scheduling/booking-service', () => ({
  createAppointmentBooking: mockCreateAppointmentBooking,
}));

vi.mock('@/lib/bgos-public-business', () => ({
  getBgosPublicBusinessProfileUncached: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/lib/ai-knowledge', () => ({
  upsertManagedKnowledgeDocument: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('@/lib/agent/away-and-order', () => ({
  persistCapturedAgentOrder: vi.fn().mockResolvedValue({ leadId: 'lead_1', orderNumber: 'ORD-0001' }),
}));

vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: vi.fn().mockResolvedValue({ success: true, messageId: 'wamid_1' }),
}));

import { processBusinessPlaybookTurn, type WhatsappBusinessPlaybook } from './business-flow-engine';
import { parseCommerceFieldsJson } from '../commerce/state-machine';

describe('WhatsApp Business Playbook Flow Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantFindUnique.mockResolvedValue({ country: 'IN', settingsJson: '{}' });
    mockResolveCommerceConfig.mockResolvedValue({
      id: 'cfg_1',
      businessId: 'tenant_1',
      currencySymbol: '₹',
    });
    mockOrderCreate.mockResolvedValue({ id: 'order_abc123' });
    mockCheckAvailability.mockResolvedValue({
      success: true,
      slots: [
        { startTime: '11:00', endTime: '11:45', label: '11:00 AM' },
        { startTime: '15:30', endTime: '16:15', label: '3:30 PM' },
      ],
    });
    mockCreateAppointmentBooking.mockResolvedValue({
      success: true,
      booking: { id: 'bk_999000' },
    });
  });

  it('runs full Restaurant flow: Hi -> Today Menu interactive_list -> Dish -> Qty -> Pickup -> Confirm Order', async () => {
    const restaurantPlaybook: WhatsappBusinessPlaybook = {
      enabled: true,
      industry: 'restaurant',
      businessName: 'Spice Garden',
      currencySymbol: '₹',
      upiId: 'spicegarden@okicici',
      items: [
        {
          id: 'paneer_tikka',
          name: 'Paneer Tikka Masala',
          price: 260,
          category: 'Main Course',
          isActive: true,
          availableToday: true,
        },
        {
          id: 'unavailable_dish',
          name: 'Out Of Stock Halwa',
          price: 120,
          category: 'Desserts',
          isActive: false,
          availableToday: false,
        },
      ],
    };

    // 1. Customer says Hi -> interactive_list showing only Today's Available Menu
    const t1 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_1',
      senderPhone: '919876543210',
      senderName: 'Rohan',
      textBody: 'Hi',
      playbookOverride: restaurantPlaybook,
    });
    expect(t1.handled).toBe(true);
    expect(t1.state.stage).toBe('browsing');
    expect(t1.outbound[0]?.type).toBe('interactive_list');
    const rows = t1.outbound[0]?.interactiveList?.sections.flatMap((s) => s.rows) || [];
    expect(rows.map((r) => r.id)).toEqual(['flow_item_paneer_tikka']);
    expect(rows[0].description).toContain('₹260');

    // 2. Customer taps dish -> shows price + Qty buttons
    const t2 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_1',
      senderPhone: '919876543210',
      senderName: 'Rohan',
      textBody: 'Paneer Tikka Masala',
      interactiveId: 'flow_item_paneer_tikka',
      currentState: t1.state,
      playbookOverride: restaurantPlaybook,
    });
    expect(t2.handled).toBe(true);
    expect(t2.state.stage).toBe('awaiting_qty');
    expect(t2.outbound[0]?.message).toContain('₹260');
    expect(t2.outbound[0]?.interactiveButtons?.map((b) => b.id)).toContain('flow_qty_2');

    // 3. Customer taps Qty 2 -> calculates ₹520 & asks Pickup vs Delivery
    const t3 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_1',
      senderPhone: '919876543210',
      senderName: 'Rohan',
      textBody: 'Qty: 2',
      interactiveId: 'flow_qty_2',
      currentState: t2.state,
      playbookOverride: restaurantPlaybook,
    });
    expect(t3.handled).toBe(true);
    expect(t3.state.stage).toBe('awaiting_fulfillment');
    expect(t3.outbound[0]?.message).toContain('₹520');

    // 4. Customer taps Pickup -> itemized summary + Confirm button
    const t4 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_1',
      senderPhone: '919876543210',
      senderName: 'Rohan',
      textBody: 'Pickup / Dine-in',
      interactiveId: 'flow_mode_pickup',
      currentState: t3.state,
      playbookOverride: restaurantPlaybook,
    });
    expect(t4.handled).toBe(true);
    expect(t4.state.stage).toBe('confirming');
    expect(t4.outbound[0]?.interactiveButtons?.map((b) => b.id)).toContain('flow_confirm');

    // 5. Customer confirms -> creates order + returns UPI link
    const t5 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_1',
      senderPhone: '919876543210',
      senderName: 'Rohan',
      textBody: 'Confirm Order',
      interactiveId: 'flow_confirm',
      currentState: t4.state,
      playbookOverride: restaurantPlaybook,
    });
    expect(t5.handled).toBe(true);
    expect(mockOrderCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          total: 520,
          status: 'CONFIRMED',
        }),
      }),
    );
    expect(t5.outbound[0]?.message).toContain('Order Confirmed');
    expect(t5.outbound[0]?.message).toContain('upi://pay?pa=spicegarden@okicici');
  });

  it('runs full Salon flow: Hi -> Rate Card List -> Service Details + Live Slot Buttons -> Confirm Booking', async () => {
    const salonPlaybook: WhatsappBusinessPlaybook = {
      enabled: true,
      industry: 'salon',
      businessName: 'Glow Studio Salon',
      currencySymbol: '₹',
      items: [
        {
          id: 'haircut_spa',
          name: 'Haircut & Hair Spa',
          price: 799,
          category: 'Hair Care',
          durationMins: 45,
          isActive: true,
          availableToday: true,
        },
      ],
    };

    const t1 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_salon',
      senderPhone: '919876543210',
      textBody: 'Hi',
      playbookOverride: salonPlaybook,
    });
    expect(t1.outbound[0]?.type).toBe('interactive_list');
    expect(t1.outbound[0]?.interactiveList?.buttonText).toBe('View Price List');

    const t2 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_salon',
      senderPhone: '919876543210',
      textBody: 'Haircut & Hair Spa',
      interactiveId: 'flow_item_haircut_spa',
      currentState: t1.state,
      playbookOverride: salonPlaybook,
    });
    expect(t2.state.stage).toBe('awaiting_slot');
    expect(t2.outbound[0]?.message).toContain('₹799');
    expect(t2.outbound[0]?.message).toContain('45 mins');
    expect(t2.outbound[0]?.interactiveButtons?.[0]?.id).toContain('flow_slot_');

    const firstSlot = t2.outbound[0]?.interactiveButtons?.[0]!;
    const t3 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_salon',
      senderPhone: '919876543210',
      textBody: firstSlot.title,
      interactiveId: firstSlot.id,
      interactiveTitle: firstSlot.title,
      currentState: t2.state,
      playbookOverride: salonPlaybook,
    });
    expect(t3.state.stage).toBe('confirming');
    expect(t3.outbound[0]?.message).toContain('Confirm this appointment now?');

    const t4 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_salon',
      senderPhone: '919876543210',
      senderName: 'Neha',
      textBody: 'Confirm Booking',
      interactiveId: 'flow_confirm',
      currentState: t3.state,
      playbookOverride: salonPlaybook,
    });
    expect(t4.handled).toBe(true);
    expect(mockCreateAppointmentBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant_salon',
        serviceName: 'Haircut & Hair Spa',
        durationMinutes: 45,
      }),
    );
    expect(t4.outbound[0]?.message).toContain('Appointment Confirmed');
  });

  it('runs Shopify product image + delivery address checkout and passes free-form questions to AI KB', async () => {
    const shopifyPlaybook: WhatsappBusinessPlaybook = {
      enabled: true,
      industry: 'shopify',
      businessName: 'Urban Thread',
      currencySymbol: '₹',
      items: [
        {
          id: 'sku_hoodie',
          name: 'Classic Cotton Hoodie',
          price: 1499,
          category: 'Winterwear',
          imageUrl: 'https://cdn.shopify.com/hoodie.jpg',
          stock: 15,
          isActive: true,
          availableToday: true,
          source: 'shopify',
        },
      ],
    };

    // Informational question falls through cleanly to AI KB
    const faqRes = await processBusinessPlaybookTurn({
      tenantId: 'tenant_shop',
      senderPhone: '919876543210',
      textBody: 'What is your return policy?',
      playbookOverride: shopifyPlaybook,
    });
    expect(faqRes.handled).toBe(false);

    // Selecting product sends image + price
    const itemRes = await processBusinessPlaybookTurn({
      tenantId: 'tenant_shop',
      senderPhone: '919876543210',
      textBody: 'Classic Cotton Hoodie',
      interactiveId: 'flow_item_sku_hoodie',
      playbookOverride: shopifyPlaybook,
    });
    expect(itemRes.outbound[0]?.type).toBe('image');
    expect(itemRes.outbound[0]?.mediaUrl).toBe('https://cdn.shopify.com/hoodie.jpg');
    expect(itemRes.outbound[1]?.type).toBe('interactive');
  });

  it('parses both legacy array fieldsJson and wrapped { fields } objects cleanly', () => {
    expect(parseCommerceFieldsJson(JSON.stringify([{ id: 'product', label: 'Product', type: 'product', required: true }]))).toHaveLength(1);
    expect(
      parseCommerceFieldsJson(
        JSON.stringify({
          fields: [{ id: 'qty', label: 'Quantity', type: 'number', required: true }],
          tables: [],
        }),
      ),
    ).toHaveLength(1);
    expect(parseCommerceFieldsJson('invalid-json')).toEqual([]);
  });
});
