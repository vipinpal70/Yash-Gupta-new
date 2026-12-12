import { FileText, PlugZap, RotateCcw, Save } from "lucide-react";
import { AdminPage, btnCls, Flash, inputCls, Panel, Pill, ViewOnly, type Search } from "@/components/spaceship/kit";
import SettingsForm, { type SettingField } from "@/components/spaceship/SettingsForm";
import { requireAdminPage } from "@/lib/auth/admin";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { liveFacts } from "@/lib/support/ai";
import { aiReady, defaultPrompt, getSupportConfig } from "@/lib/support/config";
import { savePrompt, testAi } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Support settings · Spaceship" };

const WIDGET: SettingField[] = [
  { key: "support.enabled", label: "Show the support button on the website", type: "bool" },
  { key: "support.greeting", label: "Widget heading" },
  { key: "support.subjects", label: "Ticket categories (one per line)", type: "textarea", wide: true },
];

const AI: SettingField[] = [
  { key: "support.ai_enabled", label: "Show Ask AI in the support widget", type: "bool" },
  { key: "support.ai_vision", label: "Send attached images to the AI", type: "bool" },
  { key: "support.ai_api_key", label: "AIMLAPI key", type: "secret" },
  { key: "support.ai_model", label: "Model", placeholder: "gpt-4o-mini" },
  { key: "support.ai_base_url", label: "API address", type: "url" },
  { key: "support.ai_max_replies", label: "Most Ask AI questions per member per hour", type: "number" },
];

export default async function SupportSettingsPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp] = await Promise.all([requireAdminPage(), searchParams]);
  const [s, cfg, fallback, facts] = await Promise.all([getSettings("support."), getSupportConfig(), defaultPrompt(), liveFacts().catch(() => "(couldn’t load)")]);
  const edit = can(admin, "support.settings");
  const custom = cfg.ai.customPrompt.trim();
  const prompt = custom || fallback;
  const path = "/spaceship/support/settings";

  return (
    <AdminPage title="Support: AI & settings" sub="The support widget on the website: tickets (answered by the team) and Ask AI (AIMLAPI through the OpenAI SDK).">
      <Flash ok={sp.ok} err={sp.err} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="AI assistant" right={<Pill text={aiReady(cfg) ? "Live" : cfg.ai.enabled ? "No API key" : "Off"} tone={aiReady(cfg) ? "good" : cfg.ai.enabled ? "bad" : "muted"} />}>
          <SettingsForm fields={AI} settings={s} path={path} perm="support.settings" editable={edit} />
          {edit && (
            <form action={testAi} className="mt-3 border-t border-line pt-3">
              <button type="submit" className={btnCls.outline}>
                <PlugZap className="size-4" aria-hidden /> Test the connection
              </button>
              <span className="ml-3 text-[12px] text-muted">Save first. The key can also come from the AIMLAPI_KEY environment variable.</span>
            </form>
          )}
        </Panel>
        <Panel title="Widget">
          <SettingsForm fields={WIDGET} settings={s} path={path} perm="support.settings" editable={edit} />
        </Panel>
      </div>

      <Panel
        title="System prompt"
        sub="The AI’s instructions: what the website offers, how cashback works, how to answer and when to hand over."
        right={<Pill text={custom ? "Edited here" : "Default (support/system-prompt.txt)"} tone={custom ? "accent" : "muted"} />}
      >
        {edit ? (
          <form action={savePrompt} className="grid gap-3">
            <textarea name="prompt" defaultValue={prompt} rows={24} spellCheck={false} className={`${inputCls} h-auto resize-y py-2.5 font-mono text-[12.5px] leading-relaxed`} />
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className={btnCls.primary}>
                <Save className="size-4" aria-hidden /> Save prompt
              </button>
              {custom && (
                <button type="submit" name="reset" value="1" className={btnCls.outline}>
                  <RotateCcw className="size-4" aria-hidden /> Restore default
                </button>
              )}
              <span className="text-[12px] text-muted">
                <FileText className="mr-1 inline size-3.5" aria-hidden />
                The AI ends a reply with [HANDOFF] when a person is needed; the widget then offers to raise a ticket. The default lives in support/system-prompt.txt (private, never served).
              </span>
            </div>
          </form>
        ) : (
          <>
            <ViewOnly />
            <pre className="mt-3 max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-md border border-line p-3 font-mono text-[12px] leading-relaxed text-ink">{prompt}</pre>
          </>
        )}
      </Panel>

      <Panel title="Added automatically to every request" sub="Live from the database, so the AI always has today’s partners, cashback minimum and payout methods (never the cashback rate), plus the mentorship link. Plus the published FAQs and the member’s own account summary.">
        <pre className="max-h-[22rem] overflow-auto whitespace-pre-wrap rounded-md border border-line p-3 font-mono text-[12px] leading-relaxed text-muted">{facts}</pre>
      </Panel>
    </AdminPage>
  );
}
