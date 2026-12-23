import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createHash, randomInt } from 'crypto';

/**
 * API Key Authentication
 *
 * Validates API keys sent via `x-api-key` or `Authorization: Bearer <key>`.
 * API keys are stored as SHA-256 hashes in the `ApiKey` table.
 *
 * Scopes:
 *   - forms:read / forms:write / forms:publish / forms:generate
 *   - social:read — list social accounts, posts, and media library
 *   - social:write — create/schedule/update social posts and AI drafts
 *   - social:publish — publish social posts immediately
 *   - social:analytics — read social post metrics and analytics
 */

export interface ApiKeyUser {
  userId: string;
  tenantId: string | null;
  workspaceId: string | null;
  role?: string | null;
  scopes: string[];
  apiKeyId: string;
}

/**
 * Hash a plaintext API key using SHA-256.
 */
export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}

/**
 * Generate a new API key string.
 * Format: fieseros_<random_48_chars>
 *
 * Uses crypto.randomInt for cryptographically secure, uniform base62
 * selection — Math.random is predictable and would make keys guessable.
 */
export function generateApiKey(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let key = '';
  for (let i = 0; i < 48; i++) {
    key += chars[randomInt(0, chars.length)];
  }
  return `fieseros_${key}`;
}

/**
 * Validate an API key from the request header.
 * Returns the user info if valid, null if invalid.
 *
 * Usage in API routes:
 *   const user = await validateApiKeyRequest(request);
 *   if (!user) return NextResponse.json({ error: 'Invalid API key' }, { status: 401 });
 *   if (!user.scopes.includes('forms:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
 */
export function extractApiKeyFromRequest(request: NextRequest): string | null {
  const xApiKey = request.headers.get('x-api-key')?.trim();
  if (xApiKey) return xApiKey;

  const authHeader = request.headers.get('authorization')?.trim();
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  return null;
}

export async function validateApiKeyRequest(request: NextRequest): Promise<ApiKeyUser | null> {
  const apiKey = extractApiKeyFromRequest(request);
  if (!apiKey) return null;

  try {
    const keyHash = hashApiKey(apiKey);
    const apiKeyRecord = await db.apiKey.findUnique({
      where: { keyHash },
      include: {
        user: {
          select: {
            id: true,
            tenantId: true,
            workspaceId: true,
            role: true,
          },
        },
      },
    });

    if (!apiKeyRecord) return null;

    // Update lastUsed timestamp
    await db.apiKey.update({
      where: { id: apiKeyRecord.id },
      data: { lastUsed: new Date() },
    });

    let scopes: string[] = [];
    try {
      scopes = JSON.parse(apiKeyRecord.scopes || '[]');
    } catch {
      scopes = [];
    }

    return {
      userId: apiKeyRecord.userId,
      tenantId: apiKeyRecord.user.tenantId,
      workspaceId: apiKeyRecord.user.workspaceId,
      role: apiKeyRecord.user.role ?? null,
      scopes,
      apiKeyId: apiKeyRecord.id,
    };
  } catch (error) {
    console.error('[api-key-auth] Error validating API key:', error);
    return null;
  }
}

/**
 * Check if a user has a specific scope.
 */
export function hasScope(user: ApiKeyUser, scope: string): boolean {
  return user.scopes.includes(scope) || user.scopes.includes('*');
}

/**
 * Middleware-style helper: validate API key + scope in one call.
 * Returns (null, NextResponse) if invalid, (user, null) if valid.
 */
export async function requireApiKey(request: NextRequest, requiredScope: string): Promise<[ApiKeyUser | null, NextResponse | null]> {
  const user = await validateApiKeyRequest(request);
  if (!user) {
    return [null, NextResponse.json({ error: 'Invalid or missing API key. Provide x-api-key header.' }, { status: 401 })];
  }
  if (!hasScope(user, requiredScope)) {
    return [null, NextResponse.json({ error: `Insufficient permissions. Required scope: ${requiredScope}` }, { status: 403 })];
  }
  return [user, null];
}
