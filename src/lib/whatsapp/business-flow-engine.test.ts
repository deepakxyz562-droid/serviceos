import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockTenantFindUnique,
  mockTenantUpdate,
  mockOrderCreate,
  mockCheckAvailability,
  mockCreateAppointmentBooking,
  mockResolveCommerceConfig,
  mockEcommerceFindMany,
  mockSendWhatsAppMessage,
} = vi.hoisted(() => ({
  mockTenantFindUnique: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockOrderCreate: vi.fn(),
  mockCheckAvailability: vi.fn(),
  mockCreateAppointmentBooking: vi.fn(),
  mockResolveCommerceConfig: vi.fn(),
  mockEcommerceFindMany: vi.fn(),
  mockSendWhatsAppMessage: vi.fn(),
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
      findMany: mockEcommerceFindMany,
    },
    conversation: {
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
    },
    inboxMessage: {
      create: vi.fn().mockResolvedValue({ id: 'im_1' }),
    },
    lead: {
      update: vi.fn().mockResolvedValue({ id: 'lead_1' }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([]),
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
  sendWhatsAppMessage: mockSendWhatsAppMessage,
}));

import {
  getTenantWhatsappPlaybook,
  handleMetaCatalogOrderInbound,
  processBusinessPlaybookTurn,
  type WhatsappBusinessPlaybook,
} from './business-flow-engine';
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
    mockEcommerceFindMany.mockResolvedValue([]);
    mockSendWhatsAppMessage.mockResolvedValue({ success: true, messageId: 'wamid_1' });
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
    expect(t4.outbound[0]?.interactiveButtons?.map((b) => b.id)).toContain('flow_confirm_upi');

    // 5. Customer confirms with UPI -> creates order + returns UPI link
    const t5 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_1',
      senderPhone: '919876543210',
      senderName: 'Rohan',
      textBody: 'Pay Online / UPI',
      interactiveId: 'flow_confirm_upi',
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

  it('merges WooCommerce and Shopify products accurately in getTenantWhatsappPlaybook', async () => {
    mockTenantFindUnique.mockResolvedValue({
      name: 'Siftly Store',
      settingsJson: JSON.stringify({}),
    });
    mockEcommerceFindMany.mockResolvedValue([
      {
        id: 'ep_1',
        externalProductId: 'woo_10',
        title: 'Organic Matcha Tin',
        price: 699,
        productType: 'Beverages',
        inventoryQuantity: 12,
        imagesJson: JSON.stringify(['https://woo.example.com/matcha.jpg']),
        integration: { provider: 'woocommerce' },
      },
      {
        id: 'ep_2',
        externalProductId: 'shop_20',
        title: 'Ceramic Whisk',
        price: 499,
        productType: 'Accessories',
        inventoryQuantity: 8,
        imagesJson: JSON.stringify(['https://shop.example.com/whisk.jpg']),
        integration: { provider: 'shopify' },
      },
    ]);

    const res = await getTenantWhatsappPlaybook('tenant_woo');
    expect(res.counts.woocommerceProducts).toBe(1);
    expect(res.counts.shopifyProducts).toBe(1);
    expect(res.playbook.items[0]?.source).toBe('woocommerce');
    expect(res.playbook.items[1]?.source).toBe('shopify');
  });

  it('handles Meta native Catalog Cart order webhook and attaches hosted Razorpay Payment Link', async () => {
    mockTenantFindUnique.mockResolvedValue({
      name: 'Siftly Store',
      settingsJson: JSON.stringify({
        whatsappPlaybook: {
          enabled: true,
          industry: 'shopify',
          currencySymbol: '₹',
          items: [
            {
              id: 'sku_tea',
              name: 'Assam Tea Pack',
              price: 350,
              category: 'Tea',
              isActive: true,
              availableToday: true,
            },
          ],
        },
        paymentIntegrations: {
          razorpay: {
            enabled: true,
            keyId: 'rzp_test_key',
            keySecret: 'rzp_test_secret',
          },
        },
      }),
    });
    mockOrderCreate.mockResolvedValue({ id: 'ord_cat_991122' });

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ short_url: 'https://rzp.io/i/siftly99' }),
    }) as any;

    try {
      const res = await handleMetaCatalogOrderInbound({
        tenantId: 'tenant_rzp_store',
        conversationId: 'conv_cat_1',
        senderPhone: '919876543210',
        senderName: 'Riya',
        order: {
          catalog_id: 'cat_123',
          product_items: [
            { product_retailer_id: 'sku_tea', quantity: 2, item_price: 350, currency: 'INR' },
          ],
        },
      });

      expect(res.handled).toBe(true);
      expect(res.orderRef).toBe('ORD-991122');
      expect(mockOrderCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            total: 700,
            paymentStatus: 'UNPAID',
          }),
        }),
      );
      expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          to: '919876543210',
          message: expect.stringContaining('https://rzp.io/i/siftly99'),
        }),
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('supports Variant/Size selection, Out-of-Stock hiding, and Zone-wise Delivery Fees', async () => {
    const cakePlaybook: WhatsappBusinessPlaybook = {
      enabled: true,
      industry: 'bakery',
      businessName: 'Sweet Craft Bakery',
      currencySymbol: '₹',
      items: [
        {
          id: 'truffle_cake',
          name: 'Chocolate Truffle Cake',
          price: 450,
          category: 'Custom Cakes',
          isActive: true,
          variants: [
            { id: 'v_500g', label: '500g', price: 450, stockQty: 4, inStock: true },
            { id: 'v_1kg', label: '1 Kg', price: 850, stockQty: 2, inStock: true },
            { id: 'v_2kg', label: '2 Kg', price: 1600, stockQty: 0, inStock: false },
          ],
        },
        {
          id: 'sold_out_pastry',
          name: 'Sold Out Cupcake',
          price: 90,
          category: 'Pastries',
          isActive: true,
          stockQty: 0,
        },
      ],
    };

    const deskSettings = {
      mode: 'order_desk' as const,
      isPaused: false,
      allowNextDayPreOrder: true,
      openTime: '00:00',
      closeTime: '23:59',
      closedDays: [],
      freeDeliveryAbove: 2000,
      deliveryZones: [
        { id: 'z_boring', name: 'Boring Road', fee: 40, active: true },
        { id: 'z_kankar', name: 'Kankarbagh', fee: 60, active: true },
      ],
      escalationMinutes: 5,
      staffRoutingUserIds: [],
      modules: {
        catalogOrdering: true,
        slotBooking: false,
        inventoryStock: true,
        deliveryZones: true,
        pauseAndPreOrder: true,
        staffEscalation: true,
      },
    };

    // 1. Sold out item (stockQty: 0) is automatically hidden from catalog
    const t1 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_cake',
      senderPhone: '919876543210',
      textBody: 'Hi',
      playbookOverride: cakePlaybook,
      orderDeskOverride: deskSettings,
      simulateOnly: true,
    });
    const listIds = t1.outbound[0]?.interactiveList?.sections.flatMap((s) => s.rows).map((r) => r.id) || [];
    expect(listIds).toEqual(['flow_item_truffle_cake']);

    // 2. Selecting cake prompts available Variants ONLY (excludes 2 Kg stockQty: 0)
    const t2 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_cake',
      senderPhone: '919876543210',
      textBody: 'Chocolate Truffle Cake',
      interactiveId: 'flow_item_truffle_cake',
      currentState: t1.state,
      playbookOverride: cakePlaybook,
      orderDeskOverride: deskSettings,
      simulateOnly: true,
    });
    expect(t2.state.stage).toBe('awaiting_variant');
    const varIds = t2.outbound[0]?.interactiveButtons?.map((b) => b.id) || [];
    expect(varIds).toEqual(['flow_var_v_500g', 'flow_var_v_1kg']);

    // 3. Selecting 1 Kg variant moves to Qty with ₹850
    const t3 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_cake',
      senderPhone: '919876543210',
      textBody: '1 Kg',
      interactiveId: 'flow_var_v_1kg',
      currentState: t2.state,
      playbookOverride: cakePlaybook,
      orderDeskOverride: deskSettings,
      simulateOnly: true,
    });
    expect(t3.state.stage).toBe('awaiting_qty');
    expect(t3.outbound[0]?.message).toContain('₹850');

    // 4. Selecting Qty 1 -> Fulfillment prompt
    const t4 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_cake',
      senderPhone: '919876543210',
      textBody: 'Qty: 1',
      interactiveId: 'flow_qty_1',
      currentState: t3.state,
      playbookOverride: cakePlaybook,
      orderDeskOverride: deskSettings,
      simulateOnly: true,
    });
    expect(t4.state.stage).toBe('awaiting_fulfillment');

    // 5. Home Delivery -> prompts Delivery Zones with fees
    const t5 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_cake',
      senderPhone: '919876543210',
      textBody: 'Home Delivery',
      interactiveId: 'flow_mode_delivery',
      currentState: t4.state,
      playbookOverride: cakePlaybook,
      orderDeskOverride: deskSettings,
      simulateOnly: true,
    });
    expect(t5.state.stage).toBe('awaiting_zone');
    expect(t5.outbound[0]?.interactiveButtons?.map((b) => b.id)).toContain('flow_zone_z_kankar');

    // 6. Selecting Kankarbagh (+₹60) asks address
    const t6 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_cake',
      senderPhone: '919876543210',
      textBody: 'Kankarbagh',
      interactiveId: 'flow_zone_z_kankar',
      currentState: t5.state,
      playbookOverride: cakePlaybook,
      orderDeskOverride: deskSettings,
      simulateOnly: true,
    });
    expect(t6.state.stage).toBe('awaiting_address');
    expect(t6.state.deliveryFee).toBe(60);

    // 7. Entering address calculates total ₹850 + ₹60 = ₹910
    const t7 = await processBusinessPlaybookTurn({
      tenantId: 'tenant_cake',
      senderPhone: '919876543210',
      textBody: 'House 42, Main Road, Patna',
      currentState: t6.state,
      playbookOverride: cakePlaybook,
      orderDeskOverride: deskSettings,
      simulateOnly: true,
    });
    expect(t7.state.stage).toBe('confirming');
    expect(t7.outbound[0]?.message).toContain('₹910');
    expect(t7.outbound[0]?.message).toContain('Kankarbagh');
  });

  it('handles Paused Store blocking vs Next-Day Pre-Order banner', async () => {
    const shopPlaybook: WhatsappBusinessPlaybook = {
      enabled: true,
      industry: 'gift_store',
      businessName: 'Gift Hub',
      currencySymbol: '₹',
      items: [{ id: 'mug_1', name: 'Magic Mug', price: 349, category: 'Gifts', isActive: true }],
    };

    const pausedHard = {
      mode: 'order_desk' as const,
      isPaused: true,
      pauseReason: 'Kitchen overloaded',
      allowNextDayPreOrder: false,
      openTime: '09:00',
      closeTime: '22:00',
      closedDays: [],
      deliveryZones: [],
      escalationMinutes: 5,
      staffRoutingUserIds: [],
      modules: {
        catalogOrdering: true,
        slotBooking: false,
        inventoryStock: true,
        deliveryZones: true,
        pauseAndPreOrder: true,
        staffEscalation: true,
      },
    };

    const resHard = await processBusinessPlaybookTurn({
      tenantId: 'tenant_gift',
      senderPhone: '919876543210',
      textBody: 'Hi',
      playbookOverride: shopPlaybook,
      orderDeskOverride: pausedHard,
      simulateOnly: true,
    });
    expect(resHard.handled).toBe(true);
    expect(resHard.outbound[0]?.message).toContain('temporarily paused');

    const resPreOrder = await processBusinessPlaybookTurn({
      tenantId: 'tenant_gift',
      senderPhone: '919876543210',
      textBody: 'Hi',
      playbookOverride: shopPlaybook,
      orderDeskOverride: { ...pausedHard, allowNextDayPreOrder: true },
      simulateOnly: true,
    });
    expect(resPreOrder.handled).toBe(true);
    expect(resPreOrder.state.scheduledFor).toBe('tomorrow');
    expect(resPreOrder.outbound[0]?.message).toContain('Pre-Orders are OPEN for Tomorrow');
  });
});
