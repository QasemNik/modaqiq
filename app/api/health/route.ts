import { NextResponse } from 'next/server';

const HEALTH_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

export const dynamic = 'force-dynamic';

/**
 * Lightweight operational health & readiness probe for container orchestrators
 * and runtime diagnostics. Exposes only non-sensitive boolean capability flags.
 */
export async function GET() {
  const hasGeminiKey = Boolean(
    (
      process.env.GEMINI_API_KEY ??
      process.env.GOOGLE_API_KEY ??
      process.env.API_KEY ??
      ''
    ).trim()
  );

  return NextResponse.json(
    {
      status: 'ok',
      service: 'modaqiq',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      capabilities: {
        offlineRuleEngine: true,
        tanzilQuranVerification: true,
        geminiConfigured: hasGeminiKey,
        ollamaConfigured: Boolean(process.env.OLLAMA_BASE_URL?.trim()),
        pythonOcrConfigured: Boolean(process.env.PYTHON_OCR_URL?.trim()),
      },
    },
    { status: 200, headers: HEALTH_HEADERS }
  );
}
