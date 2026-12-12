/*
 * fetch() for broker APIs (Elefin, XM, CoinSwitch). Shared by the website (lib/brokers/*), the cashback worker and
 * the 5X Traders bot.
 *
 * The brokers only answer the dwp VPS's IP. On a development machine, set BROKER_PROXY_URL
 * (http://user:pass@host:port, the 3proxy HTTP proxy on that VPS) and every broker request goes through it.
 * It is ignored when NODE_ENV is "production" (`next start`), and the VPS's own .env.local never sets it,
 * so the live site, worker and bot always call the brokers directly.
 */
import { fetch as undiciFetch, ProxyAgent } from 'undici';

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
  // Through the proxy, use undici's own fetch so the agent and the client are the same version.
  return /** @type {Promise<Response>} */ (/** @type {unknown} */ (undiciFetch(url, /** @type {any} */ ({ ...init, dispatcher }))));
}
