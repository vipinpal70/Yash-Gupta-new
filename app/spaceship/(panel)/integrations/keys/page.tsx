import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { sendTestEmail } from "@/app/spaceship/(panel)/videos/actions";
import { AdminPage, Field, Flash, inputCls, Panel, Pill, Submit, type Search } from "@/components/spaceship/kit";
import SettingsForm from "@/components/spaceship/SettingsForm";
import { requireAdminPage } from "@/lib/auth/admin";
import { configuredSiteOrigin, headersOrigin } from "@/lib/community/origin";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { devEmailTarget } from "@/lib/videos/email";

export const dynamic = "force-dynamic";
export const metadata = { title: "API keys · Spaceship" };
const PATH = "/spaceship/integrations/keys";

/** Every other key the platform uses, where it is edited, and whether it is set. */
const ELSEWHERE: { label: string; keys: string[]; href: string; where: string }[] = [
  { label: "Video delivery bot token", keys: ["telegram.bot_token"], href: "/spaceship/videos/settings", where: "Exclusive videos → Settings" },
  { label: "5X Traders community bot token", keys: ["community.bot_token"], href: "/spaceship/vip/settings", where: "5X Traders → Settings" },
  { label: "Discord bot token + client secret", keys: ["discord.bot_token", "discord.client_secret"], href: "/spaceship/vip/settings", where: "5X Traders → Settings" },
  { label: "Elefin partner API token", keys: ["broker.elefin.api_token"], href: "/spaceship/integrations/brokers", where: "Brokers" },
  { label: "XM partners API token", keys: ["broker.xm.api_token"], href: "/spaceship/integrations/brokers", where: "Brokers" },
  { label: "CoinSwitch partner login", keys: ["broker.coinswitch.refresh_token"], href: "/spaceship/videos/settings", where: "Exclusive videos → Settings" },
];

export default async function KeysPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp, s, configured, here] = await Promise.all([requireAdminPage(), searchParams, getSettings(), configuredSiteOrigin(), headersOrigin()]);
  // API keys are sensitive: only super admins (admins.manage) see and change them.
  if (!can(admin, "admins.manage")) redirect("/spaceship");
  const perm = "admins.manage" as const;
  const dev = devEmailTarget(s);
  const devOnNoEmail = s["email.dev_mode"] === "1" && !(s["email.dev_email"] || "").trim();

  return (
    <AdminPage title="API keys" sub="Keys and service settings shared by the website, both bots and Spaceship. Secrets are never shown again after saving.">
      <Flash ok={sp.ok} err={sp.err} />

      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Panel
          title="Website"
          sub={
            s["site.public_url"]?.trim()
              ? `In use: ${configured}`
              : configured
                ? `Not set · using the old Discord address ${configured}`
                : `Not set · using ${here}`
          }
        >
          <SettingsForm
            path={PATH}
            perm={perm}
            editable
            settings={s}
            fields={[
              {
                key: "site.public_url",
                label: "Public website URL",
                type: "url",
                placeholder: "https://yashgupta.com",
                wide: true,
                hint: "https://…, no trailing slash. Used for the video bot webhook, Telegram Login, the Discord redirect and links in bot messages.",
              },
            ]}
          />
        </Panel>

        <Panel title="Telegram Gateway" sub="Phone verification codes">
          <SettingsForm
            path={PATH}
            perm={perm}
            editable
            settings={s}
            fields={[{ key: "telegram.gateway_token", label: "Gateway API token", wide: true, hint: "From gateway.telegram.org → API. Sends the 6-digit phone codes in the community bot questionnaire." }]}
          />
        </Panel>

        <Panel title="Email · Resend" sub="Sign-in and verification codes" className="xl:col-span-2">
          <SettingsForm
            path={PATH}
            perm={perm}
            editable
            settings={s}
            fields={[
              { key: "email.resend_api_key", label: "Resend API key", hint: "From resend.com → API Keys (sending access)." },
              { key: "email.from_email", label: "From email", placeholder: "no-reply@yourdomain.com", hint: "On a domain verified in Resend." },
              { key: "email.from_name", label: "From name", placeholder: "Yash Gupta" },
            ]}
          />
          <form action={sendTestEmail} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
            <input type="hidden" name="_path" value={PATH} />
            <Field label="Send a test email to" className="min-w-60 flex-1">
              <input name="to" type="email" required placeholder="you@example.com" className={inputCls} />
            </Field>
            <Submit variant="outline">Send test</Submit>
          </form>
          <p className="mt-3 text-[12px] text-muted">
            Whether Elefin logins need an email code, the code expiry and the email header are in{" "}
            <Link href="/spaceship/videos/settings" className="text-ink underline decoration-zinc-600 underline-offset-2 hover:text-[#f97316]">
              Exclusive videos → Settings
            </Link>
            .
          </p>
        </Panel>
      </div>

      <div id="dev-email" className="scroll-mt-16">
      <Panel
        title="Dev email mode"
        sub={dev ? `On · every email goes to ${dev.email}${dev.source === "env" ? " (DEV_EMAIL, npm run dev only)" : ""}` : "Off · emails go to the real recipients"}
        className={dev?.source === "spaceship" ? "border-[#f97316]/50" : undefined}
      >
        <p className="mb-3 text-[12px] leading-relaxed text-muted">
          For testing: while it’s on, every email the website sends, sign-in and verification codes included, goes to the dev email instead of the person it was meant for. It works on the live site too, so real members won’t receive their codes until you turn it off. Phone codes (Telegram Gateway) aren’t affected.
        </p>
        {devOnNoEmail && <p className="mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300">Dev email mode is on but no dev email is set, so emails still go to the real recipients.</p>}
        <SettingsForm
          path={PATH}
          perm={perm}
          editable
          settings={s}
          fields={[
            { key: "email.dev_mode", label: "Send every email to the dev email", type: "bool", hint: "Sign-in codes included. Works on the live site too." },
            { key: "email.dev_email", label: "Dev email", placeholder: "you@example.com", hint: "Receives every email while dev email mode is on. The subject shows who it was meant for." },
          ]}
        />
      </Panel>
      </div>

      <Panel title="Other keys" sub="Set on the page they belong to">
        <ul className="-my-1.5 divide-y divide-line">
          {ELSEWHERE.map((k) => {
            const set = k.keys.every((key) => !!s[key]?.trim());
            return (
              <li key={k.label} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                <span className="min-w-0 truncate">{k.label}</span>
                <span className="flex shrink-0 items-center gap-3">
                  <Pill text={set ? "Set" : "Not set"} tone={set ? "good" : "muted"} />
                  <Link href={k.href} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-[#f97316]">
                    {k.where} <ArrowRight className="size-3" aria-hidden />
                  </Link>
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>
    </AdminPage>
  );
}
