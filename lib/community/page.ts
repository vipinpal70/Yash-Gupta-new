import "server-only";

/*
 * A small standalone HTML page for people who come back from Discord after starting in the community bot
 * (they're often in Telegram's in-app browser, without a website session). Light, matches the site's buttons.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function htmlPage(status: number, p: { title: string; body: string; button?: { href: string; label: string }; secondary?: { href: string; label: string }; autoRedirect?: string }) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(p.title)} · 5X Traders community</title>
${p.autoRedirect ? `<meta http-equiv="refresh" content="3;url=${esc(p.autoRedirect)}">` : ""}
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px; background: #f5f7fb; color: #0b1220;
         font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .card { width: 100%; max-width: 440px; background: #fff; border: 1px solid #e5e9f2; border-radius: 24px; padding: 36px 28px; text-align: center;
          box-shadow: 0 20px 50px -30px rgba(15, 23, 42, .35); }
  .tag { font: 600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .18em; text-transform: uppercase; color: #1d4ed8; }
  h1 { margin: 14px 0 8px; font-size: 24px; letter-spacing: -.02em; }
  p { margin: 0 0 26px; color: #475569; }
  .row { display: flex; flex-direction: column; gap: 10px; }
  a.btn { display: inline-flex; justify-content: center; align-items: center; padding: 13px 22px; border-radius: 999px; font-weight: 600; text-decoration: none; }
  a.grad { color: #fff; background: linear-gradient(100deg, #1d4ed8 0%, #2563eb 45%, #38bdf8 100%); box-shadow: 0 14px 30px -16px rgba(37, 99, 235, .85); }
  a.outline { color: #0b1220; border: 1.5px solid transparent;
              background: linear-gradient(#fff, #fff) padding-box, linear-gradient(100deg, #1d4ed8 0%, #2563eb 45%, #38bdf8 100%) border-box; }
</style></head>
<body><main class="card">
<div class="tag">5X Traders community</div>
<h1>${esc(p.title)}</h1>
<p>${esc(p.body)}</p>
<div class="row">
${p.button ? `<a class="btn grad" href="${esc(p.button.href)}">${esc(p.button.label)}</a>` : ""}
${p.secondary ? `<a class="btn outline" href="${esc(p.secondary.href)}">${esc(p.secondary.label)}</a>` : ""}
</div>
</main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
