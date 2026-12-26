/**
 * Multi-Product Context System
 * ============================
 * Dispatches active application between:
 * 1. BOS (Business Operating System: POS, stock, khata, invoices, daybook) -> bos.fieseros.com
 * 2. Chatbotly (AI Conversational Forms, AI Agents, Live Inbox & Bookings) -> chatbotly.fieseros.com
 * 3. QuoteFlow (Dedicated AI Quote & Instant Invoice Platform) -> quoteflow.fieseros.com
 * 4. Marketplace (On-Demand Gig Requests, Proposals & Contractor Payouts) -> marketplace.fieseros.com
 * 5. Fieseros CRM (Field Service Contractors & Trade Management) -> fieseros.com
 */

export type ProductApp =
  | 'marketing'
  | 'customer'
  | 'pro'
  | 'business'
  | 'admin'
  | 'bgos'
  | 'bos'
  | 'chatbotly'
  | 'crm'
  | 'quoteflow'
  | 'marketplace';

export type ProductIdentity = {
  workspace?: {
    productType?: string | null;
  } | null;
  tenant?: {
    productType?: string | null;
    signupMode?: string | null;
    plan?: string | null;
  } | null;
  user?: {
    role?: string | null;
    isSuperAdmin?: boolean;
  } | null;
};

export function getWorkspaceProduct(auth?: ProductIdentity): ProductApp {
  if (auth?.user?.isSuperAdmin || ['superadmin', 'super_admin'].includes(auth?.user?.role || '')) {
    return 'admin';
  }

  const product = auth?.workspace?.productType || auth?.tenant?.productType;
  if (product === 'customer') return 'customer';
  if (product === 'pro') return 'pro';
  if (product === 'admin') return 'admin';
  if (product === 'business') return 'crm';
  if (product === 'crm') return 'crm';
  if (product === 'quoteflow') return 'quoteflow';
  if (product === 'marketplace') return 'marketplace';
  if (product === 'bos') return 'bos';
  if (product === 'bgos') return 'bgos';
  if (product === 'chatbotly' || product === 'chatboly') return 'bgos';
  if (product === 'forms' || product === 'gptform') return 'bgos';
  if (product) return 'crm'; // Explicit identity wins over legacy signup flags.

  if (
    ['standalone', 'forms_standalone'].includes(auth?.tenant?.signupMode || '') ||
    (auth?.tenant?.plan || '').startsWith('standalone') ||
    auth?.user?.role === 'standalone_user'
  ) {
    return 'bos';
  }

  return 'crm';
}

/** Host is presentation context only; authorization always uses workspace identity. */
export function productForHostname(hostname: string): ProductApp {
  const host = hostname.toLowerCase().split(':')[0];
  if (host === 'bgos.site' || host.endsWith('.bgos.site')) {
    return 'bgos';
  }
  const products: Record<string, ProductApp> = {
    'fieseros.com': 'marketing',
    'app.fieseros.com': 'customer',
    'pro.fieseros.com': 'pro',
    'business.fieseros.com': 'crm',
    'admin.fieseros.com': 'admin',
    'bgos.fieseros.com': 'bgos',
    'bgos.site': 'bgos',
    'www.bgos.site': 'bgos',
    'bgos.app': 'bgos',
    'bos.fieseros.com': 'bos',
    'chatbotly.fieseros.com': 'bgos',
    'chatboly.fieseros.com': 'bgos',
    'quoteflow.fieseros.com': 'quoteflow',
    'marketplace.fieseros.com': 'marketplace',
  };
  return products[host] || 'crm';
}

export function getAppProduct(auth?: ProductIdentity): ProductApp {
  if (auth?.user?.isSuperAdmin || ['superadmin', 'super_admin'].includes(auth?.user?.role || '')) return 'admin';
  if (typeof window !== 'undefined') {
    const qp = new URLSearchParams(window.location.search).get('product')?.toLowerCase().trim();
    if (qp === 'bgos' || qp === 'chatbotly' || qp === 'chatboly' || qp === 'forms' || qp === 'gptform') return 'bgos';
    if (qp === 'bos' || qp === 'quoteflow' || qp === 'marketplace' || qp === 'customer' || qp === 'pro' || qp === 'admin') {
      return qp as ProductApp;
    }
    const product = productForHostname(window.location.hostname);
    if (product !== 'crm') return product;
  }
  return getWorkspaceProduct(auth);
}

export function isCustomerWorkspace(auth?: ProductIdentity): boolean {
  return getAppProduct(auth) === 'customer';
}

export function isProWorkspace(auth?: ProductIdentity): boolean {
  return getAppProduct(auth) === 'pro';
}

export function isAdminWorkspace(auth?: ProductIdentity): boolean {
  return getAppProduct(auth) === 'admin';
}

export function isBusinessWorkspace(auth?: ProductIdentity): boolean {
  const p = getAppProduct(auth);
  return p === 'crm' || p === 'business';
}

export function isBosWorkspace(auth?: ProductIdentity): boolean {
  return getAppProduct(auth) === 'bos';
}

export function isBgosWorkspace(auth?: ProductIdentity): boolean {
  const p = getAppProduct(auth);
  return p === 'bgos' || p === 'chatbotly';
}

export function isChatbotlyWorkspace(auth?: ProductIdentity): boolean {
  const p = getAppProduct(auth);
  return p === 'bgos' || p === 'chatbotly';
}

export function isQuoteflowWorkspace(auth?: ProductIdentity): boolean {
  return getAppProduct(auth) === 'quoteflow';
}

export function isMarketplaceWorkspace(auth?: ProductIdentity): boolean {
  return getAppProduct(auth) === 'marketplace';
}

export function isGptFormWorkspace(auth?: ProductIdentity): boolean {
  if (auth?.workspace?.productType === 'bos') return false;
  const p = getWorkspaceProduct(auth);
  return p === 'bos' || p === 'chatbotly' || p === 'bgos';
}
