import { NextResponse } from 'next/server';
import {
  destroySandboxSession,
  getSandboxSession,
  runSandboxAction
} from '@backend/services/sandboxManager.js';

export const dynamic = 'force-dynamic';

export async function GET(_request, { params }) {
  const { id } = await params;
  const session = getSandboxSession(id);
  if (!session) {
    return NextResponse.json({ error: 'Sandbox session not found' }, { status: 404 });
  }
  return NextResponse.json({ session });
}

export async function POST(request, { params }) {
  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { action } = body || {};
  if (!action) {
    return NextResponse.json({ error: 'action is required' }, { status: 400 });
  }

  const res = await runSandboxAction(id, action);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 400 });
  }
  return NextResponse.json({ session: res.session });
}

export async function DELETE(_request, { params }) {
  const { id } = await params;
  const session = await destroySandboxSession(id, 'Session destroyed by user');
  if (!session) {
    return NextResponse.json({ error: 'Sandbox session not found' }, { status: 404 });
  }
  return NextResponse.json({ session });
}
