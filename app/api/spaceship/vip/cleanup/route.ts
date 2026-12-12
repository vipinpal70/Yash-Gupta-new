import { requireAdmin } from "@/lib/auth/admin";
import { XM_IDS_PER_REQUEST, XM_MAX_DAYS, xmActivity, xmBalances } from "@/lib/brokers/xm";
import { fail, readJson } from "@/lib/http";
import { logAdmin, recordIncident } from "@/lib/log";
import { getSettings } from "@/lib/settings";
import { countMembers, findInactiveElefin, finishRun, listXmMembers, startXmRun, syncElefinClients, type InactiveMember } from "@/lib/vip/cleanup";
import { getVipConfig } from "@/lib/vip/config";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST { broker: 'elefin' | 'xm', days, includeMissing?, includeLowBalance? }
 * Streams NDJSON lines so the page can show progress:
 *   {"type":"progress","done":3,"total":12,"label":"Downloading Elefin clients"}
 *   {"type":"result", ...}   or   {"type":"error","message":"…"}
 * Finds members who joined with that broker and have no trades in the last `days` days.
 * Nothing is kicked here (kicks go through /api/spaceship/vip/members/action with source 'cleanup').
 * Any admin can search; kicking needs vip.cleanup.
 */
export async function POST(request: Request) {
  const { admin, response } = await requireAdmin(request);
  if (!admin) return response;

  const body = await readJson<{ broker?: string; days?: unknown; includeMissing?: unknown; includeLowBalance?: unknown }>(request);
  const broker = body.broker === "xm" ? "xm" : body.broker === "elefin" ? "elefin" : null;
  if (!broker) return fail("Unknown broker");
  const days = Number(body.days);
  const maxDays = broker === "xm" ? XM_MAX_DAYS : 3650;
  if (!Number.isInteger(days) || days < 1 || days > maxDays) return fail(`Days must be a whole number between 1 and ${maxDays}`);

  const config = await getVipConfig();
  const channelId = config.channel.channelId;
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: object) => {
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
        } catch {
          // the browser went away
        }
      };
      try {
        if (broker === "elefin") {
          send({ type: "progress", done: 0, total: 1, label: "Downloading Elefin clients" });
          let sync;
          try {
            sync = await syncElefinClients(admin.username, (page, lastPage) => send({ type: "progress", done: page, total: lastPage, label: "Downloading Elefin clients" }));
          } catch (e) {
            const msg = (e as Error).message;
            await recordIncident({ source: "vip_bot", type: "elefin_sync_failed", reason: msg.slice(0, 255), details: { by: admin.username, from: "inactivity cleanup" } });
            send({ type: "error", message: `Could not download Elefin clients: ${msg}` });
            return;
          }
          send({ type: "progress", done: 1, total: 1, label: "Checking members" });
          const [members, checked] = await Promise.all([
            findInactiveElefin(channelId, days, sync.startedAt, !!body.includeMissing),
            countMembers("elefin", channelId),
          ]);
          await logAdmin(admin, "vip.cleanup_search", `Inactivity search (Elefin, ${days} days): ${members.length} of ${checked} inactive`, {
            target: `sync_run:${sync.runId}`,
            details: { broker, days, includeMissing: !!body.includeMissing, clients: sync.count },
          });
          send({ type: "result", broker, days, syncedAt: sync.startedAt, clientsSynced: sync.count, checked, members });
          return;
        }

        // XM
        const s = await getSettings("broker.xm.");
        if (!s["broker.xm.api_token"]) {
          send({ type: "error", message: "The XM API token isn’t set. Add it in Integrations → Brokers." });
          return;
        }
        const people = await listXmMembers(channelId);
        const ids = people.map((p) => String(p.account_ref));
        const runId = await startXmRun(admin.username);
        const activity: Awaited<ReturnType<typeof xmActivity>> = {};
        let balance: Record<string, boolean> | null = null;
        const chunks = Math.max(1, Math.ceil(ids.length / XM_IDS_PER_REQUEST));
        try {
          send({ type: "progress", done: 0, total: chunks, label: "Asking XM for trades" });
          for (let i = 0; i < ids.length; i += XM_IDS_PER_REQUEST) {
            Object.assign(activity, await xmActivity(ids.slice(i, i + XM_IDS_PER_REQUEST), days, s));
            send({ type: "progress", done: Math.min(chunks, i / XM_IDS_PER_REQUEST + 1), total: chunks, label: "Asking XM for trades" });
          }
          if (body.includeLowBalance && ids.length) {
            send({ type: "progress", done: chunks, total: chunks, label: "Checking balances" });
            balance = await xmBalances(ids, s);
          }
          await finishRun(runId, true, ids.length);
        } catch (e) {
          const msg = (e as Error).message;
          await finishRun(runId, false, null, msg);
          await recordIncident({ source: "vip_bot", type: "xm_api_error", reason: `Inactivity check: ${msg}`.slice(0, 255), details: { by: admin.username } });
          send({ type: "error", message: `Could not load XM trades: ${msg}` });
          return;
        }

        const members: InactiveMember[] = people
          .map((p) => {
            const id = String(p.account_ref);
            const a = activity[id] ?? { lastTradeAt: null, lots: 0, trades: 0 };
            return {
              ...p,
              key: `xm:${p.broker_account_id}`,
              last_trade_at: a.lastTradeAt,
              lots: a.lots,
              trades: a.trades,
              balance: null,
              deposits: null,
              missing: false,
              // XM only says whether the balance is above the threshold agreed with it.
              balance_ok: balance ? (balance[id] ?? false) : null,
            };
          })
          .filter((m) => !m.last_trade_at || m.balance_ok === false)
          .sort((a, b) => (a.last_trade_at ?? "").localeCompare(b.last_trade_at ?? ""));

        await logAdmin(admin, "vip.cleanup_search", `Inactivity search (XM, ${days} days): ${members.length} of ${people.length} inactive`, {
          target: `sync_run:${runId}`,
          details: { broker, days, includeLowBalance: !!body.includeLowBalance },
        });
        send({ type: "result", broker, days, checkedAt: new Date().toISOString(), checked: people.length, members });
      } catch (e) {
        send({ type: "error", message: (e as Error).message || "Search failed" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store", "X-Accel-Buffering": "no" } });
}
