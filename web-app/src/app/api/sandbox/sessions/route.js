import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createSandboxSession, getSandboxCapabilities } from '@backend/services/sandboxManager.js';
import { listLabFixtures } from '@backend/services/syntheticLabFixtures.js';

export const dynamic = 'force-dynamic';

function getClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || '127.0.0.1';
}

export async function GET() {
  return NextResponse.json({
    capabilities: getSandboxCapabilities(),
    fixtures: listLabFixtures()
  });
}

export async function POST(request) {
  const clientIp = getClientIp(request);
  const limit = checkRateLimit(`sandbox_create_${clientIp}`, 20, 60000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many sandbox session requests. Please wait before launching another worker.' },
      { status: 429 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const { fixtureSlug, targetUrl } = body || {};
  const origin = new URL(request.url).origin;

  const result = await createSandboxSession({
    fixtureSlug,
    targetUrl,
    labOrigin: origin
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, session: result.session || null },
      { status: result.status || 400 }
    );
  }

  return NextResponse.json({ session: result.session }, { status: 201 });
}
