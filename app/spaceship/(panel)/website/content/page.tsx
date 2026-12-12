import { AdminPage, Flash, Panel, type Search } from "@/components/spaceship/kit";
import SettingsForm from "@/components/spaceship/SettingsForm";
import { requireAdminPage } from "@/lib/auth/admin";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
const PATH = "/spaceship/website/content";

export default async function ContentPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp, s] = await Promise.all([requireAdminPage(), searchParams, getSettings("site.")]);
  const editable = can(admin, "website.content");
  return (
    <AdminPage title="Website content" sub="Homepage text, numbers and links. Changes show on the website immediately.">
      <Flash ok={sp.ok} err={sp.err} />
      <Panel title="Homepage" sub="Hero text">
        <SettingsForm
          path={PATH}
          perm="website.content"
          editable={editable}
          settings={s}
          fields={[
            { key: "site.tagline", label: "Headline", wide: true },
            { key: "site.hero_text", label: "Text under the headline", type: "textarea" },
            { key: "site.announcement", label: "Announcement banner", wide: true, placeholder: "e.g. Traders’ Circle batch 3 opens on 15 January" },
          ]}
        />
      </Panel>
      <Panel title="Links" sub="Footer and contact buttons · empty hides one">
        <SettingsForm
          path={PATH}
          perm="website.content"
          editable={editable}
          settings={s}
          fields={[
            { key: "site.telegram_url", label: "Telegram", type: "url" },
            { key: "site.whatsapp_url", label: "WhatsApp", type: "url" },
            { key: "site.instagram_url", label: "Instagram", type: "url" },
            { key: "site.youtube_url", label: "YouTube", type: "url" },
            { key: "site.contact_email", label: "Contact email" },
            { key: "site.vip_bot_username", label: "Community bot username", placeholder: "Empty uses the 5X Traders bot" },
          ]}
        />
      </Panel>
    </AdminPage>
  );
}
