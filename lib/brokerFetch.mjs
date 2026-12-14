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

/**
 * brokerFetch() that only connects over IPv4, with no fallback to IPv6. On a development machine BROKER_PROXY_URL
 * still applies, and then the proxy makes the connection.
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export function brokerFetchIPv4(url, init) {
  return fetchWith(proxyAgent() ?? (ipv4Agent ??= new Agent({ connect: { family: 4 } })), url, init);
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
