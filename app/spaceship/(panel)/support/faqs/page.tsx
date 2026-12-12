import EditDeleteMenu from "@/components/spaceship/EditDeleteMenu";
import { AdminPage, Field, Flash, inputCls, List, Panel, Pill, Row, Submit, type Search } from "@/components/spaceship/kit";
import Modal from "@/components/spaceship/Modal";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getSupportConfig } from "@/lib/support/config";
import { faqDelete, faqSave } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Support FAQs · Spaceship" };

type Faq = { id: number; category: string | null; question: string; answer: string; sort_order: number; is_published: number };

function FaqForm({ f, categories }: { f?: Faq; categories: string[] }) {
  const list = `faq-categories-${f?.id ?? "new"}`;
  return (
    <form action={faqSave} className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
      {f && <input type="hidden" name="id" value={f.id} />}
      <Field label="Question" className="sm:col-span-2">
        <input name="question" required maxLength={255} defaultValue={f?.question} className={inputCls} />
      </Field>
      <Field label="Answer" className="sm:col-span-2">
        <textarea name="answer" required rows={6} maxLength={5000} defaultValue={f?.answer} className={`${inputCls} h-auto resize-y py-2 leading-relaxed`} />
      </Field>
      <Field label="Category" hint="Shown above the answer in the widget">
        <input name="category" list={list} maxLength={64} defaultValue={f?.category ?? ""} placeholder="e.g. Cashback" className={inputCls} />
        <datalist id={list}>
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label="Order" hint="Lower comes first">
        <input name="sort_order" type="number" defaultValue={f?.sort_order ?? 10} className={inputCls} />
      </Field>
      <label className="flex items-center gap-2 text-[13px] font-medium text-ink sm:col-span-2">
        <input type="checkbox" name="is_published" value="1" defaultChecked={f ? !!f.is_published : true} className="size-4 accent-[#f97316]" /> Published: shown in the widget and given to the AI
      </label>
      <div className="sm:col-span-2">
        <Submit>{f ? "Save FAQ" : "Add FAQ"}</Submit>
      </div>
    </form>
  );
}

export default async function SupportFaqsPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp] = await Promise.all([requireAdminPage(), searchParams]);
  const [faqs, cfg] = await Promise.all([rows<Faq>("SELECT * FROM support_faqs ORDER BY sort_order, id"), getSupportConfig()]);
  const edit = can(admin, "support.manage");
  const categories = Array.from(new Set([...cfg.subjects, ...faqs.map((f) => f.category).filter((c): c is string => !!c)]));
  const cols = "3.5rem minmax(0,1fr) 11rem 6.5rem 2.5rem";

  return (
    <AdminPage
      title="Support FAQs"
      sub="Questions and answers in the support widget (Home and Help). Published ones are also given to the AI as knowledge."
      actions={
        edit && (
          <Modal key={sp.ok ?? sp.err} trigger="Add FAQ" title="Add FAQ">
            <FaqForm categories={categories} />
          </Modal>
        )
      }
    >
      <Flash ok={sp.ok} err={sp.err} />
      <Panel>
        <div className="-m-3.5">
          <List head={["Order", "Question", "Category", "Status", ""]} cols={cols} empty={faqs.length === 0 && "No FAQs yet. Add the first one."}>
            {faqs.map((f) => (
              <Row key={f.id} cols={cols}>
                <span className="font-mono text-[12px] text-muted">{f.sort_order}</span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{f.question}</span>
                  <span className="block truncate text-xs text-muted">{f.answer}</span>
                </span>
                <span className="truncate text-[13px]">{f.category || "–"}</span>
                <span>{f.is_published ? <Pill text="Published" tone="good" /> : <Pill text="Hidden" tone="muted" />}</span>
                <span className="flex justify-end">
                  <EditDeleteMenu
                    key={`${f.id}-${sp.ok ?? sp.err ?? ""}`}
                    name="FAQ"
                    id={f.id}
                    editable={edit}
                    deletable={edit}
                    editForm={<FaqForm f={f} categories={categories} />}
                    deleteAction={faqDelete}
                    deleteNote={`“${f.question}” is removed from the widget and from the AI’s knowledge.`}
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
