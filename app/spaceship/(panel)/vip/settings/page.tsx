import { ArrowUpRight, CheckCircle2, ExternalLink, Hash } from "lucide-react";
import Link from "next/link";
import CopyButton from "@/components/spaceship/CopyButton";
import { AdminPage, Field, Flash, inputCls, Panel, Submit, ViewOnly, type Search } from "@/components/spaceship/kit";
import { Badge, cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getSettings, maskSecret } from "@/lib/settings";
import { headersOrigin } from "@/lib/community/origin";
import { addToGroupUrl } from "@/lib/vip/channel";
import { discordRedirectUri, getVipConfig } from "@/lib/vip/config";
import { saveVipBasics, saveVipChannel, saveVipDiscord, saveVipRequirements, pickVipChannel } from "../actions";
import HintTip from "@/components/spaceship/HintTip";
import { CommunityBotPanel } from "@/components/spaceship/BotPanels";

export const metadata = { title: "5X Traders settings · Spaceship" };

type Rule = { rule_key: string; label: string; value: string; is_active: number };
type Meta = { title: string; unit?: string; step?: string; kind: "both" | "value" | "toggle"; hint?: string };

const RULE_META: Record<"elefin" | "xm", Record<string, Meta>> = {
  elefin: {
    min_deposit: { title: "Total deposits", unit: "$", step: "0.01", kind: "both" },
    min_balance: { title: "Account balance", unit: "$", step: "0.01", kind: "both" },
    min_lots: { title: "Lots traded", unit: "lots", step: "0.01", kind: "both" },
    min_trades: { title: "Trades placed", unit: "trades", step: "1", kind: "both" },
    last_trade_within_days: { title: "Last trade within", unit: "days", step: "1", kind: "both" },
  },
  xm: {
    min_lots: { title: "Lots traded in the window", unit: "lots", step: "0.01", kind: "both" },
    lots_window_days: { title: "Lots window", unit: "days", step: "1", kind: "value", hint: "Count lots traded in the last N days (1–365)" },
    reject_archived: { title: "Reject accounts XM has archived", kind: "toggle" },
    require_balance: { title: "Require a balance above XM’s threshold", kind: "toggle", hint: "The threshold agreed with XM; XM only says above / below" },
  },
};

function Toggle({ name, defaultChecked, label, hint, disabled }: { name: string; defaultChecked: boolean; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={cn("flex items-center gap-3 rounded-lg border border-line px-3.5 py-2.5", disabled && "opacity-70")}>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} disabled={disabled} className="size-3.5 shrink-0 accent-[#f97316]" />
      <span className="flex items-center gap-1.5 text-sm font-medium">
        {label}
        {hint && <HintTip text={hint} />}
      </span>
    </label>
  );
}

