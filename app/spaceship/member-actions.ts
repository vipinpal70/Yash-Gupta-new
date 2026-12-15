"use server";

import { requireAdminAction } from "@/lib/auth/admin";
import { PRODUCT_LABEL } from "@/lib/member/eligibility";
import { deletePerson, disconnectBroker, RemoveError, type DeleteResult, type DisconnectResult } from "@/lib/member/remove";
import { revokeMemberSessions } from "@/lib/member/session";
import { back, checked, str } from "@/lib/spaceship/actions";

/* Server actions for one person, from /spaceship → People → a person: website logins, broker accounts, deletion. */

const PEOPLE = "/spaceship/people";

/** "Sign out everywhere": revokes every website session of the person (logged as admin.member_sessions_revoked). */
export async function signOutEverywhere(form: FormData) {
  const admin = await requireAdminAction("people.manage");
  const id = str(form, "id");
  const path = `/spaceship/people/${/^\d+$/.test(id) ? id : ""}`;
  if (!/^\d+$/.test(id)) back("/spaceship/people", "err", "Unknown person");
  const n = await revokeMemberSessions(id, admin.username);
  back(path, "ok", n ? `Signed out of ${n} website session${n === 1 ? "" : "s"}` : "No active website sessions");
}

/** "Disconnect" on a broker account: removes that one account from the person (logged as admin.broker_disconnected). */
export async function disconnectBrokerAccount(form: FormData) {
  const admin = await requireAdminAction("people.manage");
  const id = str(form, "id");
  const accountId = str(form, "account_id");
  if (!/^\d+$/.test(id) || !/^\d+$/.test(accountId)) back(PEOPLE, "err", "Unknown person or broker account");
  const path = `${PEOPLE}/${id}`;
  let r: DisconnectResult;
  try {
    r = await disconnectBroker(admin, id, accountId, { kick: checked(form, "kick") });
  } catch (e) {
    if (!(e instanceof RemoveError)) console.error("[people] disconnect failed:", e);
    back(path, "err", e instanceof RemoveError ? e.message : `Could not disconnect the account: ${(e as Error).message}`);
  }
  const places = r.kicked?.done.filter((d) => d !== "VIP access") ?? [];
  const msg = [
    `${r.account} disconnected`,
    r.lost.length ? `Access ended: ${r.lost.map((p) => PRODUCT_LABEL[p]).join(" and ")}` : "Product access unchanged",
    places.length && `Removed from ${places.join(" and ")}`,
    r.recheckErrors.length && `Couldn’t re-check ${r.recheckErrors.join(", ")}`,
    r.tradingView && `Remove @${r.tradingView} in TradingView by hand, then mark it removed in MTF indicators`,
    r.kicked?.failed.length && `Removing from the community failed: ${r.kicked.failed.map((f) => `${f.where} (${f.error})`).join(", ")}`,
  ].filter(Boolean);
  back(path, r.kicked?.failed.length ? "err" : "ok", msg.join(". "));
}

/** "Delete user permanently": erases the person and everything about them (leaves one anonymous admin.person_deleted entry). */
export async function deletePersonForever(form: FormData) {
  const admin = await requireAdminAction("people.delete");
  const id = str(form, "id");
  if (!/^\d+$/.test(id)) back(PEOPLE, "err", "Unknown person");
  const path = `${PEOPLE}/${id}`;
  if (str(form, "confirm_id") !== id) back(path, "err", `Nothing was deleted: type ${id} to confirm`);
  let r: DeleteResult;
  try {
    r = await deletePerson(admin, id, { acceptBalance: checked(form, "accept_balance"), ignoreCommunityErrors: checked(form, "ignore_community_errors") });
  } catch (e) {
    if (!(e instanceof RemoveError)) console.error("[people] delete failed:", e);
    back(path, "err", e instanceof RemoveError ? e.message : `Nothing was deleted: ${(e as Error).message}`);
  }
  const msg = [
    `Person #${id} permanently deleted (${r.records} record${r.records === 1 ? "" : "s"})`,
    r.tradingView && `Remove @${r.tradingView} in TradingView by hand`,
    r.communityFailed.length && `Remove them from the community by hand: ${r.communityFailed.join(" · ")}`,
    r.filesLeft && `${r.filesLeft} support image${r.filesLeft === 1 ? "" : "s"} couldn’t be removed from the server’s disk`,
  ].filter(Boolean);
  back(PEOPLE, r.communityFailed.length || r.filesLeft ? "err" : "ok", msg.join(". "));
}
