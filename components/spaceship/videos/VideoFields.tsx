import { Field, inputCls } from "../kit";

export type VideoFormValues = { title: string; link: string; description: string | null; caption: string | null; is_active: number };

/** Fields of the add / edit video form (used by a server-action <form>). */
export default function VideoFields({ v }: { v?: VideoFormValues }) {
  return (
    <div className="grid gap-4">
      <Field label="Title" hint="Shown on the website list and on the bot’s Get buttons.">
        <input name="title" required maxLength={255} defaultValue={v?.title} placeholder="Lesson 1 · Market structure" className={inputCls} />
      </Field>
      <Field label="Telegram post link" hint="In your private channel: right-click the video → Copy Post Link. Saving checks the bot can copy it.">
        <input name="link" required defaultValue={v?.link} placeholder="https://t.me/c/1234567890/45" className={`${inputCls} font-mono`} />
      </Field>
      <Field label="Description (optional)" hint="One or two lines under the title on the website.">
        <textarea name="description" maxLength={1000} rows={2} defaultValue={v?.description ?? ""} className={`${inputCls} h-auto py-2.5`} />
      </Field>
      <Field label="Caption (optional)" hint="Replaces the post’s caption in Telegram. HTML allowed: <b>, <i>, <a href>. Leave empty to keep the original.">
        <textarea name="caption" rows={3} defaultValue={v?.caption ?? ""} className={`${inputCls} h-auto py-2.5 font-mono text-[13px]`} />
      </Field>
      <label className="flex items-center gap-3 rounded-xl bg-soft px-3.5 py-3 text-sm font-medium">
        <input type="checkbox" name="is_active" defaultChecked={v ? !!v.is_active : true} className="size-4 accent-[#f7931a]" />
        Active (members can get it)
      </label>
    </div>
  );
}
