// Server-side Turnstile check. Copy into your backend. Zero dependencies (Node 18+, Workers, Deno, Bun).
// Docs: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
// NEVER trust the browser alone: a form is only protected if your server calls siteverify.

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * @param {object} o
 * @param {string} o.token        value of the "cf-turnstile-response" form field
 * @param {string} o.secret       your widget secret, from an env var (e.g. process.env.TURNSTILE_SECRET_KEY)
 * @param {string} [o.remoteip]   visitor IP (e.g. the CF-Connecting-IP header)
 * @param {string} [o.expectedHostname]  reject tokens issued for another hostname
 * @param {string} [o.expectedAction]    reject tokens issued for another widget action
 * @returns {Promise<{ success: boolean, errorCodes: string[], hostname?: string, action?: string }>}
 */
export async function verifyTurnstile({ token, secret, remoteip, expectedHostname, expectedAction, endpoint = SITEVERIFY_URL, fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
  if (!secret) throw new Error('Turnstile secret is missing: set TURNSTILE_SECRET_KEY on the server.');
  if (!token || typeof token !== 'string') return { success: false, errorCodes: ['missing-input-response'] };
  if (token.length > 2048) return { success: false, errorCodes: ['invalid-input-response'] };

  const form = new URLSearchParams({ secret, response: token });
  if (remoteip) form.set('remoteip', remoteip);
  let data;
  try {
    const res = await fetchImpl(endpoint, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
    data = await res.json();
  } catch {
    // Fail closed: if we cannot verify, treat the request as unverified.
    return { success: false, errorCodes: ['internal-error'] };
  }
  const errorCodes = data['error-codes'] || [];
  if (!data.success) return { success: false, errorCodes, hostname: data.hostname, action: data.action };
  if (expectedHostname && data.hostname !== expectedHostname) return { success: false, errorCodes: ['hostname-mismatch'], hostname: data.hostname, action: data.action };
  if (expectedAction && data.action !== expectedAction) return { success: false, errorCodes: ['action-mismatch'], hostname: data.hostname, action: data.action };
  return { success: true, errorCodes, hostname: data.hostname, action: data.action };
}
