import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';

const REPORT_TTL_DAYS = 30;
const REPORT_ID_RE = /^[a-f0-9]{10,16}$/i;
const MEMORY_REPORT_STORE = new Map<string, SharedBusinessReport>();

export interface SharedReportDiagnostic {
  title: string;
  badge: string;
  status: string;
  text: string;
  fixLabel?: string;
}

export interface SharedReportCompetitor {
  rank: number;
  name: string;
  rating: number | null;
  reviewCount: number;
  category?: string;
  hasWebsite?: boolean;
}

export interface SharedBusinessReport {
  id: string;
  biz: string;
  city: string;
  category?: string;
  address?: string;
  websiteUri?: string;
  score: number;
  rankText: string;
  rating: number | null;
  reviewCount: number | null;
  photoCount: number;
  hasHours: boolean;
  isLivePlacesData: boolean;
  diagnostics: SharedReportDiagnostic[];
  competitors: SharedReportCompetitor[];
  createdAt: string;
  expiresAt: string;
}

function cleanStr(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Strict allowlist sanitizer ensuring shared public report snapshots never leak
 * phone numbers, email addresses, internal IDs, or private workspace notes.
 */
export function sanitizePublicAuditReportInput(
  raw: Record<string, unknown>,
  nowMs = Date.now(),
): SharedBusinessReport | null {
  const biz = cleanStr(raw.biz, 100);
  if (!biz) return null;

  const id = randomBytes(6).toString('hex');
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + REPORT_TTL_DAYS * 86_400_000).toISOString();

  const rawWebsite = cleanStr(raw.websiteUri, 200);
  const websiteUri =
    rawWebsite && (rawWebsite.startsWith('https://') || rawWebsite.startsWith('http://'))
      ? rawWebsite
      : undefined;

  const rawDiagnostics = Array.isArray(raw.diagnostics) ? raw.diagnostics : [];
  const diagnostics: SharedReportDiagnostic[] = rawDiagnostics
    .slice(0, 8)
    .map((d) => {
      const item = (d || {}) as Record<string, unknown>;
      return {
        title: cleanStr(item.title, 80),
        badge: cleanStr(item.badge, 32),
        status: cleanStr(item.status, 24),
        text: cleanStr(item.text, 280),
        fixLabel: cleanStr(item.fixLabel, 60) || undefined,
      };
    })
    .filter((d) => d.title && d.text);

  const rawCompetitors = Array.isArray(raw.competitors) ? raw.competitors : [];
  const competitors: SharedReportCompetitor[] = rawCompetitors
    .slice(0, 8)
    .map((c, idx) => {
      const comp = (c || {}) as Record<string, unknown>;
      const rVal = Number(comp.rating);
      return {
        rank: Number(comp.rank) || idx + 1,
        name: cleanStr(comp.name, 90),
        rating: Number.isFinite(rVal) && rVal >= 1 && rVal <= 5 ? Number(rVal.toFixed(1)) : null,
        reviewCount: Math.max(0, Math.round(Number(comp.reviewCount) || 0)),
        category: cleanStr(comp.category, 60) || undefined,
        hasWebsite: typeof comp.hasWebsite === 'boolean' ? comp.hasWebsite : undefined,
      };
    })
    .filter((c) => Boolean(c.name));

  const scoreRaw = Number(raw.score ?? 0);
  const ratingRaw = raw.rating === null || raw.rating === undefined ? null : Number(raw.rating);
  const revRaw = raw.reviewCount === null || raw.reviewCount === undefined ? null : Number(raw.reviewCount);

  return {
    id,
    biz,
    city: cleanStr(raw.city, 60) || 'Local Area',
    category: cleanStr(raw.category, 80) || undefined,
    address: cleanStr(raw.address, 140) || undefined,
    websiteUri,
    score: Number.isFinite(scoreRaw) ? Math.min(100, Math.max(0, Math.round(scoreRaw))) : 0,
    rankText: cleanStr(raw.rankText, 80) || 'Audit Snapshot',
    rating: ratingRaw !== null && Number.isFinite(ratingRaw) ? Number(ratingRaw.toFixed(1)) : null,
    reviewCount: revRaw !== null && Number.isFinite(revRaw) ? Math.max(0, Math.round(revRaw)) : null,
    photoCount: Math.max(0, Math.round(Number(raw.photoCount) || 0)),
    hasHours: Boolean(raw.hasHours),
    isLivePlacesData: Boolean(raw.isLivePlacesData),
    diagnostics,
    competitors,
    createdAt,
    expiresAt,
  };
}

export function isValidReportId(id: string): boolean {
  return REPORT_ID_RE.test((id || '').trim());
}

export function isReportExpired(report: SharedBusinessReport, nowMs = Date.now()): boolean {
  const exp = Date.parse(report.expiresAt);
  return !Number.isFinite(exp) || exp <= nowMs;
}

export async function saveSharedBusinessReport(report: SharedBusinessReport): Promise<void> {
  MEMORY_REPORT_STORE.set(report.id, report);
  try {
    await db.analyticsSnapshot.create({
      data: {
        date: report.createdAt.slice(0, 10),
        metric: `bgos_seo:shared_report:${report.id}`,
        value: report.score,
        tenantId: 'bgos_marketing',
        dimensionsJson: JSON.stringify(report),
      },
    });
  } catch (err) {
    console.warn('[bgos/public-report] DB store fallback to memory:', err);
  }
}

export async function loadSharedBusinessReport(
  id: string,
): Promise<{ status: 'ok'; report: SharedBusinessReport } | { status: 'not_found' } | { status: 'expired' }> {
  if (!isValidReportId(id)) {
    return { status: 'not_found' };
  }

  let report = MEMORY_REPORT_STORE.get(id) || null;
  if (!report) {
    try {
      const row = await db.analyticsSnapshot.findFirst({
        where: {
          metric: `bgos_seo:shared_report:${id}`,
          tenantId: 'bgos_marketing',
        },
        select: { dimensionsJson: true },
      });
      if (row?.dimensionsJson) {
        report = JSON.parse(row.dimensionsJson) as SharedBusinessReport;
      }
    } catch {
      report = null;
    }
  }

  if (!report) return { status: 'not_found' };
  if (isReportExpired(report)) return { status: 'expired' };
  return { status: 'ok', report };
}
