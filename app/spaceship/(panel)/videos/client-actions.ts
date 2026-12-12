"use server";

import { getAdmin, type AdminSession } from "@/lib/auth/admin";
import {
  clearPartnerLogin,
  CsError,
  fetchLeadsPage,
  markSynced,
  normalizePhone,
  saveLeads,
  savePartnerLogin,
  sendOtp,
  tokenState,
  verifyOtp,
  verifyPin,
  type CsJar,
} from "@/lib/brokers/coinswitch";
import { ElefinError, listClients } from "@/lib/brokers/elefin";
import {
  isLoginId,
  XM_IDS_PER_REQUEST,
  XM_MAX_DAYS,
  xmActivity,
  xmBalances,
  XmError,
} from "@/lib/brokers/xm";
import { exec, rows } from "@/lib/db";
import { logAdmin, recordIncident } from "@/lib/log";
import { can, type Permission } from "@/lib/permissions";
import { brokersAvailable } from "@/lib/videos/config";
import { flag, getSettings } from "@/lib/settings";
import { allMembers } from "@/lib/videos/admin";
import {
  finishBroadcast,
  getBroadcast,
  MAX_BATCH,
  planBroadcast,
  sendBroadcastBatch,
  startBroadcast,
  type BroadcastItem,
  type BroadcastMode,
  type ItemResult,
} from "@/lib/videos/broadcast";
import { toCsv, toXlsx, type Cell } from "@/lib/videos/export";
import type {
  BrokerClient,
  BulkMember,
  CsLeadData,
} from "@/lib/videos/bulkTypes";
import { brokerName, memberLabel, telegramName } from "@/lib/videos/members";
import { getSealed, setSealed } from "@/lib/videos/session";

/*
 * Server actions called from client components on /spaceship/videos (bulk send, bulk block / unblock,
 * export, CoinSwitch partner login). They return { ok, … } or { ok: false, message } instead of throwing,
 * so the browser can show the reason. Permissions are checked here on every call.
 */

type Fail = { ok: false; message: string };
type Result<T> = ({ ok: true } & T) | Fail;

async function run<T>(
  perm: Permission | Permission[],
  fn: (a: AdminSession) => Promise<Result<T>>,
): Promise<Result<T>> {
  const a = await getAdmin();
  if (!a)
    return {
      ok: false,
      message: "Your admin session has ended. Sign in again.",
    };
  const perms = Array.isArray(perm) ? perm : [perm];
  if (perms.length && !perms.some((p) => can(a, p)))
    return { ok: false, message: "You don’t have permission to do that." };
  try {
    return await fn(a);
  } catch (e) {
    console.error("[videos] admin action failed:", e);
    return {
      ok: false,
      message: (e as Error)?.message || "Something went wrong.",
    };
  }
}

/* ------------------------------------------------------------------ bulk send */

export async function broadcastPlan(mode: BroadcastMode) {
  return run<Awaited<ReturnType<typeof planBroadcast>>>(
    "videos.broadcast",
    async () => ({
      ok: true,
      ...(await planBroadcast(mode === "all" ? "all" : "new_only")),
    }),
  );
}

export async function broadcastStart(
  mode: BroadcastMode,
  recipients: number,
  messages: number,
) {
  return run<{ id: string }>("videos.broadcast", async (a) => {
    const s = await getSettings("telegram.");
    if (!s["telegram.bot_token"])
      return {
        ok: false,
        message: "Set the bot token in Integrations → Telegram bot first.",
      };
    const id = await startBroadcast(
      mode === "all" ? "all" : "new_only",
      Math.max(0, Math.floor(recipients)),
      a.username,
    );
    await logAdmin(
      a,
      "videos_broadcast_started",
      `Started a bulk send to ${recipients} member(s), ${messages} message(s) (${mode === "all" ? "all videos" : "new videos only"})`,
      {
        target: `broadcast:${id}`,
      },
    );
    return { ok: true, id };
  });
}

export async function broadcastBatch(id: string, items: [string, number][]) {
  return run<{ results: ItemResult[] }>("videos.broadcast", async () => {
    const b = await getBroadcast(String(id));
    if (!b) return { ok: false, message: "This bulk send no longer exists." };
    if (b.status !== "running")
      return { ok: false, message: "This bulk send has already finished." };
    const clean: BroadcastItem[] = (Array.isArray(items) ? items : [])
      .filter(
        (x) =>
          Array.isArray(x) &&
          x.length === 2 &&
          /^\d+$/.test(String(x[0])) &&
          Number.isInteger(Number(x[1])),
      )
      .map(([p, v]) => [String(p), Number(v)]);
    if (!clean.length) return { ok: false, message: "No items to send." };
    if (clean.length > MAX_BATCH)
      return {
        ok: false,
        message: `Send at most ${MAX_BATCH} messages per batch.`,
      };
    return {
      ok: true,
      results: await sendBroadcastBatch(String(id), clean, await getSettings()),
    };
  });
}

