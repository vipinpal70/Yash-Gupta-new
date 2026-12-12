import { Bot, Plug, Unplug } from "lucide-react";
import { testTelegramBot } from "@/app/spaceship/actions";
import { connectVideoBotWebhook, disconnectVideoBotWebhook, testCommunityBot } from "@/app/spaceship/bot-actions";
import CopyButton from "@/components/spaceship/CopyButton";
import { Panel, StatusPill, Submit } from "@/components/spaceship/kit";
import SettingsForm from "@/components/spaceship/SettingsForm";
import { configuredSiteOrigin, headersOrigin } from "@/lib/community/origin";
import { getVideoWebhookStatus } from "@/lib/community/videoWebhook";
import { ago, niceDateTime } from "@/lib/format";
import type { Settings } from "@/lib/settings";
import { gatewayLabel, getHeartbeat } from "@/lib/vip/heartbeat";

/*
 * The two Telegram bots, each shown in its own product's settings:
 *   VideoBotPanel      Exclusive videos → Settings   (telegram.bot_token, website webhook, "Log in with Telegram")
 *   CommunityBotPanel  5X Traders → Settings          (community.bot_token, its own process with long polling)
 */

export const VIDEO_BOT_PATH = "/spaceship/videos/settings";
export const COMMUNITY_BOT_PATH = "/spaceship/vip/settings";

function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] items-start gap-3 py-1.5 text-[13px]">
      <span className="text-muted">{k}</span>
      <span className="min-w-0 break-words text-ink">{children}</span>
    </div>
  );
}

function CopyLine({ k, value }: { k: string; value: string }) {
  return (
    <Line k={k}>
      <span className="inline-flex flex-wrap items-center gap-2">
        <code className="break-all rounded border border-line px-1.5 py-0.5 font-mono text-[12px]">{value}</code> <CopyButton value={value} />
      </span>
    </Line>
  );
}

function SameTokenWarning({ s }: { s: Settings }) {
  if (!s["community.bot_token"] || s["community.bot_token"] !== s["telegram.bot_token"]) return null;
  return (
    <div className="mb-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-300">
      The community bot and the video delivery bot have the same token. Create a second bot in @BotFather: the video bot runs on the website webhook, the community bot with long polling,
      and one bot can’t do both.
    </div>
  );
}

const TestButton = ({ action }: { action: (form: FormData) => Promise<void> }) => (
  <form action={action}>
    <Submit variant="outline">
      <Bot className="size-4" /> Test bot
    </Submit>
  </form>
);

