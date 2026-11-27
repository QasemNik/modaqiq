import { NextRequest, NextResponse } from 'next/server';
import {
  getServerAiConfigStatus,
  sanitizePreferredProvider,
  testServerAiConnection,
} from '@/lib/ai-provider';

export const maxDuration = 30;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

export async function GET(req: NextRequest) {
  const providerParam = req.nextUrl.searchParams.get('provider');
  const preferred = sanitizePreferredProvider(providerParam);
  const status = getServerAiConfigStatus(preferred);
  return NextResponse.json({ status }, { headers: NO_STORE_HEADERS });
}

export async function POST(req: NextRequest) {
  let providerRaw: unknown = 'auto';
  try {
    const body = (await req.json()) as { provider?: unknown };
    providerRaw = body?.provider;
  } catch {
    // Allow empty POST body (defaults to 'auto')
  }

  const preferred = sanitizePreferredProvider(providerRaw);
  const result = await testServerAiConnection(preferred);
  return NextResponse.json(result, {
    status: result.ok ? 200 : 502,
    headers: NO_STORE_HEADERS,
  });
}
