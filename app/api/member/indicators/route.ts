import { exec } from "@/lib/db";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { cleanPhone, cleanTradingView, getIndicatorRequest } from "@/lib/indicators";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { memberOverview } from "@/lib/member/overview";
import { getMember } from "@/lib/member/session";
import { profilePhone } from "@/lib/people";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const cleanName = (v: unknown) => {
  const s = String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  return s.length >= 2 && s.length <= 80 ? s : null;
};

/** GET: what the "Request access" modal should show (signed out, not eligible, already requested, or the form). */
export const GET = handle(async () => {
  const m = await getMember();
  if (!m) return ok({ signedIn: false });
  const p = m.person;
  const [{ products }, r] = await Promise.all([memberOverview(p, await getSettings()), getIndicatorRequest(p.id)]);
  const vip = products.vip;
  return ok({
    signedIn: true,
    eligible: vip.eligible,
    hint: vip.eligible ? null : (vip.hint?.text ?? "Your account doesn’t meet the 5X Traders requirements yet."),
    status: r?.status ?? null,
    tradingview: r?.tradingview_username ?? null,
    rejectReason: r?.reject_reason ?? null,
    removedReason: r?.removed_reason ?? null,
    name: p.full_name?.trim() || null,
    phone: profilePhone(p),
  });
});

/**
 * POST { tradingview, name?, phone? }: request MTF indicator access. Needs 5X Traders eligibility and a name + phone
 * number; missing ones can be sent here and are saved to the profile (not verified). Opens (or reopens) the person's
 * indicator_requests row as pending; an admin handles it in Spaceship → MTF indicators.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const p = m.person;
  const ip = clientIp(req);
  const body = await readJson<{ tradingview?: unknown; name?: unknown; phone?: unknown }>(req);

  const tv = cleanTradingView(body.tradingview);
  if (!tv) return fail("Enter your TradingView username (letters, numbers, _ . or -).", 400, { field: "tradingview" });

  const { products } = await memberOverview(p, await getSettings());
  if (!products.vip.eligible) return fail("Indicator access follows 5X Traders eligibility, and your account doesn’t qualify yet.", 403, { code: "not_eligible" });

  const current = await getIndicatorRequest(p.id);
  if (current?.status === "pending") return fail("Your request is already with us.", 409, { code: "pending" });
  if (current?.status === "granted") return fail("You already have indicator access.", 409, { code: "granted" });

  // Contact details: keep what the profile has, fill in what's missing from the form.
  let name = p.full_name?.trim() || null;
  const savedPhone = profilePhone(p);
  let phone = savedPhone;
  if (!name) {
    name = cleanName(body.name);
    if (!name) return fail("Enter your name (2–80 characters).", 400, { field: "name" });
  }
  if (!phone) {
    phone = cleanPhone(body.phone);
    if (!phone) return fail("Enter a valid phone number, with the country code (for example +91 98765 43210).", 400, { field: "phone" });
  }
  if (name !== (p.full_name?.trim() || null) || phone !== savedPhone) {
    await exec("UPDATE people SET full_name = ?, contact_phone = ? WHERE id = ?", [name, savedPhone ? p.contact_phone : phone, p.id]);
    await logActivity({ source: "website", action: "member.profile_updated", actorType: "user", personId: p.id, summary: "Added contact details while requesting indicator access", details: { name, phone }, ip });
  }

  await exec(
    `INSERT INTO indicator_requests (person_id, tradingview_username, status, name, phone, email, requested_at)
     VALUES (?, ?, 'pending', ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE tradingview_username = VALUES(tradingview_username), status = 'pending', name = VALUES(name), phone = VALUES(phone),
       email = VALUES(email), requested_at = UTC_TIMESTAMP(), decided_at = NULL, decided_by = NULL, reject_reason = NULL,
       removed_at = NULL, removed_by = NULL, removed_reason = NULL`,
    [p.id, tv, name, phone, p.email],
  );
  await logActivity({
    source: "indicators",
    action: "indicators.requested",
    actorType: "user",
    personId: p.id,
    telegramId: p.telegram_id,
    summary: `Requested MTF indicator access for TradingView @${tv}`,
    details: { tradingview: tv, previous: current?.status ?? null },
    ip,
  });
  return ok({ status: "pending", tradingview: tv });
});
