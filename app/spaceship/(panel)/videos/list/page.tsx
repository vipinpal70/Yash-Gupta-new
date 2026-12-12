import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Eye, EyeOff, ExternalLink, RefreshCw, Trash2, Pencil } from "lucide-react";
import Link from "next/link";
import EditVideoButton, { EDIT_VIDEO_EVENT } from "@/components/spaceship/videos/EditVideoButton";
import VideoFields from "@/components/spaceship/videos/VideoFields";
import Modal from "@/components/spaceship/Modal";
import RowMenu, { ConfirmSubmit, MenuEvent } from "@/components/spaceship/RowMenu";
import { AdminPage, Flash, List, menuItemCls, Panel, Row, StatusPill, Submit, ViewOnly } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { ago } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listVideos } from "@/lib/videos/catalog";
import { addVideo, updateVideo, videoAction } from "../actions";

export const dynamic = "force-dynamic";

const COLS = "2.5rem minmax(0,2.6fr) minmax(0,1.2fr) 6rem 7.5rem 5rem";
const FILTERS = { all: "All", active: "Active", inactive: "Inactive", issues: "Needs attention" } as const;
type Filter = keyof typeof FILTERS;

export default async function VideosListPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; f?: string; q?: string }> }) {
  const [{ ok, err, f, q }, admin, all] = await Promise.all([searchParams, requireAdminPage(), listVideos()]);
  const filter: Filter = f && f in FILTERS ? (f as Filter) : "all";
  const query = (q ?? "").trim().toLowerCase();
  const edit = can(admin, "videos.manage");
  const list = all.filter(
    (v) =>
      (filter === "all" || (filter === "active" && v.is_active) || (filter === "inactive" && !v.is_active) || (filter === "issues" && v.verify_status === "error")) &&
      (!query || v.title.toLowerCase().includes(query) || v.link.toLowerCase().includes(query)),
  );
  const flashKey = ok ?? err ?? "none";
  const move = (id: number, action: string, icon: React.ReactNode, label: string) => (
    <form action={videoAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value={action} />
      <button type="submit" className={menuItemCls}>
        {icon} {label}
      </button>
    </form>
  );

  return (
    <AdminPage
      title="Videos"
      sub="The mentorship series, in the order members see it. Each video is a post in your private Telegram channel."
      actions={
        edit ? (
          <Modal key={flashKey} trigger="Add video" title="Add video" sub="Upload the video to your private channel first, then paste its post link.">
            <form action={addVideo} className="grid gap-5">
              <VideoFields />
              <div className="flex justify-end border-t border-line pt-4">
                <Submit variant="primary">Add and check</Submit>
              </div>
            </form>
          </Modal>
        ) : (
          <ViewOnly />
        )
      }
    >
      <Flash ok={ok} err={err} />

      <Panel
        title={`${list.length} video${list.length === 1 ? "" : "s"}`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <form className="relative">
              {filter !== "all" && <input type="hidden" name="f" value={filter} />}
              <input name="q" defaultValue={q} placeholder="Search" className="h-9 w-44 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-ink" />
            </form>
            <div className="flex gap-1 rounded-xl bg-soft p-1 text-sm">
              {(Object.keys(FILTERS) as Filter[]).map((k) => (
                <Link
                  key={k}
                  href={k === "all" ? "/spaceship/videos/list" : `/spaceship/videos/list?f=${k}`}
                  className={cn("rounded-lg px-3 py-1.5 font-medium", filter === k ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}
                >
                  {FILTERS[k]}
                </Link>
              ))}
            </div>
          </div>
        }
        className="[&>div:last-child]:p-0"
      >
        <List cols={COLS} head={["#", "Video", "Channel", "Sent", "Status", ""]} empty={list.length === 0 && (all.length ? "No videos match." : "No videos yet. Add the first one with Add video.")}>
          {list.map((v) => {
            const position = all.findIndex((x) => x.id === v.id);
            return (
              <Row key={v.id} cols={COLS}>
                <span className={cn("grid size-8 place-items-center rounded-xl font-mono text-xs font-semibold tabular-nums", v.is_active ? "bg-accent-soft text-accent-ink" : "bg-soft text-muted")}>
                  {String(position + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <div className={cn("truncate font-semibold", !v.is_active && "text-muted")}>{v.title}</div>
                  <div className="truncate text-xs text-muted">{v.description || (v.caption ? "Custom caption" : "Original caption")}</div>
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm">{v.chat_title ?? "–"}</div>
                  <a href={v.link} target="_blank" rel="noopener noreferrer" className="truncate font-mono text-xs text-muted hover:text-ink">
                    {v.link.replace(/^https?:\/\//, "")}
                  </a>
                </div>
                <div className="tabular-nums">
                  <div>{v.sent_count.toLocaleString("en-US")}</div>
                  <div className="text-xs text-muted">{v.last_sent_at ? ago(v.last_sent_at) : "never"}</div>
                </div>
                <div className="grid justify-items-start gap-1" title={v.verify_message ?? undefined}>
                  {v.verify_status === "error" ? <StatusPill status="error" /> : v.is_active ? <StatusPill status="active" /> : <StatusPill status="revoked" />}
                  <span className="text-[0.7rem] text-muted">{v.verify_status === "ok" ? "Bot can copy it" : v.verify_status === "error" ? "Needs attention" : v.is_active ? "Not checked" : "Hidden"}</span>
                </div>
                <div className="flex items-center justify-end gap-1">
                  {edit && (
                    <EditVideoButton
                      key={`${v.id}-${flashKey}`}
                      id={v.id}
                      video={{ title: v.title, link: v.link, description: v.description, caption: v.caption, is_active: v.is_active }}
                      action={updateVideo}
                    />
                  )}
                  <RowMenu label={`Actions for ${v.title}`}>
                    {edit && (
                      <MenuEvent event={EDIT_VIDEO_EVENT} detail={v.id}>
                        <Pencil className="size-4 text-muted" aria-hidden /> Edit
                      </MenuEvent>
                    )}
                    <a href={v.link} target="_blank" rel="noopener noreferrer" data-menu-close className={menuItemCls}>
                      <ExternalLink className="size-4 text-muted" aria-hidden /> Open in Telegram
                    </a>
                    {v.verify_message && <p className="px-3 py-2 text-xs leading-relaxed text-muted">{v.verify_message}</p>}
                    {edit && (
                      <>
                        <div className="my-1 h-px bg-line" />
                        {move(v.id, "recheck", <RefreshCw className="size-4 text-muted" aria-hidden />, "Check permissions")}
                        {move(v.id, "toggle", v.is_active ? <EyeOff className="size-4 text-muted" aria-hidden /> : <Eye className="size-4 text-muted" aria-hidden />, v.is_active ? "Deactivate" : "Activate")}
                        <div className="my-1 h-px bg-line" />
                        {position > 0 && move(v.id, "top", <ArrowUpToLine className="size-4 text-muted" aria-hidden />, "Move to top")}
                        {position > 0 && move(v.id, "up", <ArrowUp className="size-4 text-muted" aria-hidden />, "Move up")}
                        {position < all.length - 1 && move(v.id, "down", <ArrowDown className="size-4 text-muted" aria-hidden />, "Move down")}
                        {position < all.length - 1 && move(v.id, "bottom", <ArrowDownToLine className="size-4 text-muted" aria-hidden />, "Move to bottom")}
                        <div className="my-1 h-px bg-line" />
                        <form action={videoAction}>
                          <input type="hidden" name="id" value={v.id} />
                          <input type="hidden" name="action" value="delete" />
                          <ConfirmSubmit confirm="Click again to delete">
                            <Trash2 className="size-4" aria-hidden /> Delete video
                          </ConfirmSubmit>
                        </form>
                      </>
                    )}
                  </RowMenu>
                </div>
              </Row>
            );
          })}
        </List>
      </Panel>

      <p className="text-sm text-muted">
        The bot must be an administrator of the channel. Set a test chat in{" "}
        <Link href="/spaceship/videos/settings" className="font-semibold text-ink hover:underline">
          Exclusive videos → Settings
        </Link>{" "}
        to also get a test copy when you add or check a video.
      </p>
    </AdminPage>
  );
}
