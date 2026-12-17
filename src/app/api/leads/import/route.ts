import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

interface ImportLeadInput {
  name?: string;
  phone?: string;
  email?: string;
  source?: string;
  notes?: string;
  status?: string;
}

function normalizePhoneDigits(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeEmail(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

/**
 * POST /api/leads/import
 * Imports up to 200 leads in a batch, deduplicating against existing tenant leads by phone/email.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      leads?: ImportLeadInput[];
    };
    const rawLeads = Array.isArray(body.leads) ? body.leads : [];
    if (rawLeads.length === 0) {
      return NextResponse.json(
        { error: 'Provide at least one lead to import.' },
        { status: 400 },
      );
    }
    if (rawLeads.length > 200) {
      return NextResponse.json(
        { error: 'Maximum 200 leads per import batch.' },
        { status: 400 },
      );
    }

    const tenantId = user.tenantId;
    const existingLeads = await db.lead
      .findMany({
        where: { tenantId, deletedAt: null },
        select: { phone: true, email: true },
        take: 2000,
      })
      .catch(() => []);

    const knownPhones = new Set<string>();
    const knownEmails = new Set<string>();
    for (const row of existingLeads) {
      const p = normalizePhoneDigits(row.phone);
      if (p) knownPhones.add(p);
      const e = normalizeEmail(row.email);
      if (e) knownEmails.add(e);
    }

    let importedCount = 0;
    let skippedDuplicates = 0;
    const errors: Array<{ row: number; error: string }> = [];

    for (let i = 0; i < rawLeads.length; i++) {
      const item = rawLeads[i] || {};
      const name = String(item.name || '').trim();
      const phone = String(item.phone || '').trim();
      const email = normalizeEmail(item.email);
      const source = String(item.source || 'import').trim() || 'import';
      const notes = String(item.notes || '').trim();

      if (!name && !phone && !email) {
        errors.push({ row: i + 1, error: 'Row is empty.' });
        continue;
      }
      if (!phone && !email) {
        errors.push({ row: i + 1, error: 'Phone or email is required.' });
        continue;
      }

      const normPhone = normalizePhoneDigits(phone);
      if ((normPhone && knownPhones.has(normPhone)) || (email && knownEmails.has(email))) {
        skippedDuplicates++;
        continue;
      }

      try {
        await db.lead.create({
          data: {
            tenantId,
            name: name || phone || email,
            phone: phone || email,
            email: email || null,
            source,
            status: 'new',
            priority: 'medium',
            value: 0,
            description: notes || null,
            notesJson: notes
              ? JSON.stringify([{ text: notes, createdAt: new Date().toISOString() }])
              : '[]',
            tagsJson: '[]',
            lineItemsJson: '[]',
            imagesJson: '[]',
            assessmentImagesJson: '[]',
          },
        });
        importedCount++;
        if (normPhone) knownPhones.add(normPhone);
        if (email) knownEmails.add(email);
      } catch (err) {
        errors.push({
          row: i + 1,
          error: err instanceof Error ? err.message : 'Failed to create lead',
        });
      }
    }

    return NextResponse.json({
      success: true,
      importedCount,
      skippedDuplicates,
      errorCount: errors.length,
      errors: errors.slice(0, 10),
      message: `Imported ${importedCount} lead${importedCount === 1 ? '' : 's'}${skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicate${skippedDuplicates === 1 ? '' : 's'} skipped)` : ''}.`,
    });
  } catch (error) {
    console.error('[POST /api/leads/import] Error:', error);
    return NextResponse.json({ error: 'Failed to import leads' }, { status: 500 });
  }
}
