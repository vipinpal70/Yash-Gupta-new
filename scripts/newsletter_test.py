"""Test-send a newsletter HTML file over SMTP.

Reads SMTP settings from .env.local (SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER,
SMTP_PORT, RECIPIENT_EMAIL, COMPANY_NAME), cleans the HTML so it can go out as
an email, reports what common clients (mainly Gmail) will drop or hide, and
optionally sends it.

Images with a relative src (e.g. src="hero.png", next to the HTML file) are
embedded in the message as inline attachments (cid:), so they need no hosting.
%UNSUBSCRIBE_URL% in the HTML is replaced with UNSUBSCRIBE_URL from .env.local,
or a mailto: link to SENDER_EMAIL when that is not set.

Every send gets a unique subject, Message-ID and a hidden reference token, so
Gmail does not thread repeated tests together and collapse the content behind
"..." (Gmail "trimmed content").

Usage:
  python scripts/newsletter_test.py FILE.html --dry-run       # clean + report, write preview, no network
  python scripts/newsletter_test.py FILE.html --check-login   # also log in to SMTP, send nothing
  python scripts/newsletter_test.py FILE.html                 # send to RECIPIENT_EMAIL
  python scripts/newsletter_test.py FILE.html --to a@b.com --subject "Weekly Edge"

Subject and inbox preview line come from the HTML itself:
  <meta name="subject" content="...">  <meta name="preheader" content="...">
--subject / --preheader override them.
"""

from __future__ import annotations

import argparse
import html as htmllib
import mimetypes
import re
import smtplib
import ssl
import sys
import tempfile
import uuid
from datetime import datetime
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GMAIL_CLIP_BYTES = 102 * 1024  # Gmail shows "[Message clipped]" above this
GMAIL_STYLE_LIMIT = 16 * 1024  # Gmail drops <style> blocks larger than this


# ---------------------------------------------------------------- config

