import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

function constantTimeEqual(left: string, right: string) {
  const leftBytes = Buffer.from(left, 'utf8');
  const rightBytes = Buffer.from(right, 'utf8');
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export async function GET(request: Request) {
  const verifyToken = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim() || '';
  if (!verifyToken) return new Response('Webhook verification is not configured.', { status: 503 });

  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode') || '';
  const receivedToken = url.searchParams.get('hub.verify_token') || '';
  const challenge = url.searchParams.get('hub.challenge') || '';
  if (mode !== 'subscribe' || !challenge || !constantTimeEqual(verifyToken, receivedToken)) {
    return new Response('Webhook verification failed.', { status: 403 });
  }
  return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export async function POST(request: Request) {
  const appSecret = process.env.INSTAGRAM_APP_SECRET?.trim() || '';
  if (!appSecret) return new Response('Webhook signature verification is not configured.', { status: 503 });

  const signatureHeader = request.headers.get('x-hub-signature-256') || '';
  const signature = signatureHeader.startsWith('sha256=') ? signatureHeader.slice(7) : '';
  if (!/^[a-f\d]{64}$/i.test(signature)) return new Response('Invalid webhook signature.', { status: 401 });

  const body = Buffer.from(await request.arrayBuffer());
  const expected = createHmac('sha256', appSecret).update(body).digest();
  const received = Buffer.from(signature, 'hex');
  if (received.length !== expected.length || !timingSafeEqual(expected, received)) {
    return new Response('Invalid webhook signature.', { status: 401 });
  }

  try {
    JSON.parse(body.toString('utf8'));
  } catch {
    return NextResponse.json({ error: 'INVALID_WEBHOOK_PAYLOAD' }, { status: 400 });
  }
  return new Response(null, { status: 200 });
}
