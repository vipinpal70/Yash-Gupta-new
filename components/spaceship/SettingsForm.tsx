import { saveSettingsForm } from "@/app/spaceship/actions";
import { maskSecret, SECRET_KEYS, SETTING_HELP, type Settings } from "@/lib/settings";
import type { Permission } from "@/lib/permissions";
import HintTip from "./HintTip";
import { Field, inputCls, Submit, ViewOnly } from "./kit";

export type SettingField = { key: string; label: string; type?: "text" | "textarea" | "bool" | "number" | "url" | "secret"; hint?: string; placeholder?: string; wide?: boolean };

/**
 * A settings form for /spaceship. Saves only the keys it shows (via saveSettingsForm).
 * Secrets are never sent to the browser: the field shows the last 4 characters and blank keeps the value.
 */
/** `quiet` (default): help text goes into an ⓘ tooltip and a saved secret shows as a short status beside its label. */
export default function SettingsForm({
  fields,
  settings,
  path,
  perm,
  editable,
  submit = "Save",
  quiet = true,
}: {
  fields: SettingField[];
  settings: Settings;
  path: string;
  perm: Permission | "admins.manage";
  editable: boolean;
  submit?: string;
  quiet?: boolean;
}) {
  return (
    <form action={saveSettingsForm} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="_path" value={path} />
      <input type="hidden" name="_perm" value={perm} />
      <input type="hidden" name="_keys" value={fields.map((f) => f.key).join(",")} />
      {fields.map((f) => {
        const type = f.type ?? (SECRET_KEYS.has(f.key) ? "secret" : "text");
        const hint = f.hint ?? SETTING_HELP[f.key];
        const value = settings[f.key] ?? "";
        if (type === "bool")
          return (
            <label key={f.key} className="flex min-w-0 items-center gap-2 text-[13px] sm:col-span-2" title={quiet ? undefined : hint}>
              <input type="hidden" name={`_cb_${f.key}`} value="1" />
              <input type="checkbox" name={f.key} defaultChecked={value === "1"} disabled={!editable} className="size-3.5 shrink-0 accent-[#f97316]" />
              <span className="shrink-0 font-medium text-ink">{f.label}</span>
              {hint && (quiet ? <HintTip text={hint} /> : <span className="truncate text-[12px] text-muted">{hint}</span>)}
            </label>
          );
        return (
          <Field
            key={f.key}
            label={
              quiet && type === "secret" ? (
                <span className="flex items-baseline justify-between gap-2">
                  {f.label}
                  <span className="font-normal text-zinc-500">{value ? `saved ${maskSecret(value)}` : "not set"}</span>
                </span>
              ) : (
                f.label
              )
            }
            hint={quiet ? (type === "secret" ? undefined : hint) : type === "secret" ? `${hint ?? ""}${value ? ` · saved (${maskSecret(value)}), leave blank to keep` : " · not set"}` : hint}
            className={f.wide || type === "textarea" ? "sm:col-span-2" : ""}
          >
            {type === "textarea" ? (
              <textarea name={f.key} defaultValue={value} rows={3} disabled={!editable} placeholder={f.placeholder} className={`${inputCls} h-auto py-3`} />
            ) : (
              <input
                name={f.key}
                type={type === "secret" ? "password" : type === "number" ? "number" : type === "url" ? "url" : "text"}
                defaultValue={type === "secret" ? "" : value}
                autoComplete="off"
                disabled={!editable}
                placeholder={type === "secret" ? (value ? "•••••••• (unchanged)" : "Paste to set") : f.placeholder}
                className={inputCls}
              />
            )}
          </Field>
        );
      })}
      <div className="sm:col-span-2">{editable ? <Submit>{submit}</Submit> : <ViewOnly />}</div>
    </form>
  );
}
