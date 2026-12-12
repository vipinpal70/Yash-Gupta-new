import { PlugZap } from "lucide-react";
import { testBroker } from "@/app/spaceship/actions";
import {
  AdminPage,
  Flash,
  Panel,
  Submit,
  type Search,
} from "@/components/spaceship/kit";
import SettingsForm from "@/components/spaceship/SettingsForm";
import { requireAdminPage } from "@/lib/auth/admin";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import HintTip from "@/components/spaceship/HintTip";
import CsPartnerPanel from "@/components/spaceship/videos/CsPartnerPanel";

export const dynamic = "force-dynamic";
const PATH = "/spaceship/integrations/brokers";

function Test({ broker }: { broker: string }) {
  return (
    <form action={testBroker}>
      <input type="hidden" name="broker" value={broker} />
      <Submit variant="outline">
        <PlugZap className="size-4" /> Test connection
      </Submit>
    </form>
  );
}

export default async function BrokersPage({
  searchParams,
}: {
  searchParams: Search;
}) {
  const [admin, sp, s] = await Promise.all([
    requireAdminPage(),
    searchParams,
    getSettings("broker."),
  ]);
  const editable = can(admin, "brokers.edit");
  return (
    <AdminPage
      title="Brokers"
      sub="API access and referral links, shared by 5X Traders, exclusive videos and the website."
    >
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Panel
          title="Elefin"
          sub="Verify by email"
          right={<Test broker="elefin" />}
        >
          <SettingsForm
            path={PATH}
            perm="brokers.edit"
            editable={editable}
            quiet
            settings={s}
            fields={[
              {
                key: "broker.elefin.enabled",
                label: "Enabled",
                type: "bool",
              },
              {
                key: "broker.elefin.api_base",
                label: "API base URL",
                type: "url",
                placeholder: "https://…/api/v1",
              },
              { key: "broker.elefin.api_token", label: "API token" },
              {
                key: "broker.elefin.signup_url",
                label: "Referral link",
                type: "url",
                wide: true,
                placeholder: "https://partners.elefin.com/go/…",
                hint: "Shown on the login and connect forms as “Not an Elefin client yet? Open an Elefin account”, and sent by the bots to people who aren’t under your link.",
              },
            ]}
          />
        </Panel>
        <Panel
          title="XM"
          sub="Verify by MT5 account ID"
          right={<Test broker="xm" />}
        >
          <SettingsForm
            path={PATH}
            perm="brokers.edit"
            editable={editable}
            quiet
            settings={s}
            fields={[
              {
                key: "broker.xm.enabled",
                label: "Enabled",
                type: "bool",
              },
              { key: "broker.xm.api_base", label: "API base URL", type: "url" },
              { key: "broker.xm.api_token", label: "API token" },
              {
                key: "broker.xm.signup_url",
                label: "Referral link",
                type: "url",
                wide: true,
                placeholder: "https://clicks.pipaffiliates.com/c?…",
                hint: "Shown on the login and connect forms as “Not an XM client yet? Open an XM account”, and sent by the bots to people who aren’t under your link.",
              },
            ]}
          />
        </Panel>
        <Panel
          title="CoinSwitch"
          sub="Verify by phone, SMS code and PIN"
        >
          <SettingsForm
            path={PATH}
            perm="brokers.edit"
            editable={editable}
            quiet
            settings={s}
            fields={[
              {
                key: "broker.coinswitch.enabled",
                label: "Enabled",
                type: "bool",
              },
              {
                key: "broker.coinswitch.ref_code",
                label: "Referral code(s)",
                placeholder: "qXSfkqh",
                hint: "Accounts referred with these codes count as yours. Comma separated, case-sensitive.",
              },
              {
                key: "broker.coinswitch.signup_url",
                label: "Referral link",
                type: "url",
                wide: true,
                placeholder: "https://coinswitch.co/pro/signup?code=…",
                hint: "Shown on the login and connect forms as “Not a CoinSwitch client yet? Open a CoinSwitch account”, and sent by the bots to people who aren’t under your link.",
              },
            ]}
          />
        </Panel>
        <Panel
          title={
            <>
              CoinSwitch partner login
              <HintTip
                icon="help"
                text="Your own CoinSwitch partner (affiliate) account, not a member’s. Used only to sync the list of people who signed up with your referral code, so Exclusive videos → Members can block or unblock them in bulk. Members don’t need it to verify or log in. The PIN is never stored."
              />
            </>
          }
          sub="Lead sync only"
        >
          <CsPartnerPanel canEdit={editable} />
        </Panel>
      </div>
    </AdminPage>
  );
}
