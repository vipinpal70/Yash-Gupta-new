import Link from "next/link";
import { AdminPage, Flash, Panel, ViewOnly, type Search } from "@/components/spaceship/kit";
import SettingsForm from "@/components/spaceship/SettingsForm";
import { requireAdminPage } from "@/lib/auth/admin";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const PATH = "/spaceship/newsletter/settings";

export default async function NewsletterSettingsPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp, s] = await Promise.all([requireAdminPage(), searchParams, getSettings()]);
  const edit = can(admin, "newsletter.settings");
  const form = { path: PATH, perm: "newsletter.settings" as const, editable: edit, settings: s };

  return (
    <AdminPage title="Newsletter settings" sub="When each newsletter goes out, who previews it, and how fast it sends.">
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <div className="grid gap-3">
          <Panel title="Trade results" sub="Verified trades of the previous Monday–Sunday week, from verifiedtrades.thetradercircle.com. Send it on Monday or Tuesday so the week is fresh." right={!edit && <ViewOnly />}>
            <SettingsForm
              {...form}
              fields={[
                { key: "newsletter.trades_enabled", label: "Send automatically", type: "bool" },
                { key: "newsletter.trades_day", label: "Day (sun … sat)", placeholder: "tue" },
                { key: "newsletter.trades_time", label: "Time (24-hour, IST)", placeholder: "10:00" },
                { key: "newsletter.lot_size", label: "Lot size for P&L", type: "number" },
              ]}
            />
          </Panel>
          <Panel title="Week ahead" sub="US events from Forex Factory, market headlines and AI commentary for the current Monday–Sunday week, or the next one when it goes out on a Sunday." right={!edit && <ViewOnly />}>
            <SettingsForm
              {...form}
              fields={[
                { key: "newsletter.week_enabled", label: "Send automatically", type: "bool" },
                { key: "newsletter.week_day", label: "Day (sun … sat)", placeholder: "mon" },
                { key: "newsletter.week_time", label: "Time (24-hour, IST)", placeholder: "07:00" },
                { key: "newsletter.ai_model", label: "AI model", placeholder: "Same as the support assistant" },
              ]}
            />
            <p className="mt-3 border-t border-line pt-3 text-[12px] text-muted">
              The AI uses the API key in{" "}
              <Link href="/spaceship/support/settings" className="text-ink underline decoration-zinc-600 underline-offset-2">
                Support → AI &amp; settings
              </Link>
              . Without one, standard text is used. Forex Factory publishes the next week’s calendar on Sunday ≈ 10:30 AM IST: a Sunday edition sent earlier waits for it.
            </p>
          </Panel>
          <Panel title="Traders Marathon section" right={!edit && <ViewOnly />}>
            <SettingsForm
              {...form}
              fields={[
                { key: "newsletter.marathon_enabled", label: "Show in both newsletters", type: "bool" },
                { key: "newsletter.marathon_next_batch", label: "Next batch (YYYY-MM-DD)", placeholder: "2027-01-18" },
                { key: "newsletter.marathon_fee", label: "Programme fee" },
                { key: "newsletter.marathon_url", label: "Button link", type: "url" },
              ]}
            />
          </Panel>
        </div>
        <div className="grid gap-3">
          <Panel title="Previews and sending" right={!edit && <ViewOnly />}>
            <SettingsForm
              {...form}
              fields={[
                { key: "newsletter.preview_hours", label: "Build and preview (hours before)", type: "number" },
                { key: "newsletter.preview_emails", label: "Preview addresses", placeholder: "you@example.com, team@example.com", wide: true },
                { key: "newsletter.daily_limit", label: "Daily sending limit", type: "number" },
                { key: "newsletter.send_interval_seconds", label: "Seconds between emails", type: "number" },
                { key: "newsletter.verified_only", label: "Only verified emails", type: "bool" },
                { key: "newsletter.from_name", label: "Sender name" },
                { key: "newsletter.site_url", label: "Website address", type: "url", placeholder: "Empty = site.public_url" },
              ]}
            />
            <p className="mt-3 border-t border-line pt-3 text-[12px] text-muted">
              The sending mailbox and its password are in the server’s .env (SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER, SMTP_PORT), not here. GoDaddy Professional Email sends at most 500 emails a day over SMTP, counting previews, tests and any other mail from that mailbox, so keep the limit a little below 500. Members over the limit get the newsletter the next day, in a random order each time so it isn’t always the same people.
            </p>
          </Panel>
        </div>
      </div>
    </AdminPage>
  );
}
