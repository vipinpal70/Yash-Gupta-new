import { ImageResponse } from "next/og";
import QRCode from "qrcode";
import { getCashbackConfig } from "@/lib/cashback/config";
import { inr, usd } from "@/lib/cashback/format";
import { one } from "@/lib/db";
import { niceDate } from "@/lib/format";
import { fail } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { getMember } from "@/lib/member/session";
import { personLabel } from "@/lib/people";
import { getSetting, getSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/*
 * The member's cashback certificate as a PNG (1080 × 1350, made to share), like DWP's: lifetime cashback
 * earned (trading cashback + referral bonuses) in INR at the cashback.usd_inr_rate, the USD figure under it,
 * and the member's name, plus a QR code to the public /cashback page. ?download=1 sends it as an attachment.
 */

const BLUE = "#3b82f6";

/** ₹ drawn as a path (the bundled font has no rupee glyph). */
function Rupee({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: -size * 0.04, marginLeft: -size * 0.12 }}>
      <path d="M6 3h12" />
      <path d="M6 8h12" />
      <path d="m6 13 8.5 8" />
      <path d="M6 13h3" />
      <path d="M9 13c6.667 0 6.667-10 0-10" />
    </svg>
  );
}

/** A QR code as one SVG path (dark modules on a white card), so it renders inside ImageResponse without images. */
function Qr({ text, size }: { text: string; size: number }) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = modules.size;
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges">
      <path d={d} fill="#070b14" />
    </svg>
  );
}

export async function GET(req: Request) {
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const p = await one<{ since: string | null; name: string | null; n: number }>(
    "SELECT MIN(COALESCE(consent_at, created_at)) AS since, MIN(name) AS name, COUNT(*) AS n FROM cashback_participants WHERE person_id = ?",
    [m.person.id],
  );
  if (!p || !Number(p.n)) return fail("Join cashback to get a certificate.", 404);
  const earned = Number((await one<{ v: number }>("SELECT COALESCE(SUM(amount), 0) AS v FROM cashback_transactions WHERE person_id = ? AND type IN ('add', 'refer')", [m.person.id]))?.v ?? 0);
  const [cfg, site] = await Promise.all([getCashbackConfig(), getSiteSettings()]);
  const name = m.person.full_name || p.name || personLabel(m.person);
  const rupees = inr(earned * cfg.inrRate).replace(/^₹\s?/, "");
  const certNo = `YG-CB-${String(m.person.id).padStart(5, "0")}`;
  const download = new URL(req.url).searchParams.get("download") === "1";
  const origin = (await getSetting("site.public_url")).trim().replace(/\/+$/, "") || "https://yash.partnex.in";
  const link = `${origin}/cashback`;

  await logActivity({ source: "cashback", action: "cashback.certificate", actorType: "user", personId: m.person.id, summary: `Opened the cashback certificate (${usd(earned)})` });

  const image = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#070b14", color: "#ffffff", padding: 72, position: "relative", fontFamily: "Geist" }}>
        <div style={{ position: "absolute", top: -260, right: -220, width: 760, height: 760, borderRadius: 760, background: "radial-gradient(circle, rgba(37,99,235,0.55), rgba(37,99,235,0) 70%)", display: "flex" }} />
        <div style={{ position: "absolute", bottom: -300, left: -240, width: 720, height: 720, borderRadius: 720, background: "radial-gradient(circle, rgba(59,130,246,0.25), rgba(59,130,246,0) 70%)", display: "flex" }} />
        <div style={{ position: "absolute", top: 28, left: 28, right: 28, bottom: 28, border: "1px solid rgba(255,255,255,0.12)", borderRadius: 36, display: "flex" }} />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", fontSize: 34, letterSpacing: 8, textTransform: "uppercase" }}>{site.name || "The Trader Circle"}</div>
          <div style={{ display: "flex", fontSize: 22, color: "rgba(255,255,255,0.55)", letterSpacing: 2 }}>{certNo}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 150 }}>
          <div style={{ display: "flex", fontSize: 30, color: BLUE, letterSpacing: 6, textTransform: "uppercase" }}>Cashback certificate</div>
          <div style={{ display: "flex", fontSize: 34, color: "rgba(255,255,255,0.7)", marginTop: 26 }}>Total cashback earned</div>
          <div style={{ display: "flex", alignItems: "center", marginTop: 18 }}>
            <Rupee size={104} />
            <div style={{ display: "flex", fontSize: 150, letterSpacing: -6, lineHeight: 1 }}>{rupees}</div>
          </div>
          <div style={{ display: "flex", fontSize: 44, color: BLUE, marginTop: 22 }}>{usd(earned)} USD</div>
        </div>

        <div style={{ display: "flex", height: 1, background: "rgba(255,255,255,0.14)", marginTop: 90 }} />

        <div style={{ display: "flex", flexDirection: "column", marginTop: 60 }}>
          <div style={{ display: "flex", fontSize: 28, color: "rgba(255,255,255,0.6)" }}>Awarded to</div>
          <div style={{ display: "flex", fontSize: 66, marginTop: 12, letterSpacing: -1.5 }}>{name.length > 28 ? `${name.slice(0, 27)}…` : name}</div>
          <div style={{ display: "flex", fontSize: 26, color: "rgba(255,255,255,0.55)", marginTop: 18, lineHeight: 1.4 }}>
            Cashback on trading commission, earned through Elefin under Yash Gupta’s partner link.
          </div>
        </div>

        <div style={{ display: "flex", marginTop: "auto", justifyContent: "space-between", alignItems: "flex-end" }}>
          <div style={{ display: "flex", gap: 64 }}>
            {[
              ["Member since", niceDate(p.since)],
              ["Issued", niceDate(new Date())],
              ["Broker", "Elefin"],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 22, color: "rgba(255,255,255,0.5)" }}>{k}</div>
                <div style={{ display: "flex", fontSize: 30, marginTop: 6 }}>{v}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div style={{ display: "flex", background: "#ffffff", padding: 14, borderRadius: 20 }}>
              <Qr text={link} size={168} />
            </div>
            <div style={{ display: "flex", fontSize: 19, color: "rgba(255,255,255,0.55)", marginTop: 14 }}>{link.replace(/^https?:\/\//, "")}</div>
          </div>
        </div>
      </div>
    ),
    { width: 1080, height: 1350 },
  );

  const headers = new Headers(image.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Content-Disposition", `${download ? "attachment" : "inline"}; filename="cashback-certificate.png"`);
  return new Response(image.body, { status: 200, headers });
}
