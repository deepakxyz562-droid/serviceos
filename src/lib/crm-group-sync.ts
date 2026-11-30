import { db } from '@/lib/db';
import { addContactToGroups } from '@/lib/contact-links';
import { normalizeEmail, normalizePhone } from '@/lib/customer-normalize';

export interface GroupSummary {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  memberCount: number;
}

function getPhoneTail(raw?: string | null): string | null {
  const digits = normalizePhone(raw);
  if (!digits || digits.length < 7) return null;
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

/**
 * Find an existing Contact in the tenant by phone tail or normalized email.
 */
export async function findMatchingContact(
  tenantId: string,
  phone?: string | null,
  email?: string | null,
): Promise<{ id: string; name: string; phone: string | null; email: string | null } | null> {
  const tail = getPhoneTail(phone);
  const cleanEmail = normalizeEmail(email);
  if (!tail && !cleanEmail) return null;

  const orClauses: Record<string, unknown>[] = [];
  if (tail) {
    orClauses.push({ phone: { contains: tail } });
  }
  if (cleanEmail) {
    orClauses.push({ email: cleanEmail });
  }

  const candidates = await db.contact
    .findMany({
      where: { tenantId, OR: orClauses },
      select: { id: true, name: true, phone: true, email: true },
      take: 10,
    })
    .catch(() => []);

  if (!candidates.length) return null;

  if (tail) {
    const byPhone = candidates.find((c) => getPhoneTail(c.phone) === tail);
    if (byPhone) return byPhone;
  }
  if (cleanEmail) {
    const byEmail = candidates.find((c) => normalizeEmail(c.email) === cleanEmail);
    if (byEmail) return byEmail;
  }

  return candidates[0] ?? null;
}

/**
 * Recalculate and persist memberCount on each specified Group.
 */
export async function syncGroupMemberCounts(groupIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  if (!uniqueIds.length) return;

  await Promise.all(
    uniqueIds.map(async (groupId) => {
      try {
        const count = await db.contactGroup.count({ where: { groupId } });
        await db.group.update({
          where: { id: groupId },
          data: { memberCount: count },
        });
      } catch {
        // Ignore individual count sync errors
      }
    }),
  );
}

/**
 * Upsert a CRM Contact from a Lead or Customer and link it to the requested Groups.
 * Uses flat queries so both Prisma and Supabase adapters behave identically.
 */
export async function syncPersonToCrmGroups(params: {
  tenantId: string;
  workspaceId?: string | null;
  name: string;
  phone?: string | null;
  email?: string | null;
  source?: string | null;
  groupIds?: string[];
  userId?: string | null;
  replaceGroups?: boolean;
}): Promise<{ contactId: string | null; groupIds: string[] }> {
  const cleanGroupIds = Array.from(
    new Set((params.groupIds || []).map((id) => String(id).trim()).filter(Boolean)),
  );
  if (!params.tenantId) {
    return { contactId: null, groupIds: [] };
  }
  if (!cleanGroupIds.length && !params.replaceGroups) {
    return { contactId: null, groupIds: [] };
  }

  // Verify requested groups belong to this tenant
  const validGroups = cleanGroupIds.length
    ? await db.group
        .findMany({
          where: { id: { in: cleanGroupIds }, tenantId: params.tenantId },
          select: { id: true },
        })
        .catch(() => [])
    : [];
  const validGroupIds = validGroups.map((g) => g.id);

  // Upsert Contact by phone / email
  let contact = await findMatchingContact(params.tenantId, params.phone, params.email);
  if (!contact) {
    if (!validGroupIds.length) {
      return { contactId: null, groupIds: [] };
    }
    const cleanName = (params.name || '').trim() || params.phone?.trim() || 'Customer';
    contact = await db.contact.create({
      data: {
        name: cleanName,
        phone: params.phone?.trim() || null,
        email: normalizeEmail(params.email),
        source: params.source || 'crm',
        status: 'active',
        marketingConsent: true,
        tenantId: params.tenantId,
        workspaceId: params.workspaceId || null,
      },
      select: { id: true, name: true, phone: true, email: true },
    });
  }

  const affectedGroupIds = new Set<string>(validGroupIds);

  if (params.replaceGroups) {
    const existingLinks = await db.contactGroup
      .findMany({
        where: { contactId: contact.id },
        select: { id: true, groupId: true },
      })
      .catch(() => []);

    const toRemove = existingLinks
      .filter((l) => !validGroupIds.includes(l.groupId))
      .map((l) => l.groupId);

    if (toRemove.length > 0) {
      for (const gid of toRemove) affectedGroupIds.add(gid);
      await db.contactGroup
        .deleteMany({
          where: { contactId: contact.id, groupId: { in: toRemove } },
        })
        .catch(() => {});
    }
  }

  if (validGroupIds.length > 0) {
    await addContactToGroups(contact.id, validGroupIds, params.userId || null);
  }

  await syncGroupMemberCounts(Array.from(affectedGroupIds));

  return { contactId: contact.id, groupIds: validGroupIds };
}

/**
 * Fetch the CRM groups a Lead/Customer belongs to (matching by phone/email on Contact).
 */
export async function getGroupsForPerson(
  tenantId: string,
  phone?: string | null,
  email?: string | null,
): Promise<GroupSummary[]> {
  const contact = await findMatchingContact(tenantId, phone, email);
  if (!contact) return [];

  const links = await db.contactGroup
    .findMany({
      where: { contactId: contact.id },
      select: { groupId: true },
    })
    .catch(() => []);

  const groupIds = Array.from(new Set(links.map((l) => l.groupId).filter(Boolean)));
  if (!groupIds.length) return [];

  const groups = await db.group
    .findMany({
      where: { id: { in: groupIds }, tenantId },
      select: { id: true, name: true, color: true, icon: true, memberCount: true },
      orderBy: { name: 'asc' },
    })
    .catch(() => []);

  return groups;
}
