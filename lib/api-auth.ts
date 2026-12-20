import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

const AUTH_ERROR_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

function safeEqualTokens(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Optional shared-secret bearer guard for public deployments.
 * - When `MODAQIQ_API_TOKEN` is unset/empty (default local & Portable Bundle mode),
 *   requests proceed without extra configuration.
 * - When `MODAQIQ_API_TOKEN` is configured, callers must send either
 *   `Authorization: Bearer <token>` or `x-api-key: <token>`.
 */
export function checkOptionalApiAuth(req: NextRequest): NextResponse | null {
  const configuredToken = (process.env.MODAQIQ_API_TOKEN || '').trim();
  if (!configuredToken) {
    return null;
  }

  const authHeader = (req.headers.get('authorization') || '').trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const providedToken = (
    bearerMatch?.[1] ||
    req.headers.get('x-api-key') ||
    ''
  ).trim();

  if (!providedToken || !safeEqualTokens(providedToken, configuredToken)) {
    return NextResponse.json(
      {
        error:
          'الوصول غير مصرّح به (401): هذا الخادم محمي برمز وصول (MODAQIQ_API_TOKEN). يُرجى إرسال رمز صالح عبر ترويسة Authorization: Bearer.',
      },
      { status: 401, headers: AUTH_ERROR_HEADERS }
    );
  }

  return null;
}
