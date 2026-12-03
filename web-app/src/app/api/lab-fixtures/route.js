import { NextResponse } from 'next/server';
import { listLabFixtures } from '@backend/services/syntheticLabFixtures.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    fixtures: listLabFixtures(),
    labOnlyNotice: 'Local synthetic fixtures are used to validate sandbox containment without exposing the host to live public malware.'
  });
}
