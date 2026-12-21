/*
 * fetch() for broker APIs (Elefin, XM, CoinSwitch). Shared by the website (lib/brokers/*), the cashback worker and
 * the 5X Traders bot.
 *
 * The brokers only answer the dwp VPS's IP. On a development machine, set BROKER_PROXY_URL
 * (http://user:pass@host:port, the 3proxy HTTP proxy on that VPS) and every broker request goes through it.
 * It is ignored when NODE_ENV is "production" (`next start`), and the VPS's own .env.local never sets it,
 * so the live site, worker and bot always call the brokers directly.
 *
 * Elefin's API key is limited to the VPS's IPv4 address, so Elefin requests must use brokerFetchIPv4(): the VPS also
 * has IPv6, and a request that leaves over it gets HTTP 403 "Requests from <IPv6> are not allowed for this API key".
 *
 * From the VPS, about 1 in 8 new connections to Elefin (behind Cloudflare) loses packets, and now and then the TLS
 * handshake never finishes. So brokerFetchIPv4() gives up on a connection after CONNECT_TIMEOUT_MS (a healthy one takes
 * a few ms) and sends a GET again on a fresh connection, up to RETRY_ATTEMPTS times in all.
 */
import { Agent, fetch as undiciFetch, ProxyAgent } from 'undici';

/** @type {ProxyAgent | null | undefined} */
let agent;

function proxyAgent() {
  if (agent !== undefined) return agent;
  const url = process.env.NODE_ENV === 'production' ? '' : (process.env.BROKER_PROXY_URL || '').trim();
  agent = null;
  if (url) {
    try {
      agent = new ProxyAgent(url);
      console.info(`[brokers] Broker API requests go through the proxy at ${new URL(url).host} (development only).`);
    } catch (e) {
      console.warn(`[brokers] BROKER_PROXY_URL is not a valid proxy URL; calling brokers directly. ${e instanceof Error ? e.message : e}`);
    }
  }
  return agent;
}

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export function brokerFetch(url, init) {
  const dispatcher = proxyAgent();
  if (!dispatcher) return fetch(url, init);
  return fetchWith(dispatcher, url, init);
}

/** @type {Agent | undefined} */
let ipv4Agent;

const CONNECT_TIMEOUT_MS = 5_000; // undici's default is 10 s
const RETRY_ATTEMPTS = 3;

/** Network errors (the `code` on fetch's error.cause) after which a GET can be sent again. */
const RETRY_CODES = new Set([
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
]);

/** @param {unknown} e */
function causeCode(e) {
  const cause = e instanceof Error ? e.cause : undefined;
  return cause instanceof Error && typeof (/** @type {any} */ (cause).code) === 'string' ? /** @type {string} */ (/** @type {any} */ (cause).code) : null;
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * brokerFetch() that only connects over IPv4, with no fallback to IPv6. On a development machine BROKER_PROXY_URL
 * still applies, and then the proxy makes the connection.
 * A GET or HEAD that fails with a network error (see RETRY_CODES) is sent again after 1 s, then 2 s, unless the
 * caller's signal has fired; init.signal bounds every attempt together. Other methods are never repeated.
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export async function brokerFetchIPv4(url, init) {
  const dispatcher = proxyAgent() ?? (ipv4Agent ??= new Agent({ connect: { family: 4, timeout: CONNECT_TIMEOUT_MS } }));
  const method = (init?.method ?? 'GET').toUpperCase();
  const repeatable = method === 'GET' || method === 'HEAD';
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchWith(dispatcher, url, init);
    } catch (e) {
      const code = causeCode(e);
      if (!repeatable || attempt >= RETRY_ATTEMPTS || !code || !RETRY_CODES.has(code) || init?.signal?.aborted) {
        if (e instanceof Error && attempt > 1) /** @type {any} */ (e).attempts = attempt;
        throw e;
      }
      await sleep(attempt * 1000);
    }
  }
}

/**
 * A fetch error as one line, with the network reason fetch keeps in error.cause:
 *   "fetch failed (UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error (…)), after 3 tries"
 * @param {unknown} e
 * @returns {string}
 */
export function fetchErrorMessage(e) {
  if (!(e instanceof Error)) return String(e);
  let msg = e.message;
  const cause = e.cause instanceof Error ? e.cause : null;
  if (cause && cause.message !== msg) {
    const code = causeCode(e);
    msg += ` (${code && !cause.message.includes(code) ? `${code}: ` : ''}${cause.message})`;
  }
  const attempts = /** @type {any} */ (e).attempts;
  return typeof attempts === 'number' && attempts > 1 ? `${msg}, after ${attempts} tries` : msg;
}

/**
 * undici's own fetch, so the agent and the client are the same version.
 * @param {import('undici').Dispatcher} dispatcher
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
function fetchWith(dispatcher, url, init) {
  return /** @type {Promise<Response>} */ (/** @type {unknown} */ (undiciFetch(url, /** @type {any} */ ({ ...init, dispatcher }))));
}