export async function VideoBotPanel({ s, editable }: { s: Settings; editable: boolean }) {
  const [configured, here] = await Promise.all([configuredSiteOrigin(), headersOrigin()]);
  const webhook = await getVideoWebhookStatus(configured || here);
  const videoBot = s["telegram.bot_username"];
  return (
    <Panel title="Video delivery bot" sub={videoBot ? `@${videoBot}` : "Not tested yet"} right={editable && <TestButton action={testTelegramBot} />}>
      <SameTokenWarning s={s} />
      <SettingsForm
        path={VIDEO_BOT_PATH}
        perm="telegram.edit"
        editable={editable}
        settings={s}
        fields={[
          { key: "telegram.bot_token", label: "Bot token", hint: "From @BotFather. Sends the videos, answers /start and /videos, and handles “Log in with Telegram”." },
          { key: "telegram.test_chat_id", label: "Test chat ID", hint: "Your own Telegram user ID; test copies of videos go here" },
        ]}
      />

      <div className="mt-4 border-t border-line pt-3">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-ink">Webhook</span>
          <StatusPill status={!webhook.configured ? "off" : webhook.error ? "error" : webhook.connected ? "ok" : webhook.url ? "warning" : "pending"} />
        </div>
        {!webhook.configured ? (
          <p className="text-[13px] text-muted">Save the bot token first.</p>
        ) : (
          <div className="divide-y divide-line">
            <CopyLine k="Webhook URL" value={webhook.expected} />
            <Line k="Telegram has">
              {webhook.error ? <span className="text-red-300">{webhook.error}</span> : webhook.url ? <code className="break-all font-mono text-[12px]">{webhook.url}</code> : "No webhook (the bot doesn’t answer messages)"}
            </Line>
            {webhook.url && !webhook.connected && !webhook.error && (
              <Line k="">
                <span className="text-amber-300">{webhook.url === webhook.expected ? "The secret isn’t saved here. Connect again." : "Points somewhere else. Connect to move it to this website."}</span>
              </Line>
            )}
            <Line k="Pending updates">{webhook.pending}</Line>
            {webhook.lastError && (
              <Line k="Last error">
                <span className="text-red-300">{webhook.lastError}</span> <span className="text-muted">· {niceDateTime(webhook.lastErrorAt)}</span>
              </Line>
            )}
          </div>
        )}
        {editable && webhook.configured && (
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={connectVideoBotWebhook}>
              <Submit variant="primary">
                <Plug className="size-4" /> {webhook.connected ? "Reconnect webhook" : "Connect webhook"}
              </Submit>
            </form>
            {webhook.url && (
              <form action={disconnectVideoBotWebhook}>
                <Submit variant="danger">
                  <Unplug className="size-4" /> Disconnect
                </Submit>
              </form>
            )}
          </div>
        )}
        <p className="mt-2 text-[11.5px] text-zinc-500">
          Needs a public HTTPS address (Settings → API keys). The webhook also powers “Log in with Telegram”: members tap Start in the bot and confirm.
        </p>
      </div>
    </Panel>
  );
}

export async function CommunityBotPanel({ s, editable }: { s: Settings; editable: boolean }) {
  const hb = await getHeartbeat();
  const communityBot = s["community.bot_username"];
  const hbState = !hb.at ? "no heartbeat" : !hb.online ? "offline" : hb.bot.state === "running" ? "running" : hb.bot.state;
  return (
    <Panel title="Telegram bot" sub={communityBot ? `@${communityBot}` : "Not tested yet"} right={editable && <TestButton action={testCommunityBot} />}>
      <SameTokenWarning s={s} />
      <SettingsForm
        path={COMMUNITY_BOT_PATH}
        perm="telegram.edit"
        editable={editable}
        settings={s}
        fields={[
          {
            key: "community.bot_token",
            label: "Bot token",
            wide: true,
            hint: "From @BotFather, a different bot from the video bot. Verifies people, gives join links and approves group join requests (it must be an admin of the group).",
          },
        ]}
      />
      <div className="mt-4 border-t border-line pt-3">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-ink">Bot process</span>
          <StatusPill status={hbState === "running" ? "running" : hbState === "no heartbeat" ? "pending" : hbState === "offline" ? "error" : hbState} />
        </div>
        <div className="divide-y divide-line">
          <Line k="Last heartbeat">{hb.at ? `${ago(hb.at)} · ${niceDateTime(hb.at)}` : "Never. The bot isn’t running yet."}</Line>
          {hb.startedAt && <Line k="Running since">{niceDateTime(hb.startedAt)}</Line>}
          {hb.bot.username && <Line k="Running as">@{hb.bot.username}</Line>}
          {hb.bot.error && (
            <Line k="Bot error">
              <span className="text-red-300">{hb.bot.error}</span>
            </Line>
          )}
          <Line k="Discord members">
            <span className={hb.gateway.state === "error" ? "text-red-300" : undefined}>{hb.at ? gatewayLabel(hb.gateway) : "–"}</span>
            {hb.gateway.lastSyncAt ? <span className="text-muted"> · last sync {ago(hb.gateway.lastSyncAt)}</span> : null}
          </Line>
        </div>
        <p className="mt-2 text-[11.5px] text-zinc-500">Runs as its own process (5x-traders-community-bot/). After changing the token, restart it. Full checks: 5X Traders → Setup &amp; status.</p>
      </div>
    </Panel>
  );
}