function RequirementsForm({ broker, rules, edit }: { broker: "elefin" | "xm"; rules: Rule[]; edit: boolean }) {
  const meta = RULE_META[broker];
  return (
    <form action={saveVipRequirements} className="grid gap-4">
      <input type="hidden" name="broker" value={broker} />
      <div className="divide-y divide-line rounded-2xl border border-line">
        {rules.map((r) => {
          const m = meta[r.rule_key] ?? { title: r.rule_key, kind: "both" as const };
          return (
            <div key={r.rule_key} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex items-center gap-3">
                {m.kind !== "value" ? (
                  <>
                    <input type="hidden" name={`t:${r.rule_key}`} value="1" />
                    <input type="checkbox" name={`a:${r.rule_key}`} defaultChecked={!!r.is_active} disabled={!edit} className="size-3.5 accent-[#f97316]" />
                  </>
                ) : (
                  <Hash className="size-3.5 text-muted" aria-hidden />
                )}
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {m.title}
                  <HintTip text={m.hint ?? r.label.replace("{{value}}", r.value)} />
                </span>
              </label>
              {m.kind !== "toggle" && (
                <div className="flex items-center gap-2 sm:w-48">
                  {m.unit === "$" && <span className="text-sm text-muted">$</span>}
                  <input
                    name={`v:${r.rule_key}`}
                    type="number"
                    min={r.rule_key === "lots_window_days" ? 1 : 0}
                    max={r.rule_key === "lots_window_days" ? 365 : undefined}
                    step={m.step ?? "any"}
                    defaultValue={r.value}
                    disabled={!edit}
                    aria-label={m.title}
                    className={`${inputCls} h-10 tabular-nums`}
                  />
                  {m.unit && m.unit !== "$" && <span className="text-sm text-muted">{m.unit}</span>}
                </div>
              )}
            </div>
          );
        })}
        {rules.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted">No requirements found. They’re created when the database is migrated.</p>}
      </div>
      {edit && (
        <div>
          <Submit>Save {broker === "xm" ? "XM" : "Elefin"} requirements</Submit>
        </div>
      )}
    </form>
  );
}

export default async function VipSettingsPage({ searchParams }: { searchParams: Search }) {
  const { ok, err } = await searchParams;
  const admin = await requireAdminPage();
  const edit = can(admin, "vip.settings");
  const [config, raw, elefinRules, xmRules, chats, here] = await Promise.all([
    getVipConfig(),
    getSettings(),
    rows<Rule>("SELECT rule_key, label, value, is_active FROM eligibility_rules WHERE product = 'vip' AND broker = 'elefin' ORDER BY sort_order, id"),
    rows<Rule>("SELECT rule_key, label, value, is_active FROM eligibility_rules WHERE product = 'vip' AND broker = 'xm' ORDER BY sort_order, id"),
    rows<{ chat_id: string; title: string | null; type: string | null; username: string | null; bot_status: string | null; updated_at: string }>(
      "SELECT chat_id, title, type, username, bot_status, updated_at FROM bot_chats WHERE type IN ('channel', 'supergroup', 'group') ORDER BY bot_status IN ('administrator', 'creator') DESC, updated_at DESC LIMIT 50",
    ),
    headersOrigin(),
  ]);
  const secretHint = (v: string) => (v ? `Saved (${maskSecret(v)}). Leave blank to keep it.` : "Not set yet");
  const redirect = discordRedirectUri(config, here);
  const addUrl = addToGroupUrl(config.bot.username);
  const activeElefin = elefinRules.filter((r) => r.is_active).length;

  return (
    <AdminPage
      title="5X Traders settings"
      sub="Discord, the Telegram group, the questionnaire and join requirements."
      actions={
        <Link href="/spaceship/vip/setup" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
          Check status <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      }
    >
      <Flash ok={ok} err={err} />
      {!edit && (
        <div className="rounded-2xl bg-soft px-4 py-3 text-sm text-body">
          <ViewOnly /> <span className="ml-2">Your account can see these settings but not change them (needs the “Edit VIP bot settings” permission).</span>
        </div>
      )}

      {/* ---------- Discord | Telegram ---------- */}
      <div className="grid items-stretch gap-3 xl:grid-cols-2">
        <div id="discord" className="flex scroll-mt-6 flex-col gap-3">
          <Panel title="Discord" sub="Verified people join with “Login with Discord”">
            <form action={saveVipDiscord} className="grid gap-3">
              <Toggle name="discord.enabled" defaultChecked={config.discord.enabled} disabled={!edit} label="Send verified people a Discord join button" />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Bot token" hint={secretHint(raw["discord.bot_token"])}>
                  <input name="discord.bot_token" type="password" autoComplete="off" placeholder={raw["discord.bot_token"] ? "•••••••• (unchanged)" : "Developer Portal → Bot → Reset Token"} disabled={!edit} className={`${inputCls} font-mono`} />
                </Field>
                <Field label="Client secret" hint={secretHint(raw["discord.client_secret"])}>
                  <input name="discord.client_secret" type="password" autoComplete="off" placeholder={raw["discord.client_secret"] ? "•••••••• (unchanged)" : "Developer Portal → OAuth2 → Client Secret"} disabled={!edit} className={`${inputCls} font-mono`} />
                </Field>
                <Field label="Server ID" hint="Right-click your server in Discord → Copy Server ID (turn on Developer Mode first)">
                  <input name="discord.guild_id" inputMode="numeric" defaultValue={raw["discord.guild_id"]} placeholder="123456789012345678" disabled={!edit} className={`${inputCls} font-mono`} />
                </Field>
                <Field label="Member role ID" hint="Optional. Role given to people the bot adds (right-click the role → Copy Role ID)">
                  <input name="discord.member_role_id" inputMode="numeric" defaultValue={raw["discord.member_role_id"]} placeholder="Optional" disabled={!edit} className={`${inputCls} font-mono`} />
                </Field>
                <Field label="Client ID" hint="Optional. Detected from the bot token; leave blank unless Setup says otherwise">
                  <input name="discord.client_id" inputMode="numeric" defaultValue={raw["discord.client_id"]} placeholder="Detected automatically" disabled={!edit} className={`${inputCls} font-mono`} />
                </Field>
              </div>
              {/* Old bot server address: kept as it is unless "Clear" is ticked (the website address lives in Settings → API keys). */}
              <input type="hidden" name="discord.public_url" value={raw["discord.public_url"] ?? ""} />
              {raw["discord.public_url"] && (
                <label className={cn("flex items-start gap-3 rounded-lg border border-warn/40 bg-warn-soft px-3.5 py-2.5 text-[12.5px]", !edit && "opacity-70")}>
                  <input type="checkbox" name="discord.clear_public_url" disabled={!edit} className="mt-0.5 size-3.5 shrink-0 accent-[#f97316]" />
                  <span>
                    <span className="font-semibold text-ink">Clear the old bot server address</span>{" "}
                    <code className="break-all font-mono text-[12px]">{raw["discord.public_url"]}</code>
                    <span className="block text-muted">No longer used: Discord logins now come back to the website. Tick and save to remove it.</span>
                  </span>
                </label>
              )}
              <div className="grid gap-1 rounded-md border border-line px-3 py-2 text-[12.5px]">
                <span className="text-muted">Redirect URL for Developer Portal → OAuth2 → Redirects</span>
                <span className="flex flex-wrap items-center gap-2">
                  <code className="break-all font-mono text-[12px] text-ink">{redirect}</code> <CopyButton value={redirect} />
                </span>
              </div>
              {edit && (
                <div className="flex flex-wrap items-center gap-3">
                  <Submit>Save Discord</Submit>
                  <span className="text-xs text-muted">Changing the token or server makes the bot reconnect.</span>
                </div>
              )}
            </form>
          </Panel>
          <Panel title="Start questionnaire" sub="Name and verified phone first">
            <form action={saveVipBasics} className="grid gap-5">
              <Toggle
                name="vip.questionnaire_enabled"
                defaultChecked={config.vip.questionnaire}
                disabled={!edit}
                label="Ask for name and phone first"
                hint="The phone is confirmed with a 6-digit code sent as a Telegram message through Telegram Gateway."
              />
              <div className={cn("flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm", config.telegram.gatewayToken ? "bg-gain-soft text-gain" : "bg-warn-soft text-warn")}>
                {config.telegram.gatewayToken ? <CheckCircle2 className="size-4" aria-hidden /> : null}
                {config.telegram.gatewayToken ? "Telegram Gateway token is set." : "The Telegram Gateway token isn’t set, so phone codes can’t be sent."}
                <Link href="/spaceship/integrations/keys" className="ml-auto font-semibold underline">
                  API keys
                </Link>
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Join link lifetime" hint="Minutes the Discord and channel join links stay valid">
                  <input name="vip.join_link_ttl_minutes" type="number" min={5} max={10080} step={1} required defaultValue={raw["vip.join_link_ttl_minutes"]} disabled={!edit} className={inputCls} />
                </Field>
                <Field label="Account checks per user" hint="Per Telegram user, per hour">
                  <input name="vip.max_checks_per_hour" type="number" min={1} max={1000} step={1} required defaultValue={raw["vip.max_checks_per_hour"]} disabled={!edit} className={inputCls} />
                </Field>
              </div>
              {edit && (
                <div>
                  <Submit>Save</Submit>
                </div>
              )}
            </form>
          </Panel>

          <div id="requirements" className="flex flex-1 scroll-mt-6 flex-col">
            <Panel
              className="flex-1"
              title="Elefin join requirements"
              sub={`Every ticked requirement must pass. ${activeElefin ? `${activeElefin} active.` : "None active: every affiliated client can join."}`}
            >
              <RequirementsForm broker="elefin" rules={elefinRules} edit={edit} />
            </Panel>
          </div>
        </div>

        <div id="channel" className="flex scroll-mt-6 flex-col gap-3">
          <CommunityBotPanel s={raw} editable={can(admin, "telegram.edit")} />

          <Panel title="Telegram group" sub="Personal join links, approved by the bot">
            <div className="grid gap-3">
              <ol className="grid gap-1.5 text-[12.5px] text-body">
                <li>
                  <span className="font-semibold text-ink">1.</span> Create a private group (no public @username).
                </li>
                <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    <span className="font-semibold text-ink">2.</span> Add {config.bot.username ? `@${config.bot.username}` : "the community bot"} as an admin with “Invite users via link” and “Ban users”.
                  </span>
                  {addUrl && (
                    <a href={addUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline decoration-zinc-600 underline-offset-2 hover:text-[#f97316]">
                      Add bot to group <ExternalLink className="size-3" aria-hidden />
                    </a>
                  )}
                </li>
                <li>
                  <span className="font-semibold text-ink">3.</span> Pick it below (it appears once the bot is an admin; refresh if needed).
                </li>
              </ol>

              <div className="divide-y divide-line rounded-md border border-line">
                {chats.length === 0 && <p className="px-3 py-4 text-center text-[12.5px] text-muted">No groups yet. Do step 2, then refresh this page.</p>}
                {chats.map((c) => {
                  const current = c.chat_id === config.channel.channelId;
                  const isAdmin = c.bot_status === "administrator" || c.bot_status === "creator";
                  return (
                    <div key={c.chat_id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
                          <span className="truncate">{c.title || "Untitled"}</span>
                          <Badge>{c.type}</Badge>
                          {c.username && <Badge tone="warn">public @{c.username}</Badge>}
                          {!isAdmin && <Badge tone="loss">bot is {c.bot_status ?? "not an admin"}</Badge>}
                          {current && <Badge tone="gain">In use</Badge>}
                        </div>
                        <div className="font-mono text-[11.5px] text-muted">{c.chat_id}</div>
                      </div>
                      {!current && edit && isAdmin && (
                        <form action={pickVipChannel}>
                          <input type="hidden" name="chat_id" value={c.chat_id} />
                          <Submit variant="outline">Use this one</Submit>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>

              <form action={saveVipChannel} className="grid gap-3 border-t border-line pt-3">
                <Toggle name="telegram.channel_enabled" defaultChecked={config.channel.enabled} disabled={!edit} label="Verified people can join the Telegram group" />
                <Field label="Group / chat ID" hint="Picked from the list above, or paste one like -1001234567890">
                  <input name="telegram.channel_id" defaultValue={config.channel.channelId} placeholder="-1001234567890" disabled={!edit} className={`${inputCls} font-mono`} />
                </Field>
                {edit && (
                  <div>
                    <Submit>Save group</Submit>
                  </div>
                )}
              </form>
            </div>
          </Panel>
          <Panel className="flex-1" title="XM join requirements" sub="Every ticked requirement must pass">
            <RequirementsForm broker="xm" rules={xmRules} edit={edit} />
          </Panel>
        </div>
      </div>


    </AdminPage>
  );
}
