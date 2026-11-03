// Cloudflare Workers example. Store the secret with: npx wrangler secret put TURNSTILE_SECRET_KEY
import { verifyTurnstile } from './siteverify.mjs';

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const form = await request.formData();
    const result = await verifyTurnstile({
      token: form.get('cf-turnstile-response'),
      secret: env.TURNSTILE_SECRET_KEY,
      remoteip: request.headers.get('CF-Connecting-IP') || undefined,
    });
    if (!result.success) return Response.json({ error: 'Verification failed', codes: result.errorCodes }, { status: 403 });
    return Response.json({ ok: true });
  },
};
