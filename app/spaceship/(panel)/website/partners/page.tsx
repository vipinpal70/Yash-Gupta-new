import { deletePartner, savePartner } from "@/app/spaceship/actions";
import { AdminPage, Field, Flash, inputCls, List, Panel, Row, StatusPill, Submit, type Search } from "@/components/spaceship/kit";
import Modal from "@/components/spaceship/Modal";
import EditDeleteMenu from "@/components/spaceship/EditDeleteMenu";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getPartners, type Partner } from "@/lib/site";
import Select from "@/components/spaceship/Select";

export const dynamic = "force-dynamic";

function PartnerForm({ p }: { p?: Partner }) {
  return (
    <form action={savePartner} className="grid gap-4 sm:grid-cols-2">
      {p && <input type="hidden" name="id" value={p.id} />}
      <Field label="Name"><input name="name" defaultValue={p?.name} required className={inputCls} /></Field>
      <Field label="Type">
        <Select name="kind" defaultValue={p?.kind ?? "broker"} className={inputCls}>
          <option value="broker">Broker</option>
          <option value="prop">Prop firm</option>
        </Select>
      </Field>
      <Field label="Sign-up link" className="sm:col-span-2"><input name="url" type="url" defaultValue={p?.url} required className={inputCls} /></Field>
      <Field label="Code"><input name="code" defaultValue={p?.code ?? ""} className={inputCls} /></Field>
      <Field label="Logo URL" hint="Optional. A full URL or a /images/… path"><input name="logo_url" defaultValue={p?.logo_url ?? ""} className={inputCls} /></Field>
      <Field label="Short description" className="sm:col-span-2"><input name="description" defaultValue={p?.description ?? ""} className={inputCls} /></Field>
      <Field label="Order"><input name="sort_order" type="number" defaultValue={p?.sort_order ?? 10} className={inputCls} /></Field>
      <label className="flex items-center gap-2 self-end pb-3 text-sm font-medium">
        <input type="checkbox" name="is_active" defaultChecked={p ? !!p.is_active : true} className="size-4 accent-[#f7931a]" /> Show on the website
      </label>
      <div className="sm:col-span-2"><Submit>{p ? "Save partner" : "Add partner"}</Submit></div>
    </form>
  );
}

export default async function PartnersAdmin({ searchParams }: { searchParams: Search }) {
  const [admin, sp, partners, clicks] = await Promise.all([
    requireAdminPage(),
    searchParams,
    getPartners(true),
    rows<{ partner_id: number; n: number }>("SELECT partner_id, COUNT(*) AS n FROM partner_clicks WHERE created_at > UTC_TIMESTAMP() - INTERVAL 30 DAY GROUP BY partner_id"),
  ]);
  const editable = can(admin, "website.content");
  const cols = "minmax(0,1.2fr) 6rem minmax(0,1fr) 6rem 6rem 6rem";
  return (
    <AdminPage
      title="Partners"
      sub="Brokers and prop firms on the website. Links go through /go/<id>, so every click is counted."
      actions={editable && <Modal key={sp.ok ?? sp.err} trigger="New partner" title="New partner"><PartnerForm /></Modal>}
    >
      <Flash ok={sp.ok} err={sp.err} />
      <Panel>
        <div className="-m-3.5">
          <List head={["Partner", "Type", "Code", "Clicks 30d", "All clicks", ""]} cols={cols} empty={partners.length === 0 && "No partners yet."}>
            {partners.map((p) => (
              <Row key={p.id} cols={cols}>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{p.name}</span>
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="block truncate text-xs text-muted underline">{p.url}</a>
                </span>
                <span className="text-sm">{p.kind === "prop" ? "Prop firm" : "Broker"}</span>
                <span className="font-mono text-sm">{p.code ?? "–"}</span>
                <span className="tabular-nums">{Number(clicks.find((c) => Number(c.partner_id) === Number(p.id))?.n ?? 0)}</span>
                <span className="tabular-nums">{p.clicks}</span>
                <span className="flex items-center justify-end gap-2">
                  {!p.is_active && <StatusPill status="hidden" />}
                  <EditDeleteMenu
                    key={`${p.id}-${sp.ok ?? sp.err ?? ""}`}
                    name={p.name}
                    id={p.id}
                    editable={editable}
                    editForm={<PartnerForm p={p} />}
                    deleteAction={deletePartner}
                    deleteNote={`${p.name} will be removed from the website. Its click history is kept.`}
                  />
                </span>
              </Row>
            ))}
          </List>
        </div>
      </Panel>
    </AdminPage>
  );
}