def load_env(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if not path.exists():
        sys.exit(f"Missing {path}")
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        env[key.strip()] = value
    return env


def require(env: dict[str, str], *keys: str) -> None:
    missing = [k for k in keys if not env.get(k)]
    if missing:
        sys.exit(f".env.local is missing: {', '.join(missing)}")


# ---------------------------------------------------------------- cleaning

def strip_hubl(src: str, title: str) -> str:
    """Remove HubSpot template syntax, which would show as raw text in an email."""
    out = re.sub(r"<!--\s*templateType:.*?-->", "", src, flags=re.S)
    out = re.sub(r"\{%\s*if\b.*?\{%\s*endif\s*%\}", "", out, flags=re.S)
    out = re.sub(r"\{%\s*dnd_area\b.*?\{%\s*end_dnd_area\s*%\}", "", out, flags=re.S)
    out = out.replace("{{ html_lang }}", "en")
    out = re.sub(r"\{\{.*?\}\}", "", out, flags=re.S)
    out = re.sub(r'<meta name="description" content="">\s*', "", out)
    if "<title>" not in out:
        out = out.replace("</head>", f"  <title>{htmllib.escape(title)}</title>\n  </head>", 1)
    return out.lstrip()


def html_meta(src: str, name: str) -> str | None:
    m = re.search(rf'<meta\s+name="{name}"\s+content="([^"]*)"', src)
    return htmllib.unescape(m.group(1)).strip() if m else None


def html_title(src: str) -> str | None:
    m = re.search(r"<title>(.*?)</title>", src, flags=re.S)
    return htmllib.unescape(m.group(1)).strip() if m else None


def add_anti_trim(src: str, preheader: str, token: str) -> str:
    """Preheader at the top, unique hidden token at the bottom.

    The token makes each send's ending differ from the last one, so Gmail
    does not treat the footer as repeated text and fold it into "...".
    """
    hidden = ("display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;"
              "font-size:1px;line-height:1px;color:#ffffff;opacity:0")
    pre = (f'<div style="{hidden}">{htmllib.escape(preheader)}'
           + "&#8199;&#65279;&#847; " * 40 + "</div>")
    ref = f'<div style="{hidden}">ref {token}</div>'
    if preheader:
        src = re.sub(r"(<body[^>]*>)", r"\1\n" + pre.replace("\\", "\\\\"), src, count=1)
    return src.replace("</body>", f"{ref}\n</body>", 1)


def embed_local_images(src: str, base: Path) -> tuple[str, list[tuple[str, Path]]]:
    """Point relative <img src> at cid: references and return the files to attach."""
    parts: list[tuple[str, Path]] = []
    seen: dict[str, str] = {}

    def repl(m: re.Match) -> str:
        ref = m.group(2)
        if re.match(r"^(https?:|cid:|data:|//)", ref):
            return m.group(0)
        path = (base / ref).resolve()
        if not path.is_file():
            sys.exit(f"Image not found: {ref} (looked in {base})")
        if ref not in seen:
            seen[ref] = f"{path.stem}.{uuid.uuid4().hex[:8]}@newsletter"
            parts.append((seen[ref], path))
        return f'{m.group(1)}cid:{seen[ref]}{m.group(3)}'

    out = re.sub(r'(<img\b[^>]*?\ssrc=")([^"]+)(")', repl, src)
    return out, parts


class _Text(HTMLParser):
    BLOCK = {"p", "div", "li", "tr", "h1", "h2", "h3", "h4", "section", "header",
             "footer", "br", "dt", "dd", "table"}

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self.skip = 0
        self.href: str | None = None

    def handle_starttag(self, tag, attrs):
        if tag in ("style", "script", "svg", "head"):
            self.skip += 1
        if tag in self.BLOCK:
            self.parts.append("\n")
        if tag == "a":
            self.href = dict(attrs).get("href")

    def handle_endtag(self, tag):
        if tag in ("style", "script", "svg", "head"):
            self.skip = max(0, self.skip - 1)
        if tag == "a" and self.href:
            self.parts.append(f" ({self.href})")
            self.href = None
        if tag in self.BLOCK:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def to_plain_text(src: str) -> str:
    p = _Text()
    body = src[src.find("<body"):] if "<body" in src else src
    p.feed(body)
    text = "".join(p.parts)
    text = re.sub(r"[ \t\u00a0]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


# ---------------------------------------------------------------- preflight

def preflight(src: str) -> list[tuple[str, str]]:
    """Return (level, message) findings. level is FAIL, WARN or OK."""
    found: list[tuple[str, str]] = []
    size = len(src.encode("utf-8"))
    if size > GMAIL_CLIP_BYTES:
        found.append(("FAIL", f"HTML is {size/1024:.1f} KB; Gmail clips above 102 KB"))
    else:
        found.append(("OK", f"HTML is {size/1024:.1f} KB (Gmail clips above 102 KB)"))

    if re.search(r"\{\{|\{%", src):
        found.append(("FAIL", "HubSpot {{ }} / {% %} tags remain and will show as raw text"))

    styles = re.findall(r"<style[^>]*>(.*?)</style>", src, flags=re.S)
    style_bytes = sum(len(s.encode("utf-8")) for s in styles)
    if style_bytes > GMAIL_STYLE_LIMIT:
        found.append(("FAIL", f"<style> totals {style_bytes/1024:.1f} KB; Gmail drops it above 16 KB"))
    css = "\n".join(styles)
    svg = len(re.findall(r"<svg\b", src))
    if svg:
        found.append(("FAIL", f"{svg} inline <svg> element(s): Gmail and Outlook remove them (hero chart, donut chart)"))
    if re.search(r"display\s*:\s*grid|grid-template", css + src):
        found.append(("FAIL", "CSS grid layout: Gmail/Outlook ignore it, columns stack or overlap"))
    if re.search(r"var\(--", css + src):
        found.append(("FAIL", "CSS variables var(--x): Gmail drops those rules (colours, margins vanish)"))
    if re.search(r"display\s*:\s*flex", css + src):
        found.append(("WARN", "display:flex: unsupported in Outlook desktop"))
    if re.search(r"position\s*:\s*absolute", css + src):
        found.append(("WARN", "position:absolute: ignored by Gmail, footers/CTA move"))
    if re.search(r"\b\d+(\.\d+)?mm\b", css):
        found.append(("WARN", "mm units / fixed A4 page size: poor on phones; email width should be ~600px"))
    if re.search(r'<link[^>]+rel="stylesheet"', src):
        found.append(("WARN", "External <link> stylesheets (fonts) are ignored by Gmail; fallback fonts will show"))
    if re.search(r"<ol\b[^>]*>", src) and "counter(" in css:
        found.append(("WARN", "CSS counters (numbered list) are not supported in Gmail"))
    if "::before" in css or ":before" in css:
        found.append(("WARN", ":before pseudo-elements (bullets, checkboxes) are not shown in Gmail"))

    for m in re.finditer(r"<img\b[^>]*>", src):
        tag = m.group(0)
        srcattr = re.search(r'src="([^"]*)"', tag)
        if not srcattr or not re.match(r"^(https://|cid:)", srcattr.group(1)):
            found.append(("FAIL", f"Image without an absolute https src: {tag[:80]}"))
        if 'alt="' not in tag:
            found.append(("WARN", f"Image without alt text: {tag[:80]}"))
    if "unsubscribe" not in src.lower():
        found.append(("WARN", "No unsubscribe link: needed before sending to a real list (bulk-sender rules)"))
    return found


# ---------------------------------------------------------------- send

def build_message(env, html_body, text_body, to_addr, subject, token,
                  images: list[tuple[str, Path]], unsubscribe: str) -> EmailMessage:
    sender = env["SENDER_EMAIL"]
    msg = EmailMessage()
    msg["From"] = formataddr((env.get("COMPANY_NAME", ""), sender))
    msg["To"] = to_addr
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(idstring=token, domain=sender.split("@")[-1])
    msg["X-Entity-Ref-ID"] = token  # discourages Gmail from threading test sends
    msg["List-Unsubscribe"] = f"<{unsubscribe}>"
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    html_part = msg.get_payload()[1]
    for cid, path in images:
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        maintype, subtype = ctype.split("/", 1)
        html_part.add_related(path.read_bytes(), maintype, subtype, cid=f"<{cid}>",
                              disposition="inline", filename=path.name)
    return msg


def smtp_connect(env) -> smtplib.SMTP:
    host, port = env["SMTP_SERVER"], int(env["SMTP_PORT"])
    ctx = ssl.create_default_context()
    if port == 465:
        server: smtplib.SMTP = smtplib.SMTP_SSL(host, port, context=ctx, timeout=30)
    else:
        server = smtplib.SMTP(host, port, timeout=30)
        server.starttls(context=ctx)
    server.ehlo()
    # GoDaddy (secureserver.net) hangs up on a bad AUTH PLAIN without a reply;
    # AUTH LOGIN returns a readable 535 instead, so prefer it when offered.
    if "LOGIN" in server.esmtp_features.get("auth", "").upper().split():
        server.esmtp_features["auth"] = "LOGIN"
    server.login(env["SENDER_EMAIL"], env["EMAIL_PASSWORD"])
    return server


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("html", type=Path, help="newsletter HTML file")
    ap.add_argument("--env", type=Path, default=ROOT / ".env.local")
    ap.add_argument("--to", help="recipient (default RECIPIENT_EMAIL)")
    ap.add_argument("--subject", help='default: <meta name="subject"> in the HTML, else its <title>')
    ap.add_argument("--preheader", help='inbox preview line; default: <meta name="preheader"> in the HTML')
    ap.add_argument("--out", type=Path, help="where to write the cleaned HTML preview")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="clean and report only, no network")
    mode.add_argument("--check-login", action="store_true", help="log in to SMTP, send nothing")
    ap.add_argument("--keep-subject", action="store_true",
                    help="do not append the unique test tag to the subject")
    args = ap.parse_args()

    env = load_env(args.env)
    require(env, "SENDER_EMAIL", "EMAIL_PASSWORD", "SMTP_SERVER", "SMTP_PORT")
    to_addr = args.to or env.get("RECIPIENT_EMAIL")
    if not to_addr and not args.dry_run:
        sys.exit("No recipient: pass --to or set RECIPIENT_EMAIL")

    stamp = datetime.now().strftime("%H:%M:%S")
    token = uuid.uuid4().hex[:12]
    title = env.get("COMPANY_NAME") or "Newsletter"

    sender = env["SENDER_EMAIL"]
    unsubscribe = env.get("UNSUBSCRIBE_URL") or f"mailto:{sender}?subject=Unsubscribe"

    raw = args.html.read_text(encoding="utf-8")
    raw = raw.replace("%UNSUBSCRIBE_URL%", htmllib.escape(unsubscribe, quote=True))
    args.subject = args.subject or html_meta(raw, "subject") or html_title(raw) or title
    args.preheader = args.preheader or html_meta(raw, "preheader") or ""
    html_body = add_anti_trim(strip_hubl(raw, title), args.preheader, token)
    text_body = to_plain_text(html_body)
    preview_html = html_body  # keeps relative image paths, so it opens in a browser
    html_body, images = embed_local_images(html_body, args.html.resolve().parent)

    print("Preflight")
    findings = preflight(html_body)
    for level, msg in findings:
        print(f"  [{level}] {msg}")
    fails = sum(1 for lvl, _ in findings if lvl == "FAIL")

    out = args.out or args.html.resolve().parent / f"{args.html.stem}.preview.html"
    out.write_text(preview_html, encoding="utf-8")
    print(f"\nCleaned HTML written to {out}")
    print(f"Plain-text part: {len(text_body)} chars")
    for cid, path in images:
        print(f"Embedded image: {path.name} ({path.stat().st_size/1024:.1f} KB)")

    if args.dry_run:
        print("\nDry run: nothing sent.")
        return 1 if fails else 0

    subject = args.subject if args.keep_subject else f"{args.subject} [test {stamp} {token[:4]}]"
    msg = build_message(env, html_body, text_body, to_addr, subject, token, images, unsubscribe)

    try:
        with smtp_connect(env) as server:
            print(f"\nSMTP login OK ({env['SMTP_SERVER']}:{env['SMTP_PORT']})")
            if args.check_login:
                print("Check only: nothing sent.")
                return 0
            refused = server.send_message(msg)
    except smtplib.SMTPAuthenticationError as e:
        print(f"SMTP login failed: {e.smtp_code} {e.smtp_error.decode(errors='replace')}")
        return 2
    except (smtplib.SMTPException, OSError) as e:
        print(f"SMTP error: {type(e).__name__}: {e}")
        return 2

    if refused:
        print(f"Refused recipients: {refused}")
        return 2
    print(f"Sent '{subject}' to {to_addr}\nMessage-ID {msg['Message-ID']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
