"use client";

import { Lock } from "lucide-react";
import { useState } from "react";
import { cn } from "../ui";
import HintTip from "./HintTip";
import { Field, inputCls } from "./kit";
import Select from "./Select";

type Perm = { id: string; group: string; label: string; hint?: string };

/**
 * Role picker plus the permission checklist for an admin. The checklist follows the role:
 * Super admin = everything (all ticked, locked), Read-only = nothing (locked), Custom = pick.
 * `frozen` (your own account) locks the role and the permissions; the server enforces the same.
 */
export default function RolePermissions({
  roles,
  permissions,
  defaultRole,
  defaultPerms,
  frozen = false,
}: {
  roles: { value: string; label: string }[];
  permissions: Perm[];
  defaultRole: string;
  defaultPerms: string[];
  frozen?: boolean;
}) {
  const [role, setRole] = useState(defaultRole);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(defaultPerms));
  const groups = [...new Set(permissions.map((p) => p.group))];
  const editable = role === "custom" && !frozen;
  const note = frozen
    ? "Your own role and permissions are locked. Another super admin can change them."
    : role === "super"
      ? "Super admin can do everything, including managing admins."
      : role === "readonly"
        ? "Read-only can see everything but change nothing."
        : "Tick what this admin can change. They can see every page.";

  return (
    <>
      <Field label="Role">
        <Select name={frozen ? undefined : "role"} defaultValue={defaultRole} disabled={frozen} onChange={setRole} className={inputCls}>
          {roles.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      {frozen && <input type="hidden" name="role" value={defaultRole} />}

      <div className={cn("grid gap-3 rounded-lg border border-line p-3 sm:col-span-2", !editable && "bg-white/[0.015]")}>
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
          {!editable && <Lock className="size-3" aria-hidden />}
          Permissions
          <span className="font-normal text-zinc-500">· {note}</span>
        </div>
        {groups.map((g) => (
          <div key={g}>
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">{g}</div>
            <div className="mt-1 grid gap-x-3 sm:grid-cols-2">
              {permissions
                .filter((p) => p.group === g)
                .map((p) => {
                  const isOn = role === "super" ? true : role === "custom" ? picked.has(p.id) : false;
                  return (
                    <label key={p.id} className={cn("flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px]", editable ? "hover:bg-white/[0.04]" : "cursor-not-allowed opacity-60")}>
                      <input
                        type="checkbox"
                        name="perm"
                        value={p.id}
                        checked={isOn}
                        disabled={!editable}
                        onChange={(e) =>
                          setPicked((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(p.id);
                            else n.delete(p.id);
                            return n;
                          })
                        }
                        className="size-3.5 shrink-0 accent-[#f97316]"
                      />
                      <span className="truncate">{p.label}</span>
                      {p.hint && <HintTip text={p.hint} />}
                    </label>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
