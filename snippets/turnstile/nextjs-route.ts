// app/api/contact/route.ts (Next.js App Router). Verifies Turnstile before doing anything else.
// Put siteverify.mjs at lib/turnstile.mjs and set TURNSTILE_SECRET_KEY in your hosting env (never NEXT_PUBLIC_).
import { verifyTurnstile } from '@/lib/turnstile.mjs';

export async function POST(req: Request) {
  const form = await req.formData();
  const result = await verifyTurnstile({
    token: String(form.get('cf-turnstile-response') ?? ''),
    secret: process.env.TURNSTILE_SECRET_KEY as string,
    remoteip: req.headers.get('CF-Connecting-IP') ?? undefined,
    expectedAction: 'contact',
  });
  if (!result.success) {
    return Response.json({ error: 'Verification failed', codes: result.errorCodes }, { status: 403 });
  }
  // ...handle the real form submission here
  return Response.json({ ok: true });
}
