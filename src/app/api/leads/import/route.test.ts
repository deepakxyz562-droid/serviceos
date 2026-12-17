import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetAuthUser = vi.fn();
const mockFindMany = vi.fn();
const mockCreate = vi.fn();

vi.mock('@/lib/auth', () => ({
  getAuthUser: (...args: unknown[]) => mockGetAuthUser(...args),
}));

vi.mock('@/lib/db', () => ({
  db: {
    lead: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      create: (...args: unknown[]) => mockCreate(...args),
    },
  },
}));

import { POST } from './route';
import { GET as getTemplate } from './template/route';

describe('Lead Import API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: 'u1', tenantId: 't1' });
  });

  it('GET /api/leads/import/template returns downloadable CSV with Name,Phone,Email,Source,Notes header', async () => {
    const res = await getTemplate();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('leads-import-template.csv');
    const csv = await res.text();
    expect(csv.startsWith('Name,Phone,Email,Source,Notes')).toBe(true);
  });

  it('POST /api/leads/import imports new leads and skips duplicates by normalized phone/email', async () => {
    mockFindMany.mockResolvedValue([
      { phone: '+91 98765 43210', email: 'existing@example.com' },
    ]);
    mockCreate.mockResolvedValue({ id: 'lead_new' });

    const req = new NextRequest('http://localhost/api/leads/import', {
      method: 'POST',
      body: JSON.stringify({
        leads: [
          { name: 'Dup Phone', phone: '9876543210' },
          { name: 'Dup Email', phone: '+919999999999', email: 'EXISTING@example.com' },
          { name: 'Fresh Lead', phone: '+919811122333', email: 'fresh@example.com', source: 'Walk-in' },
          { name: 'Missing Contact' },
        ],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.importedCount).toBe(1);
    expect(body.skippedDuplicates).toBe(2);
    expect(body.errorCount).toBe(1);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});
