import { exec } from "@/lib/db";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { cleanPhone } from "@/lib/indicators";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/**
 * Profile update: { fullName?, contactPhone? } (My account → Edit profile). These are the only fields members edit
 * themselves; the email and the CoinSwitch phone come from verified logins. The contact phone isn't verified.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const p = m.person;
  const body = await readJson<{ fullName?: unknown; contactPhone?: unknown }>(req);

  let name = p.full_name;
  if (body.fullName !== undefined) {
    const v = String(body.fullName ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
    if (v.length < 2 || v.length > 80) return fail("Enter your name (2–80 characters).", 400, { field: "fullName" });
    name = v;
  }
  let phone = p.contact_phone;
  if (body.contactPhone !== undefined) {
    const raw = String(body.contactPhone ?? "").trim();
    if (raw === "") phone = null;
    else {
      const v = cleanPhone(raw);
      if (!v) return fail("Enter a valid phone number, with the country code (for example +91 98765 43210).", 400, { field: "contactPhone" });
      phone = v;
    }
  }

  const changed: string[] = [];
  if (name !== p.full_name) changed.push("name");
  if (phone !== p.contact_phone) changed.push("phone number");
  if (changed.length) {
    await exec("UPDATE people SET full_name = ?, contact_phone = ? WHERE id = ?", [name, phone, p.id]);
    await logActivity({
      source: "website",
      action: "member.profile_updated",
      actorType: "user",
      personId: p.id,
      summary: `Changed their ${changed.join(" and ")}`,
      details: { name: { from: p.full_name, to: name }, phone: { from: p.contact_phone, to: phone } },
      ip: clientIp(req),
    });
  }
  return ok({ fullName: name, contactPhone: phone });
});
