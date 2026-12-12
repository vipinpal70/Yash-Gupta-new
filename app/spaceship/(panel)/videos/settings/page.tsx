import Link from "next/link";
import { AdminPage, Field, Flash, inputCls, Panel, StatusPill, Submit, ViewOnly } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { BROKERS, type Broker } from "@/lib/people";
import { can } from "@/lib/permissions";
import { flag, getSettings, maskSecret } from "@/lib/settings";
import { saveVideoRules, saveVideoSettings } from "../actions";
import HintTip from "@/components/spaceship/HintTip";
import { VideoBotPanel } from "@/components/spaceship/BotPanels";

export const dynamic = "force-dynamic";

type Rule = { broker: Broker; rule_key: string; label: string; value: string; is_active: number };

function Check({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-center gap-3 rounded-lg border border-line px-3.5 py-2.5">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-3.5 shrink-0 accent-[#f97316]" />
      <span className="flex items-center gap-1.5 text-sm font-medium">
        {label}
        {hint && <HintTip text={hint} />}
      </span>
    </label>
  );
}

export default async function VideoSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const [{ ok, err }, admin, s, rules] = await Promise.all([
    searchParams,
    requireAdminPage(),
    getSettings(),
    rows<Rule>("SELECT broker, rule_key, label, value, is_active FROM eligibility_rules WHERE product = 'videos' ORDER BY FIELD(broker, 'elefin', 'xm', 'coinswitch'), sort_order, id"),
  ]);
  const edit = can(admin, "videos.settings");
  const ro = !edit;
  const actions = (section: string) =>
    edit ? (
      <div className="flex justify-end border-t border-line pt-4">
        <input type="hidden" name="_section" value={section} />
        <Submit>Save</Submit>
      </div>
    ) : null;
  const byBroker = (["elefin", "xm", "coinswitch"] as Broker[]).map((b) => ({ broker: b, rules: rules.filter((r) => r.broker === b) })).filter((g) => g.rules.length);

  return (
    <AdminPage title="Video settings" sub="Rules and messages for exclusive videos.">
      <Flash ok={ok} err={err} />

      <div className="grid items-stretch gap-3 xl:grid-cols-2">
        <div id="col-left" className="flex flex-col gap-3">
          <VideoBotPanel s={s} editable={can(admin, "telegram.edit")} />
          <Panel className="flex-1" title="Eligibility" sub="What unlocks the videos" right={ro && <ViewOnly />}>
            <form action={saveVideoRules} className="grid gap-5">
              <fieldset disabled={ro} className="grid gap-5">
                {byBroker.map((g) => (
                  <div key={g.broker}>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted">{BROKERS[g.broker]}</h3>
                    <div className="grid gap-2 md:grid-cols-2">
                      {g.rules.map((r) => {
                        const name = `${r.broker}.${r.rule_key}`;
                        const isFlag = r.rule_key.startsWith("require_") || r.rule_key.startsWith("reject_");
                        return (
                          <div key={name} className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 py-1.5">
                            <input type="hidden" name={`rule:${name}:present`} value="1" />
                            <input type="checkbox" name={`rule:${name}:active`} defaultChecked={!!r.is_active} aria-label={`Use rule: ${r.label}`} className="size-3.5 shrink-0 accent-[#f97316]" />
                            <span className="min-w-0 flex-1 text-[13px]">{r.label.replace("{{value}}", isFlag ? "" : "N").replace(/\s+/g, " ")}</span>
                            {isFlag ? (
                              <input type="hidden" name={`rule:${name}:value`} value={r.value || "1"} />
                            ) : (
                              <input
                                name={`rule:${name}:value`}
                                inputMode="decimal"
                                defaultValue={r.value}
                                aria-label={`Value for ${r.label}`}
                                className="h-8 w-20 shrink-0 rounded-md border border-line bg-white px-2.5 text-right text-[13px] tabular-nums outline-none focus:border-accent"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <p className="text-xs text-muted">
                  XM “under your partner link” is always required. CoinSwitch accounts must carry one of your referral codes (Settings → Brokers).
                </p>
              </fieldset>
              {edit && (
                <div className="flex justify-end border-t border-line pt-4">
                  <Submit>Save rules</Submit>
                </div>
              )}
            </form>
          </Panel>
        </div>
        <div id="col-right" className="flex flex-col gap-3">
          <Panel title="Page" sub="/exclusive" right={ro && <ViewOnly />}>
            <form action={saveVideoSettings} className="grid gap-4">
              <fieldset disabled={ro} className="grid gap-4">
                <Check name="videos.enabled" label="Show the exclusive videos page" hint="When off, /exclusive says the series is closed and the menu link is hidden." defaultChecked={flag(s["videos.enabled"])} />
                <Field label="Title">
                  <input name="videos.title" required maxLength={120} defaultValue={s["videos.title"]} className={inputCls} />
                </Field>
                <Field label="Subtitle">
                  <textarea name="videos.subtitle" rows={2} maxLength={400} defaultValue={s["videos.subtitle"]} className={`${inputCls} h-auto py-2.5`} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Public page address" hint="e.g. https://yourdomain.com/exclusive. The bot links here when someone isn’t verified yet.">
                    <input name="videos.page_url" type="url" placeholder="https://…/exclusive" defaultValue={s["videos.page_url"] ?? ""} className={inputCls} />
                  </Field>
                  <Field label="Support link" hint="Shown as “Need help?” on the page and by the bot. Empty uses the site’s Telegram link.">
                    <input name="videos.support_url" type="url" placeholder="https://t.me/…" defaultValue={s["videos.support_url"] ?? ""} className={inputCls} />
                  </Field>
                </div>
              </fieldset>
              {actions("page")}
            </form>
          </Panel>
          <Panel title="Delivery" sub="How videos are sent on Telegram" right={ro && <ViewOnly />}>
            <form action={saveVideoSettings} className="grid gap-4">
              <fieldset disabled={ro} className="grid gap-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Check name="videos.allow_redelivery" label="Members can request a video again" hint="Per video. When off, each video is sent once (admins can reset). New videos can always be requested." defaultChecked={flag(s["videos.allow_redelivery"])} />
                  <Check name="videos.protect_content" label="Protect delivered videos" hint="Members can’t forward or save the videos in Telegram." defaultChecked={flag(s["videos.protect_content"])} />
                </div>
                <Field label="Re-delivery cooldown (minutes)" hint="How long after receiving a video a member must wait to request that video again. 0 = no wait.">
                  <input name="videos.redelivery_cooldown_minutes" type="number" min={0} defaultValue={s["videos.redelivery_cooldown_minutes"]} className={`${inputCls} sm:max-w-xs`} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Message before the videos" hint="Sent before “Get all”. HTML allowed (<b>, <i>, <a href>). Empty = none.">
                    <textarea name="videos.intro_message" rows={4} defaultValue={s["videos.intro_message"]} className={`${inputCls} h-auto py-2.5`} />
                  </Field>
                  <Field label="Message after the videos" hint="Sent after “Get all”. HTML allowed. Empty = none.">
                    <textarea name="videos.outro_message" rows={4} defaultValue={s["videos.outro_message"]} className={`${inputCls} h-auto py-2.5`} />
                  </Field>
                </div>
              </fieldset>
              {actions("delivery")}
            </form>
          </Panel>
          <Panel className="flex-1" title="Email verification" sub="6-digit code for Elefin logins (Resend)" right={ro && <ViewOnly />}>
            <form action={saveVideoSettings} className="grid gap-4">
              <fieldset disabled={ro} className="grid gap-4">
                <Check name="email.otp_enabled" label="Require an email code for Elefin" hint="Needs the Resend API key and From email (Settings → API keys)." defaultChecked={flag(s["email.otp_enabled"])} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Email header" hint="Text in the dark banner of the code email. Empty uses the site name.">
                    <input name="email.header" maxLength={80} defaultValue={s["email.header"] ?? ""} className={inputCls} />
                  </Field>
                  <Field label="Code expiry (minutes)" hint="1 to 60. A new code cancels the previous one.">
                    <input name="email.otp_expiry_minutes" type="number" min={1} max={60} defaultValue={s["email.otp_expiry_minutes"]} className={inputCls} />
                  </Field>
                </div>
              </fieldset>
              {actions("email")}
            </form>
            <p className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[12px] text-muted">
              <StatusPill status={s["email.resend_api_key"] && s["email.from_email"] ? "active" : "unverified"} />
              Resend API key, sender and the test email are in
              <Link href="/spaceship/integrations/keys" className="text-ink underline decoration-zinc-600 underline-offset-2 hover:text-[#f97316]">Settings → API keys</Link>
            </p>
          </Panel>
        </div>
      </div>
    </AdminPage>
  );
}
