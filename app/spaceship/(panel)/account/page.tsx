import { changeMyPassword } from "@/app/spaceship/actions";
import { AdminPage, Field, Flash, inputCls, Panel, Submit, Table, type Search } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { niceDateTime } from "@/lib/format";
import { PERMISSIONS, ROLES } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([requireAdminPage(), searchParams]);
  const logins = await rows<{ id: string; success: number; reason: string | null; ip: string | null; user_agent: string | null; created_at: string }>(
    "SELECT id, success, reason, ip, user_agent, created_at FROM admin_login_attempts WHERE username = ? ORDER BY id DESC LIMIT 15",
    [me.username],
  );
  return (
    <AdminPage title="My account" sub={`${me.username} · ${ROLES[me.role].label}`}>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Change password" sub="You’ll be signed out everywhere and asked to log in again.">
          <form action={changeMyPassword} className="grid gap-4">
            <Field label="Current password"><input name="current" type="password" required autoComplete="current-password" className={inputCls} /></Field>
            <Field label="New password" hint="10+ characters"><input name="next" type="password" required autoComplete="new-password" className={inputCls} /></Field>
            <Field label="Confirm new password"><input name="confirm" type="password" required autoComplete="new-password" className={inputCls} /></Field>
            <div><Submit>Change password</Submit></div>
          </form>
        </Panel>
        <Panel title="What you can do">
          {me.role === "super" ? (
            <p className="text-sm text-body">Everything, including managing admins.</p>
          ) : me.role === "readonly" ? (
            <p className="text-sm text-body">See every page. Changes are disabled.</p>
          ) : (
            <ul className="grid gap-1.5 text-sm">
              {PERMISSIONS.filter((p) => me.permissions.includes(p.id)).map((p) => (
                <li key={p.id}>✓ {p.label}</li>
              ))}
              {me.permissions.length === 0 && <li className="text-muted">View only.</li>}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Recent sign-ins">
        <Table head={["When", "Result", "IP", "Browser"]}>
          {logins.map((l) => (
            <tr key={l.id}>
              <td className="text-xs text-muted">{niceDateTime(l.created_at)}</td>
              <td className={l.success ? "text-gain" : "text-loss"}>{l.success ? "Signed in" : `Failed (${l.reason ?? "?"})`}</td>
              <td className="font-mono text-xs">{l.ip}</td>
              <td className="max-w-xs truncate text-xs text-muted">{l.user_agent}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </AdminPage>
  );
}