export async function broadcastFinish(id: string, stopped: boolean) {
  return run<object>("videos.broadcast", async (a) => {
    await finishBroadcast(String(id), stopped ? "stopped" : "done");
    const r = await rows<{
      sent: number;
      failed: number;
      not_started: number;
      skipped: number;
    }>(
      "SELECT sent, failed, not_started, skipped FROM broadcasts WHERE id = ?",
      [id],
    );
    const c = r[0];
    await logAdmin(
      a,
      "videos_broadcast_finished",
      `Bulk send #${id} ${stopped ? "stopped" : "finished"}: ${c?.sent ?? 0} sent, ${c?.failed ?? 0} failed, ${c?.not_started ?? 0} bot not started, ${c?.skipped ?? 0} skipped`,
      {
        target: `broadcast:${id}`,
      },
    );
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ bulk block / unblock */

export async function bulkBlockMembers() {
  return run<{
    members: BulkMember[];
    xmEnabled: boolean;
    csEnabled: boolean;
    csLastSyncAt: string | null;
  }>("videos.members", async () => {
    const [list, s] = await Promise.all([
      rows<{
        person_id: string;
        broker: string | null;
        account_ref: string | null;
        status: string;
      }>(
        `SELECT a.person_id, a.broker, b.account_ref, a.status FROM product_access a LEFT JOIN broker_accounts b ON b.id = a.broker_account_id WHERE a.product = 'videos' ORDER BY a.id`,
      ),
      getSettings(),
    ]);
    const avail = brokersAvailable(s);
    return {
      ok: true,
      xmEnabled: avail.xm || list.some((m) => m.broker === "xm"),
      csEnabled:
        flag(s["broker.coinswitch.enabled"]) ||
        list.some((m) => m.broker === "coinswitch"),
      csLastSyncAt: s["broker.coinswitch.last_sync_at"] || null,
      members: list
        .filter((m) => m.broker && m.account_ref)
        .map((m) => ({
          id: String(m.person_id),
          broker: m.broker!,
          email: m.broker === "elefin" ? m.account_ref!.toLowerCase() : "",
          accountId: m.broker === "elefin" ? null : m.account_ref,
          label:
            m.broker === "xm"
              ? `XM account ${m.account_ref}`
              : m.broker === "coinswitch"
                ? `CoinSwitch client ${m.account_ref}`
                : m.account_ref!,
          blocked: m.status === "banned",
        })),
    };
  });
}

/** One page (200) of Elefin's funded clients, trimmed to what the bulk rules need. */
export async function elefinClientsPage(page: number) {
  return run<{
    page: number;
    lastPage: number;
    total: number;
    clients: BrokerClient[];
  }>("videos.members", async () => {
    try {
      const r = await listClients(Math.max(1, Math.floor(page) || 1), {
        fundedOnly: true,
      });
      return {
        ok: true,
        page: r.page,
        lastPage: r.lastPage,
        total: r.total,
        clients: r.clients.map((c) => ({
          clientId: c.client_id,
          email: String(c.email ?? "")
            .trim()
            .toLowerCase(),
          name: c.name ?? null,
          lastTradeAt: c.trading?.last_trade_at ?? null,
          lastDepositAt: c.funding?.last_deposit_at ?? null,
        })),
      };
    } catch (e) {
      await recordIncident({
        source: "videos",
        type: "elefin_api_error",
        reason: ((e as Error).message || "Elefin client list failed").slice(
          0,
          255,
        ),
        details: { during: "bulk block", page },
        error: e,
      });
      return {
        ok: false,
        message:
          e instanceof ElefinError
            ? e.message
            : `Couldn’t load clients from Elefin: ${(e as Error).message}`,
      };
    }
  });
}

/** Activity for one batch (≤ 50) of XM accounts: last trade in the window and/or balance-over-threshold. */
export async function xmBatch(
  loginIds: string[],
  days: number | null,
  balance: boolean,
) {
  return run<{
    lastTradeAt: Record<string, string | null> | null;
    balance: Record<string, boolean> | null;
  }>("videos.members", async () => {
    const s = await getSettings("broker.xm.");
    if (!s["broker.xm.api_token"])
      return {
        ok: false,
        message: "The XM API token isn’t set (Integrations → Brokers).",
      };
    const ids = [
      ...new Set(
        (Array.isArray(loginIds) ? loginIds : []).map(String).filter(isLoginId),
      ),
    ];
    if (!ids.length) return { ok: false, message: "No XM accounts to check." };
    if (ids.length > XM_IDS_PER_REQUEST)
      return {
        ok: false,
        message: `Check at most ${XM_IDS_PER_REQUEST} accounts per request.`,
      };
    const d = days ? Math.min(Math.max(1, Number(days)), XM_MAX_DAYS) : null;
    try {
      const activity = d ? await xmActivity(ids, d, s) : null;
      const bal = balance ? await xmBalances(ids, s) : null;
      return {
        ok: true,
        lastTradeAt: activity
          ? Object.fromEntries(
              Object.entries(activity).map(([id, x]) => [id, x.lastTradeAt]),
            )
          : null,
        balance: bal,
      };
    } catch (e) {
      await recordIncident({
        source: "videos",
        type: "xm_api_error",
        reason: ((e as Error).message || "XM bulk check failed").slice(0, 255),
        details: { during: "bulk block" },
        error: e,
      });
      return {
        ok: false,
        message:
          e instanceof XmError
            ? e.message
            : `Couldn’t load data from XM: ${(e as Error).message}`,
      };
    }
  });
}

/** Refreshes one page (500, from 0) of the CoinSwitch lead list into cs_leads. */
export async function csSyncPage(page: number) {
  return run<{
    page: number;
    totalPages: number;
    totalLeads: number;
    count: number;
    done: boolean;
  }>(["videos.members", "videos.settings"], async (a) => {
    const p = Math.max(0, Math.floor(Number(page) || 0));
    try {
      const r = await fetchLeadsPage(p);
      await saveLeads(r.clients);
      const done = p + 1 >= r.totalPages;
      if (done) await markSynced(a.username);
      return {
        ok: true,
        page: p,
        totalPages: r.totalPages,
        totalLeads: r.totalLeads,
        count: r.clients.length,
        done,
      };
    } catch (e) {
      if (!(
        e instanceof CsError &&
        (e.code === "expired" || e.code === "not_connected")
      )) {
        await recordIncident({
          source: "videos",
          type: "coinswitch_api_error",
          reason: ((e as Error).message || "Lead sync failed").slice(0, 255),
          details: { during: "lead sync", page: p },
          error: e,
        });
      }
      return {
        ok: false,
        message:
          e instanceof CsError
            ? e.message
            : `Couldn’t load leads from CoinSwitch: ${(e as Error).message}`,
      };
    }
  });
}

/** Saved lead data for this site's CoinSwitch members only. */
export async function csMemberLeads() {
  return run<{ leads: Record<string, CsLeadData> }>(
    "videos.members",
    async () => {
      const list = await rows<{
        client_id: string;
        last_activity_date: string | null;
        kyc_status: string | null;
        bank_status: string | null;
        deposit_status: string | null;
        trade_status: string | null;
      }>(
        `SELECT l.client_id, l.last_activity_date, l.kyc_status, l.bank_status, l.deposit_status, l.trade_status
       FROM cs_leads l JOIN broker_accounts b ON b.broker = 'coinswitch' AND b.account_ref = CAST(l.client_id AS CHAR)
       JOIN product_access a ON a.broker_account_id = b.id AND a.product = 'videos'`,
      );
      const iso = (v: string | null) =>
        v ? new Date(`${v.replace(" ", "T")}Z`).toISOString() : null;
      return {
        ok: true,
        leads: Object.fromEntries(
          list.map((r) => [
            String(r.client_id),
            {
              lastActivityAt: iso(r.last_activity_date),
              kyc: r.kyc_status,
              bank: r.bank_status,
              deposit: r.deposit_status,
              trade: r.trade_status,
            },
          ]),
        ),
      };
    },
  );
}

/** Blocks or unblocks videos access for the given people (product_access status 'banned'). */
export async function applyBulkBlock(
  personIds: string[],
  action: "block" | "unblock",
  summary: string,
) {
  return run<{ changed: number; message: string }>(
    "videos.members",
    async (a) => {
      const ids = [
        ...new Set(
          (Array.isArray(personIds) ? personIds : [])
            .map(String)
            .filter((x) => /^\d+$/.test(x)),
        ),
      ];
      if (!ids.length) return { ok: false, message: "No members selected." };
      const unblock = action === "unblock";
      let changed = 0;
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500);
        const marks = chunk.map(() => "?").join(",");
        const r = unblock
          ? await exec(
              `UPDATE product_access SET status = IF(eligible = 1, 'active', 'ineligible'), revoked_at = NULL, revoked_reason = NULL, revoked_by = NULL
             WHERE product = 'videos' AND status = 'banned' AND person_id IN (${marks})`,
              chunk,
            )
          : await exec(
              `UPDATE product_access SET status = 'banned', revoked_at = UTC_TIMESTAMP(), revoked_reason = ?, revoked_by = ?
             WHERE product = 'videos' AND status <> 'banned' AND person_id IN (${marks})`,
              [
                `Bulk block: ${String(summary).slice(0, 200)}`,
                a.username,
                ...chunk,
              ],
            );
        changed += r.affectedRows;
      }
      await logAdmin(
        a,
        unblock ? "videos_bulk_unblocked" : "videos_bulk_blocked",
        `${unblock ? "Bulk unblocked" : "Bulk blocked"} ${changed} exclusive videos member(s): ${String(summary).slice(0, 300)}`,
        {
          target: "members:videos",
          details: { personIds: ids.slice(0, 2000), rules: summary },
        },
      );
      return {
        ok: true,
        changed,
        message: `${changed} member${changed === 1 ? "" : "s"} ${unblock ? "unblocked" : "blocked"}.`,
      };
    },
  );
}

/* ------------------------------------------------------------------ export */

const when = (v: string | null) => (v ? v.slice(0, 16) : null);
const text = (v: unknown): Cell =>
  v === null || v === undefined || v === "" ? null : String(v);

/** Every videos member as CSV or XLSX (base64), for the browser to download. */
export async function exportMembers(format: "csv" | "xlsx") {
  return run<{ filename: string; mime: string; base64: string; count: number }>(
    "people.export",
    async (a) => {
      const list = await allMembers();
      const columns: [string, (m: (typeof list)[number]) => Cell][] = [
        ["Person ID", (m) => String(m.person_id)],
        ["Broker", (m) => brokerName(m.broker)],
        ["Account", (m) => memberLabel(m)],
        ["Email", (m) => text(m.account_email || m.person_email)],
        ["Phone", (m) => text(m.account_phone || m.person_phone)],
        ["Name", (m) => text(m.account_name || m.full_name)],
        ["Country", (m) => text(m.country)],
        ["Broker client ID", (m) => text(m.external_client_id)],
        [
          "Affiliated",
          (m) => (m.affiliated == null ? null : m.affiliated ? "Yes" : "No"),
        ],
        ["Lots", (m) => (m.lots == null ? null : Number(m.lots))],
        [
          "Net deposit",
          (m) => (m.net_deposit == null ? null : Number(m.net_deposit)),
        ],
        ["Status", (m) => m.status],
        ["Eligible", (m) => (m.eligible ? "Yes" : "No")],
        ["Email verified (UTC)", (m) => when(m.email_verified_at)],
        ["Telegram ID", (m) => text(m.telegram_id)],
        ["Telegram username", (m) => text(m.telegram_username)],
        ["Telegram name", (m) => text(telegramName(m))],
        ["Telegram linked (UTC)", (m) => when(m.telegram_linked_at)],
        ["Deliveries", (m) => Number(m.deliveries_count)],
        ["Last delivered (UTC)", (m) => when(m.last_delivered_at)],
        ["Blocked everywhere", (m) => (m.person_blocked ? "Yes" : "No")],
        ["Joined videos (UTC)", (m) => when(m.access_created_at)],
        ["Last checked (UTC)", (m) => when(m.last_checked_at)],
      ];
      const headers = columns.map(([h]) => h);
      const data = list.map((m) => columns.map(([, get]) => get(m)));
      const stamp = new Date().toISOString().slice(0, 10);
      const fmt = format === "csv" ? "csv" : "xlsx";
      const buf =
        fmt === "csv"
          ? Buffer.from(toCsv(headers, data), "utf8")
          : toXlsx("Video members", headers, data);
      await logAdmin(
        a,
        "videos_members_exported",
        `Exported ${list.length} exclusive videos members (${fmt.toUpperCase()})`,
        { target: "members:videos" },
      );
      return {
        ok: true,
        filename: `video-members-${stamp}.${fmt}`,
        mime:
          fmt === "csv"
            ? "text/csv;charset=utf-8"
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        base64: buf.toString("base64"),
        count: list.length,
      };
    },
  );
}

/* ------------------------------------------------------------------ CoinSwitch partner login */

const CSA_COOKIE = "yg_csa_login";
const CSA_TTL = 10 * 60;
type CsaState = { phone: string; jar: CsJar; step: "otp" | "pin" };

export async function csPartnerStatus() {
  return run<{
    connected: boolean;
    expired: boolean;
    expiresAt: string | null;
    phone: string;
    lastSyncAt: string | null;
    leads: number;
  }>([], async () => {
    const s = await getSettings("broker.coinswitch.");
    const t = tokenState(s);
    const leads = await rows<{ c: number }>(
      "SELECT COUNT(*) AS c FROM cs_leads",
    );
    return {
      ok: true,
      connected: t.connected,
      expired: t.expired,
      expiresAt: t.expiresAt?.toISOString() ?? null,
      phone: s["broker.coinswitch.partner_phone"] || "",
      lastSyncAt: s["broker.coinswitch.last_sync_at"] || null,
      leads: Number(leads[0]?.c ?? 0),
    };
  });
}

/**
 * Partner login, one step per call: otp (phone) → verify (SMS code) → pin. The rft + st cookies are saved
 * as secret settings; the PIN never is. Between steps the login lives in an encrypted cookie in this browser.
 */
export async function csPartnerStep(
  step: "otp" | "verify" | "pin" | "disconnect",
  value: string,
) {
  return run<{ message: string }>(
    ["videos.settings", "brokers.edit"],
    async (a) => {
      const state = await getSealed<CsaState>(CSA_COOKIE);
      try {
        if (step === "otp") {
          const digits = String(value ?? "").replace(/\D/g, "");
          if (digits.length < 10 || digits.length > 15)
            return {
              ok: false,
              message:
                "Enter the phone number of your CoinSwitch partner account.",
            };
          const phone = normalizePhone(String(value));
          const jar = await sendOtp(phone);
          await setSealed(CSA_COOKIE, { phone, jar, step: "otp" }, CSA_TTL);
          return { ok: true, message: `Code sent to ${phone}.` };
        }
        if (step === "verify") {
          if (!state || state.step !== "otp")
            return {
              ok: false,
              message: "The login timed out. Send the code again.",
            };
          const otp = String(value ?? "").replace(/\s+/g, "");
          if (!/^\d{4,8}$/.test(otp))
            return { ok: false, message: "Enter the code from the SMS." };
          const jar = await verifyOtp(state.phone, otp, state.jar);
          await setSealed(CSA_COOKIE, { ...state, jar, step: "pin" }, CSA_TTL);
          return {
            ok: true,
            message: "Code accepted. Now enter your CoinSwitch PIN.",
          };
        }
        if (step === "pin") {
          if (!state || state.step !== "pin")
            return {
              ok: false,
              message: "The login timed out. Send the code again.",
            };
          const pin = String(value ?? "").trim();
          if (!/^\d{4,8}$/.test(pin))
            return { ok: false, message: "Enter your CoinSwitch PIN." };
          const { jar, expiresAt } = await verifyPin(pin, state.jar);
          await savePartnerLogin(state.phone, jar, expiresAt, a.username);
          await setSealed(CSA_COOKIE, null, 0);
          await logAdmin(
            a,
            "videos_cs_partner_login",
            `Connected the CoinSwitch partner login (${state.phone})`,
            { target: "settings:broker.coinswitch" },
          );
          return { ok: true, message: "CoinSwitch connected." };
        }
        if (step === "disconnect") {
          await clearPartnerLogin(a.username);
          await setSealed(CSA_COOKIE, null, 0);
          await logAdmin(
            a,
            "videos_cs_partner_logout",
            "Removed the CoinSwitch partner login",
            { target: "settings:broker.coinswitch" },
          );
          return { ok: true, message: "CoinSwitch partner login removed." };
        }
      } catch (e) {
        if (!(e instanceof CsError))
          await recordIncident({
            source: "videos",
            type: "coinswitch_api_error",
            reason: ((e as Error).message || "Partner login failed").slice(
              0,
              255,
            ),
            error: e,
          });
        return {
          ok: false,
          message:
            e instanceof CsError
              ? e.message
              : `CoinSwitch login failed: ${(e as Error).message}`,
        };
      }
      return { ok: false, message: "Unknown step." };
    },
  );
}
