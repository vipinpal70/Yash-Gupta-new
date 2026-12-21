/*
 * Elefin partner API (port of website/lib/brokers/elefin.ts: same endpoints, same answers).
 * Settings: broker.elefin.api_base (ends in /api/v1), broker.elefin.api_token.
 *   GET /clients/lookup?email=…   one client by email (404 / success:false = not under our partner link)
 */

import { brokerFetchIPv4, fetchErrorMessage } from '../../../lib/brokerFetch.mjs';

export class ElefinError extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function config(s) {
  const base = (s['broker.elefin.api_base'] || '').replace(/\/+$/, '');
  const token = s['broker.elefin.api_token'] || '';
  if (!base) throw new ElefinError('The Elefin API base URL isn’t set (Spaceship → Integrations → Brokers)');
  if (!token) throw new ElefinError('The Elefin API token isn’t set (Spaceship → Integrations → Brokers)');
  return { base, token };
}

/** GET with Bearer auth; retries a few times when rate-limited (HTTP 429). */
async function get(s, path, timeoutMs = 30_000) {
  const { base, token } = config(s);
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await brokerFetchIPv4(`${base}${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new ElefinError(`Could not reach the Elefin API: ${fetchErrorMessage(e)}`);
    }
    if (res.status === 429 && attempt < 5) {
      await sleep((Number(res.headers.get('retry-after')) || 10) * 1000);
      continue;
    }
    const body = await res.json().catch(() => null);
    if (res.status === 401 || res.status === 403) {
      const err = new ElefinError(`The Elefin API rejected the token (HTTP ${res.status})`);
      err.api = { api: 'elefin', request: `GET ${base}${path}`, status: res.status, response: body };
      throw err;
    }
    return { status: res.status, ok: res.ok, body };
  }
}

/** One client by email → { found: true, client, raw } | { found: false, message, raw }. Throws ElefinError on API problems. */
export async function lookupClient(email, s) {
  const r = await get(s, `/clients/lookup?email=${encodeURIComponent(email)}`, 15_000);
  const body = r.body;
  if (r.status === 404 || body?.success === false || (r.ok && !body?.data)) return { found: false, message: body?.message || 'Client not found', raw: body };
  if (!r.ok) {
    const err = new ElefinError(`Elefin API error (HTTP ${r.status})${body?.message ? `: ${body.message}` : ''}`);
    err.api = { api: 'elefin', request: `GET /clients/lookup?email=${email}`, status: r.status, response: body };
    throw err;
  }
  return { found: true, client: body.data, raw: body };
}
