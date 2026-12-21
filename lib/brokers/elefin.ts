import "server-only";
import { brokerFetchIPv4, fetchErrorMessage } from "../brokerFetch.mjs";
import { getSettings, type Settings } from "../settings";

/*
 * Elefin partner API (shared by the VIP bot rules, exclusive videos and /spaceship).
 * Settings: broker.elefin.api_base (ends in /api/v1), broker.elefin.api_token.
 *   GET /clients/lookup?email=…    one client by email (404 / success:false = not under our link)
 *   GET /clients?page&per_page…    the partner client list (200 per page)
 */

export interface ElefinClient {
  affiliated: boolean;
  client_id: number;
  name: string;
  email: string;
  country: string;
  status: string;
  registered_at: string;
  referred_at?: string;
  referral_code?: string;
  funding?: {
    currency: string;
    deposits: number;
    withdrawals: number;
    net_deposit: number;
    deposit_count: number;
    first_deposit_at?: string | null;
    last_deposit_at?: string | null;
    is_funded: boolean;
  };
  accounts?: { count: number; logins: string[]; balance: number; equity: number };
  trading?: { lots: number; trades: number; last_trade_at: string | null };
  commission_earned?: number;
}

export class ElefinError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function config(s: Settings) {
  const base = (s["broker.elefin.api_base"] || "").replace(/\/+$/, "");
  const token = s["broker.elefin.api_token"] || "";
  if (!base) throw new ElefinError("The Elefin API base URL isn’t set (Spaceship → Integrations → Brokers)");
  if (!token) throw new ElefinError("The Elefin API token isn’t set (Spaceship → Integrations → Brokers)");
  return { base, token };
}

/** GET with Bearer auth; retries a few times when rate-limited (HTTP 429). */
async function get(s: Settings, path: string, timeoutMs = 30_000) {
  const { base, token } = config(s);
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await brokerFetchIPv4(`${base}${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new ElefinError(`Could not reach the Elefin API: ${fetchErrorMessage(e)}`);
    }
    if (res.status === 429 && attempt < 5) {
      await sleep((Number(res.headers.get("retry-after")) || 10) * 1000);
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new ElefinError(`The Elefin API rejected the token (HTTP ${res.status})`);
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: res.status, ok: res.ok, body };
  }
}

export type LookupResult = { found: true; client: ElefinClient; raw: unknown } | { found: false; message: string; raw: unknown };

/** One client by email. found:false when the email isn't under the partner link. */
export async function lookupClient(email: string, settings?: Settings): Promise<LookupResult> {
  const s = settings ?? (await getSettings("broker.elefin."));
  const r = await get(s, `/clients/lookup?email=${encodeURIComponent(email)}`, 15_000);
  const body = r.body as { success?: boolean; message?: string; data?: ElefinClient } | null;
  if (r.status === 404 || body?.success === false || (r.ok && !body?.data)) return { found: false, message: body?.message || "Client not found", raw: body };
  if (!r.ok) throw new ElefinError(`Elefin API error (HTTP ${r.status})${body?.message ? `: ${body.message}` : ""}`);
  return { found: true, client: body!.data!, raw: body };
}

export interface ClientPage {
  clients: ElefinClient[];
  page: number;
  lastPage: number;
  total: number;
}

/** One page of the partner client list (up to 200 per page). */
export async function listClients(page: number, opts: { perPage?: number; fundedOnly?: boolean } = {}, settings?: Settings): Promise<ClientPage> {
  const s = settings ?? (await getSettings("broker.elefin."));
  const per = Math.min(200, Math.max(1, opts.perPage ?? 200));
  const q = new URLSearchParams({ page: String(page), per_page: String(per), limit: String(per), sort: "client_id", direction: "asc" });
  if (opts.fundedOnly) q.set("funded_only", "1");
  const r = await get(s, `/clients?${q}`);
  const body = r.body as {
    success?: boolean;
    message?: string;
    data?: { data?: ElefinClient[]; meta?: { current_page?: number; last_page?: number; total?: number } };
  } | null;
  if (!r.ok || !body || body.success === false || !Array.isArray(body.data?.data)) {
    throw new ElefinError(`Elefin client list failed (HTTP ${r.status})${body?.message ? `: ${body.message}` : ""}`);
  }
  const meta = body.data!.meta ?? {};
  return {
    clients: body.data!.data!,
    page: Number(meta.current_page ?? page),
    lastPage: Math.max(1, Number(meta.last_page ?? page)),
    total: Number(meta.total ?? body.data!.data!.length),
  };
}

/** Every client, a few pages at a time, de-duplicated by client_id. */
export async function fetchAllClients(
  opts: { fundedOnly?: boolean; onPage?: (page: number, lastPage: number) => void; concurrency?: number } = {},
  settings?: Settings,
) {
  const s = settings ?? (await getSettings("broker.elefin."));
  const first = await listClients(1, { fundedOnly: opts.fundedOnly }, s);
  const all = [...first.clients];
  opts.onPage?.(1, first.lastPage);
  let next = 2;
  const worker = async () => {
    while (next <= first.lastPage) {
      const page = next++;
      const p = await listClients(page, { fundedOnly: opts.fundedOnly }, s);
      all.push(...p.clients);
      opts.onPage?.(page, first.lastPage);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 3, Math.max(first.lastPage - 1, 0)) }, worker));
  return [...new Map(all.map((c) => [c.client_id, c])).values()];
}

/** Token check for /spaceship: how many clients are under the partner link. */
export async function testElefin(settings?: Settings) {
  const p = await listClients(1, { perPage: 1 }, settings);
  return { clients: p.total };
}
