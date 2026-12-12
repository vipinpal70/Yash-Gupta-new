import { Play } from "lucide-react";
import { runWorkerAction } from "@/app/spaceship/(panel)/cashback/actions";
import { ago } from "@/lib/format";
import type { WorkerBeat } from "@/lib/cashback/heartbeat";
import HintTip from "../HintTip";
import { btnCls, Panel, Pill, type PillTone } from "../kit";

/** Cashback worker status from its heartbeat, with "Run now". */
export default function WorkerStatus({ beat, editable, path, className }: { beat: WorkerBeat; editable: boolean; path: string; className?: string }) {
  const [text, tone]: [string, PillTone] = !beat.at
    ? ["Never started", "muted"]
    : !beat.online
      ? ["Offline", "bad"]
      : beat.state === "running"
        ? ["Running", "info"]
        : beat.state === "paused"
          ? ["Paused", "warn"]
          : beat.state === "error"
            ? ["Error", "bad"]
            : ["Online", "good"];
  const r = beat.lastRun;
  return (
    <Panel
      className={className}
      title={
        <>
          Worker <HintTip text="scripts/cashback-worker.mjs, running under pm2 as yash-cashback-worker. It writes a heartbeat every minute; offline means no heartbeat for 3 minutes." />
        </>
      }
      right={
        editable && (
          <form action={runWorkerAction}>
            <input type="hidden" name="_path" value={path} />
            <button type="submit" className={btnCls.outline} disabled={!beat.online}>
              <Play className="size-3.5" aria-hidden /> Run now
            </button>
          </form>
        )
      }
    >
      <div className="grid gap-2 text-[13px]">
        <div className="flex items-center gap-2">
          <Pill text={text} tone={tone} />
          <span className="text-muted">{beat.at ? `heartbeat ${ago(beat.at)}` : "no heartbeat yet"}</span>
        </div>
        {beat.cycle && beat.online && (
          <div className="text-muted">
            Checking {beat.cycle.done} of {beat.cycle.total} accounts
          </div>
        )}
        {beat.error && <div className="break-words text-red-300">{beat.error}</div>}
        {r ? (
          <div className="text-muted">
            Last run {ago(r.finishedAt)}: {r.checked} checked, <span className="text-ink">${Number(r.amount).toFixed(2)}</span> credited to {r.credited}
            {r.failed ? <span className="text-amber-300">, {r.failed} failed</span> : null}
          </div>
        ) : (
          beat.at && <div className="text-muted">No run finished yet.</div>
        )}
        {!beat.at && (
          <div className="text-muted">
            Start it on the server: <code className="font-mono text-ink">pm2 start npm --name yash-cashback-worker -- run cashback:worker</code>
          </div>
        )}
      </div>
    </Panel>
  );
}
