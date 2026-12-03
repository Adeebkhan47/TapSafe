import { NextResponse } from 'next/server';
import { getLabFixture } from '@backend/services/syntheticLabFixtures.js';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const { slug } = await params;
  const fixture = getLabFixture(slug);
  if (!fixture) {
    return NextResponse.json({ error: 'Lab fixture not found' }, { status: 404 });
  }

  if (fixture.redirectTo) {
    const target = new URL(fixture.redirectTo, request.url);
    return NextResponse.redirect(target, { status: 302 });
  }

  return new NextResponse(fixture.html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}
