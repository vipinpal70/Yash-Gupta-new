import { createAdmin, deleteAdmin, updateAdmin } from "@/app/spaceship/actions";
import { AdminPage, Field, Flash, inputCls, List, Panel, Row, StatusPill, Submit, type Search } from "@/components/spaceship/kit";
import Modal from "@/components/spaceship/Modal";
import EditDeleteMenu from "@/components/spaceship/EditDeleteMenu";
import RolePermissions from "@/components/spaceship/RolePermissions";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { niceDateTime } from "@/lib/format";
import { can, parsePermissions, PERMISSIONS, ROLES } from "@/lib/permissions";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

type AdminRow = { id: number; username: string; display_name: string | null; role: string; permissions: string | null; is_active: number; last_login_at: string | null; last_login_ip: string | null; created_at: string };

function AdminForm({ a, self }: { a?: AdminRow; self?: boolean }) {
  const perms = a ? parsePermissions(a.permissions) : [];
  return (
    <form action={a ? updateAdmin : createAdmin} className="grid gap-3 sm:grid-cols-2">
      {a && <input type="hidden" name="id" value={a.id} />}
      {!a && <Field label="Username"><input name="username" required autoComplete="off" className={inputCls} /></Field>}
      <Field label="Display name"><input name="display_name" defaultValue={a?.display_name ?? ""} className={inputCls} /></Field>
      <Field label={a ? "New password" : "Password"} hint={a ? "Leave blank to keep. Changing it signs them out." : "10+ characters"}>
        <input name="password" type="password" autoComplete="new-password" required={!a} className={inputCls} />
      </Field>
      <RolePermissions
        roles={Object.entries(ROLES).map(([value, r]) => ({ value, label: r.label }))}
        permissions={PERMISSIONS.map((p) => ({ id: p.id, group: p.group, label: p.label, hint: p.hint }))}
        defaultRole={a?.role ?? "readonly"}
        defaultPerms={perms}
        frozen={self}
      />
      {a && (
        <label className="flex items-center gap-2 text-[13px] font-medium">
          <input type="checkbox" name="is_active" defaultChecked={!!a.is_active} disabled={self} className="size-3.5 accent-[#f97316]" /> Active (can log in)
          {self && <input type="hidden" name="is_active" value="1" />}
        </label>
      )}
      <div className="sm:col-span-2"><Submit>{a ? "Save admin" : "Add admin"}</Submit></div>
    </form>
  );
}

export default async function AdminsPage({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([requireAdminPage(), searchParams]);
  if (!can(me, "admins.manage")) redirect("/spaceship/account");
  const cols = "minmax(0,1.4fr) 7rem 6rem minmax(0,1fr) 3rem";
  const list = await rows<AdminRow>("SELECT id, username, display_name, role, permissions, is_active, last_login_at, last_login_ip, created_at FROM admins ORDER BY id");
  return (
    <AdminPage
      title="Admins"
      sub="Who can sign in to Spaceship and what they can change."
      actions={<Modal key={sp.ok ?? sp.err} trigger="New admin" title="New admin"><AdminForm /></Modal>}
    >
      <Flash ok={sp.ok} err={sp.err} />
      <Panel>
        <div className="-m-3.5">
          <List head={["Admin", "Role", "Status", "Last login", ""]} cols={cols} empty={list.length === 0 && "No admins yet."}>
            {list.map((a) => {
              const self = a.id === me.id;
              const name = a.display_name || a.username;
              return (
                <Row key={a.id} cols={cols}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {name}
                      {self && <span className="ml-1.5 font-normal text-muted">(you)</span>}
                    </span>
                    <span className="block truncate text-xs text-muted">@{a.username}</span>
                  </span>
                  <span>
                    <span className="inline-flex h-5 items-center rounded border border-line px-1.5 text-[11px] font-medium">{ROLES[a.role as keyof typeof ROLES]?.label ?? a.role}</span>
                  </span>
                  <span>
                    <StatusPill status={a.is_active ? "active" : "revoked"} />
                  </span>
                  <span className="min-w-0 text-[12px] text-muted">
                    <span className="block truncate">{a.last_login_at ? niceDateTime(a.last_login_at) : "Never"}</span>
                    {a.last_login_ip && <span className="block truncate">{a.last_login_ip}</span>}
                  </span>
                  <span className="flex justify-end">
                    <EditDeleteMenu
                      key={`${a.id}-${sp.ok ?? sp.err ?? ""}`}
                      name={name}
                      id={a.id}
                      deletable={!self}
                      editForm={<AdminForm a={a} self={self} />}
                      deleteAction={deleteAdmin}
                      deleteNote={`${name} (@${a.username}) will lose access to Spaceship straight away. Their past activity stays in the log.`}
                    />
                  </span>
                </Row>
              );
            })}
          </List>
        </div>
      </Panel>
    </AdminPage>
  );
}
