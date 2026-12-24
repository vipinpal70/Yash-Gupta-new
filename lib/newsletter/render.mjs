// Email HTML for the two newsletters: tables, inline styles, 600px, stacks on phones (Gmail, Outlook, Apple Mail).
// The design is newsletters/2026-12-21-weekly-edge/*.html. Placeholders filled per recipient when sending:
//   %%UNSUBSCRIBE_URL%%  one-click unsubscribe link     %%REF%%  hidden unique token (stops Gmail folding repeats)
// cid:hero@newsletter is public/newsletter/hero.png, attached to the email by the mailer.

import { BRAND } from './config.mjs';
import { fmtDay, fmtLong, fmtRange, fmtRangeShort, fmtTime } from './time.mjs';

export const HERO_CID = 'hero@newsletter';
const F = 'Helvetica,Arial,sans-serif';
const NAVY = '#0A1122', BLUE = '#1E50D9', MUTED = '#4F5B74', LINE = '#DCE3EF', SOFT = '#F5F7FB', BG = '#E9EDF5';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `${n < 0 ? '−' : '+'}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const pct1 = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const lotsLabel = (l) => `${Number(l).toFixed(2)} lot`;

/* ------------------------------------------------------------------ building blocks */

const h1 = (text, size = 42, color = NAVY) => `<h1 class="h1" style="margin:8px 0 0;font:bold ${size}px/${size + 3}px ${F};letter-spacing:-1px;color:${color}">${text}</h1>`;
const h2 = (text, mb = 12) => `<h2 style="margin:0 0 ${mb}px;font:bold 20px/25px ${F};color:${NAVY}">${text}</h2>`;
const eyebrow = (text, color = BLUE) => `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${color}">${text}</div>`;
const band = () => `<tr><td style="padding:0"><div style="height:8px;line-height:8px;font-size:0;background:${BG}">&nbsp;</div></td></tr>`;
const T = (attrs = '') => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"${attrs}>`;

function button(href, label, { bg = BLUE, color = '#FFFFFF' } = {}) {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="${bg}" style="border-radius:4px">
<a href="${esc(href)}" style="display:inline-block;padding:14px 22px;font:bold 15px/1 ${F};color:${color};text-decoration:none;border-radius:4px">${label}</a>
</td></tr></table>`;
}

function shell({ title, preheader, dateLabel, body, cfg, siteName }) {
  const hidden = 'display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff;opacity:0';
  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(title)}</title>
<style>
  body { margin:0; padding:0; width:100% !important; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100% }
  table { border-collapse:collapse }
  img { border:0; outline:none; text-decoration:none; -ms-interpolation-mode:bicubic }
  a { color:${BLUE} }
  @media screen and (max-width:620px) {
    .wrap { width:100% !important }
    .px { padding-left:20px !important; padding-right:20px !important }
    .col { display:block !important; width:100% !important; padding-left:0 !important; padding-right:0 !important }
    .col2 { padding-top:24px !important }
    .colpx { padding-left:20px !important; padding-right:20px !important }
    .fluid { width:100% !important; height:auto !important }
    .h1 { font-size:34px !important; line-height:37px !important }
    .big { font-size:52px !important; line-height:54px !important }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${BG}">
<div style="${hidden}">${esc(preheader)}${'&#8199;&#65279;&#847; '.repeat(40)}</div>
${T(` style="background:${BG}"`)}
<tr><td align="center" style="padding:24px 0">
<table role="presentation" class="wrap" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;background:#FFFFFF;font-family:${F};color:#26304A">
<tr><td class="px" style="padding:22px 32px 14px;border-bottom:2px solid ${NAVY}">
  ${T()}<tr>
    <td style="font:bold 18px/1 ${F};color:${NAVY}">The Traders <span style="color:${BLUE}">Circle</span> By YG</td>
    <td align="right" style="font-size:13px;color:${MUTED}">${esc(dateLabel)}</td>
  </tr></table>
</td></tr>
${body}
${footer(cfg, siteName)}
</table>
</td></tr>
</table>
<div style="${hidden}">ref %%REF%%</div>
</body>
</html>`;
}

function footer(cfg, siteName) {
  const host = cfg.siteUrl.replace(/^https?:\/\//, '');
  return `<tr><td class="px" align="center" style="padding:26px 32px 30px;font-size:13px;line-height:20px;color:${MUTED}">
  <a href="${esc(cfg.siteUrl)}" style="color:${BLUE};font-weight:bold;text-decoration:none">${esc(host)}</a><br>
  <a href="${esc(cfg.social.telegram)}" style="color:${MUTED}">Telegram</a> &nbsp;·&nbsp;
  <a href="${esc(cfg.social.instagram)}" style="color:${MUTED}">Instagram</a> &nbsp;·&nbsp;
  <a href="${esc(cfg.social.youtube)}" style="color:${MUTED}">YouTube</a>
  <p style="margin:14px 0 0;font-size:12px;line-height:18px">${esc(siteName)} · Weekly Market Intelligence<br>
  Trading involves risk. Nothing in this email is investment advice.<br>
  You’re receiving this because you’re a member of ${esc(siteName)}. <a href="%%UNSUBSCRIBE_URL%%" style="color:${MUTED}">Unsubscribe</a></p>
</td></tr>`;
}

const IMG = 'https://tradersmarathon.thetradercircle.com/_next/image?url=%2F_next%2Fstatic%2Fmedia%2F';
const MODULES = [
  ['Risk &amp; Capital Management', 'Position sizing, capital protection and structured risk-to-reward planning.'],
  ['Trading Psychology', 'Discipline, emotional control and consistency under pressure.'],
  ['Strategy &amp; Market Structure', 'Understanding price action, market structure, trading setups and daily bias.'],
  ['Reviews &amp; Live Sessions', 'Practical market analysis, trade reviews and guided learning sessions.'],
];

function detailRows(m, topRule) {
  const rows = [['Duration', '96 hours, offline'], ...(m.fee ? [['Program fee', esc(m.fee)]] : []), ['Community', 'Lifetime access'], ['Focus markets', 'Gold &amp; Crypto']];
  return rows
    .map(([k, v], i) => {
      const top = topRule && i === 0 ? `border-top:2px solid ${NAVY};` : '';
      return `<tr><td style="padding:9px 0;${top}border-bottom:1px solid ${LINE};color:${MUTED}">${k}</td><td align="right" style="padding:9px 0;${top}border-bottom:1px solid ${LINE};font-weight:bold;font-size:15px;color:${NAVY}">${v}</td></tr>`;
    })
    .join('');
}

/** Traders Marathon block. `variant`: "photo" (classroom + modules) or "mentors". */
function marathon(cfg, variant, today) {
  const m = cfg.marathon;
  if (!m.enabled) return '';
  const date = m.nextBatch && m.nextBatch >= today ? m.nextBatch : '';
  const headline = variant === 'photo' ? 'GO BEYOND<br>RANDOM TRADING.' : 'BUILD A STRUCTURED TRADING PROCESS.';
  const intro =
    variant === 'photo'
      ? 'is a 96-hour offline learning experience focused on Gold and Crypto trading. It focuses on building a repeatable trading process rather than relying on random entries or isolated indicators.'
      : 'is a 96-hour offline learning experience focused on Gold and Crypto trading, from market structure and strategy development to execution, risk management and trading psychology.';
  const hero = `<tr><td class="px" style="padding:30px 32px 28px;background:${NAVY};color:#C9D3E8">
  <img src="${IMG}tm.0xoibkx5rhda-.png&amp;w=640&amp;q=75" width="150" height="43" alt="Traders Marathon" style="display:block;width:150px;height:auto;margin-bottom:20px">
  <h1 class="h1" style="margin:0;font:bold 36px/39px ${F};letter-spacing:-1px;color:#FFFFFF">${headline}</h1>
  <p style="margin:12px 0 0;font-size:16px;line-height:24px"><b style="color:#FFFFFF">Traders Marathon</b> ${intro}</p>
  ${date ? `<p style="margin:16px 0 0;font-size:14px">Next batch begins</p><div style="margin-top:2px;font:bold 26px/30px ${F};color:#FFFFFF">${fmtLong(date)}</div>` : ''}
</td></tr>`;

  let middle;
  if (variant === 'photo') {
    const cell = (n, [t, d], second) => `<td class="col" width="50%" valign="top" style="padding:${n > 2 ? 16 : 12}px ${second ? '0 0 14px' : '14px 0 0'}">
  ${T(` style="border-top:2px solid ${NAVY}"`)}<tr>
  <td width="36" valign="top" style="padding-top:10px;font:bold 16px/22px ${F};color:${BLUE}">0${n}</td>
  <td valign="top" style="padding-top:10px;font-size:14px;line-height:21px"><b style="font-size:16px;line-height:22px;color:${NAVY}">${t}</b><br>${d}</td>
  </tr></table></td>`;
    middle = `<tr><td style="padding:0"><img src="${IMG}1A6A9991.0u049fvmn8xqt.jpg&amp;w=1200&amp;q=75" width="600" height="400" class="fluid" alt="Traders Marathon classroom session with mentors at the screen" style="display:block;width:600px;height:auto"></td></tr>
<tr><td class="px" style="padding:26px 32px 0">${h2('What you will learn', 4)}
  ${T(' style="font-size:14px;line-height:21px"')}
    <tr>${cell(1, MODULES[0], false)}${cell(2, MODULES[1], true)}</tr>
    <tr>${cell(3, MODULES[2], false)}${cell(4, MODULES[3], true)}</tr>
  </table>
</td></tr>
<tr><td class="px" style="padding:24px 32px 0">${T(' style="font-size:14px"')}${detailRows(m, true)}</table></td></tr>`;
  } else {
    const mentor = (img, name) => `<tr>
  <td width="76" valign="middle" style="padding:10px 0;border-bottom:1px solid ${LINE}"><img src="${IMG}${img}&amp;w=256&amp;q=75" width="64" height="64" alt="${name}" style="display:block;width:64px;height:64px;border-radius:4px;object-fit:cover"></td>
  <td valign="middle" style="padding:10px 0;border-bottom:1px solid ${LINE}"><b style="font-size:16px;color:${NAVY}">${name}</b><br><span style="font-size:13px;color:${MUTED}">Mentor · ${BRAND}</span></td>
</tr>`;
    middle = `<tr><td class="px" style="padding:26px 32px 0">${T()}<tr>
  <td class="col" width="50%" valign="top" style="padding-right:14px">${h2('Your Mentors', 6)}
    ${T()}${mentor('yg-v1.05_bmgedfc88x.png', 'Yash Gupta')}${mentor('sayiam.11hvojburio85.jpeg', 'Sayyam Agarwal')}</table>
  </td>
  <td class="col col2" width="50%" valign="top" style="padding-left:14px">${h2('Program details', 6)}
    ${T(' style="font-size:14px"')}${detailRows(m, false)}</table>
  </td>
</tr></table></td></tr>`;
  }

  const cta = `<tr><td style="padding:30px 0 0">${T(` style="background:${BLUE}"`)}<tr>
  <td class="px" style="padding:28px 32px;color:#FFFFFF">
    <h2 style="margin:0;font:bold 26px/30px ${F};letter-spacing:-.5px;color:#FFFFFF">YOUR NEXT CHAPTER STARTS HERE.</h2>
    <p style="margin:8px 0 20px;font-size:16px;line-height:23px;color:#FFFFFF">Learn the process. Build discipline. Trade with structure.</p>
    ${button(m.url, 'Explore Traders Marathon', { bg: '#FFFFFF', color: NAVY })}
  </td></tr></table></td></tr>`;

  return `${band()}\n${hero}\n${middle}\n${cta}`;
}

/* ------------------------------------------------------------------ trade results */

/**
 * @param t   getTrades() result
 * @param ctx { cfg, siteName, sendDate: "YYYY-MM-DD" (IST) }
 */
export function renderTradeResults(t, { cfg, siteName, sendDate }) {
  const range = fmtRange(t.from, t.to);
  const wr = t.winRate == null ? null : Math.round(t.winRate * 100);
  const subject = `Proof over promises: ${t.count} verified trade${t.count === 1 ? '' : 's'}, ${fmtRangeShort(t.from, t.to)}`;
  const preheader = `${t.wins} take profit${t.wins === 1 ? '' : 's'}, ${t.losses} stop loss${t.losses === 1 ? '' : 'es'}${t.be ? ` and ${t.be} break-even` : ''}${wr != null ? `: a ${wr}% win rate excluding break-evens` : ''}. Recorded P&L ${money(t.usd)} at ${lotsLabel(t.lots)} per trade.`;

  const parts = [
    { label: 'Take profit', n: t.wins, color: BLUE },
    { label: 'Stop loss', n: t.losses, color: NAVY },
    { label: 'Break even', n: t.be, color: '#A9B7D3' },
  ];
  const bar = parts
    .filter((p) => p.n > 0)
    .map((p) => `<td width="${((p.n / t.count) * 100).toFixed(2)}%" bgcolor="${p.color}" style="height:14px;line-height:14px;font-size:0;background:${p.color}">&nbsp;</td>`)
    .join('');
  const rowsHtml = parts
    .map(
      (p) => `<tr>
  <td style="padding:9px 0;border-bottom:1px solid ${LINE}"><span style="color:${p.color};font-size:16px">&#9632;</span>&nbsp; ${p.label}</td>
  <td align="right" style="padding:9px 0;border-bottom:1px solid ${LINE}">${p.n}</td>
  <td align="right" style="padding:9px 0;border-bottom:1px solid ${LINE}">${pct1(p.n, t.count)}</td>
</tr>`,
    )
    .join('');

  const takeaway = `${t.wins} trade${t.wins === 1 ? '' : 's'} reached ${t.wins === 1 ? 'its' : 'their'} take-profit level${t.wins === 1 ? '' : 's'}, ${t.losses} closed at ${t.losses === 1 ? 'its' : 'their'} stop-loss level${t.losses === 1 ? '' : 's'} and ${t.be} closed at break-even, for an aggregate P&amp;L of ${money(t.usd)} on the reported ledger.`;

  const body = `<tr><td class="px" style="padding:30px 32px 0">
  ${eyebrow('Verified trading performance')}
  ${h1('PROOF OVER PROMISES')}
  <p style="margin:10px 0 0;font-size:17px;line-height:25px;color:${MUTED}">A look at the verified trading activity recorded for ${esc(range)}.</p>
</td></tr>

<tr><td style="padding:24px 0 0">${T(` style="background:${NAVY}"`)}<tr>
  <td class="px" style="padding:26px 32px;color:#C9D3E8">
    <div style="font-size:14px;line-height:20px">Recorded P&amp;L, aggregate reported ledger at ${lotsLabel(t.lots)} per trade</div>
    <div class="big" style="margin-top:6px;font:bold 64px/66px ${F};letter-spacing:-2px;color:#FFFFFF">${money(t.usd)}</div>
    ${T(' style="margin-top:18px"')}<tr>
      <td width="33%" valign="top" style="font-size:13px;color:#C9D3E8"><div style="font:bold 28px/32px ${F};color:#FFFFFF">${t.count}</div>Total trades</td>
      <td width="34%" valign="top" style="font-size:13px;color:#C9D3E8"><div style="font:bold 28px/32px ${F};color:#FFFFFF">${t.wins}</div>Take profits</td>
      <td width="33%" valign="top" style="font-size:13px;color:#C9D3E8"><div style="font:bold 28px/32px ${F};color:#FFFFFF">${t.losses}</div>Stop losses</td>
    </tr></table>
  </td>
</tr></table></td></tr>

<tr><td class="px" style="padding:28px 32px 0">
  ${h2('Trade outcome breakdown')}
  ${T(` style="border-radius:3px"`)}<tr>${bar}</tr></table>
  ${T(` style="margin-top:14px;font-size:14px;color:${NAVY}"`)}
    <tr>
      <td style="padding:0 0 7px;border-bottom:2px solid ${NAVY};font-size:12px;color:${MUTED}">Outcome</td>
      <td align="right" style="padding:0 0 7px;border-bottom:2px solid ${NAVY};font-size:12px;color:${MUTED}">Trades</td>
      <td align="right" style="padding:0 0 7px;border-bottom:2px solid ${NAVY};font-size:12px;color:${MUTED}">Share</td>
    </tr>
    ${rowsHtml}
    <tr><td style="padding:9px 0;font-weight:bold">Total</td><td align="right" style="padding:9px 0;font-weight:bold">${t.count}</td><td align="right" style="padding:9px 0;font-weight:bold">100%</td></tr>
  </table>
  <p style="margin:4px 0 0;font-size:12px;line-height:17px;color:${MUTED}">Shares are rounded, so they may not sum to exactly 100%.</p>
</td></tr>

${
  wr == null
    ? ''
    : `<tr><td style="padding:28px 0 0">${T(` style="background:${SOFT}"`)}<tr>
  <td class="col colpx" width="45%" valign="middle" style="padding:24px 12px 24px 32px">
    <div style="font:bold 56px/58px ${F};letter-spacing:-2px;color:${BLUE}">${wr}%</div>
    <div style="margin-top:6px;font-size:14px;color:${NAVY}">Win rate excluding break-even trades</div>
  </td>
  <td class="col colpx" valign="middle" style="padding:24px 32px 24px 12px">
    <div style="font:bold 16px/22px ${F};color:${NAVY}">Win-rate calculation</div>
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:10px;font:bold 18px/22px ${F};color:${NAVY}">
      <tr><td align="center" style="padding:0 8px 3px;border-bottom:2px solid ${NAVY}">${t.wins}</td><td rowspan="2" valign="middle" style="padding-left:10px">&times; 100 = ${wr}%</td></tr>
      <tr><td align="center" style="padding:3px 8px 0">${t.wins} + ${t.losses}</td></tr>
    </table>
  </td>
</tr></table></td></tr>`
}

<tr><td class="px" style="padding:28px 32px 0;font-size:15px;line-height:23px">
  ${h2('The takeaway', 10)}
  <p style="margin:0">${takeaway}</p>
  <p style="margin:12px 0 0">Trading performance should be assessed through consistent execution, risk management and transparent reporting, not isolated winning trades.</p>
</td></tr>

<tr><td class="px" style="padding:22px 32px 32px">
  ${button('https://verifiedtrades.thetradercircle.com/', 'Explore the trade records')}
  <p style="margin:16px 0 0;padding-top:14px;border-top:1px solid ${LINE};font-size:12px;line-height:17px;color:${MUTED}"><b style="color:${NAVY}">Performance disclaimer.</b> These figures represent the verified-trade ledger for the stated period. P&amp;L is hypothetical: a fixed ${lotsLabel(t.lots)} on every trade, before spread, commission, swap and slippage. The aggregate P&amp;L is not an investor-specific account return and does not guarantee future performance. Actual results can vary by account size, execution, lot size, spreads, fees and slippage.</p>
</td></tr>
${marathon(cfg, 'photo', sendDate)}`;

  const html = shell({ title: `Proof Over Promises | ${siteName}`, preheader, dateLabel: range, body, cfg, siteName });
  return { subject, preheader, html, text: toText(html) };
}

/* ------------------------------------------------------------------ week ahead */

const CHECKLIST = [
  'Check the economic calendar before opening a position.',
  'Avoid entering impulsively immediately before high-impact releases.',
  'Reduce exposure when spreads or volatility become abnormal.',
  'Wait for price confirmation after the news.',
  'Maintain predefined stop-loss and risk limits.',
];

/**
 * @param cal   getCalendar() result
 * @param news  getHeadlines() result
 * @param copy  writeWeekAhead().copy
 * @param ctx   { cfg, siteName, sendDate }
 */
export function renderWeekAhead(cal, news, copy, { cfg, siteName, sendDate }) {
  const range = fmtRange(cal.weekStart, cal.weekEnd);
  const [y, m, d] = cal.weekStart.split('-');
  const ffWeek = `${cal.source}?week=${['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][Number(m) - 1]}${Number(d)}.${y}`;
  const td = `padding:11px 10px 11px 0;border-bottom:1px solid ${LINE}`;
  const events = cal.events.length
    ? cal.events
        .map(
          (e) => `<tr>
  <td valign="top" style="${td}"><b style="color:${NAVY}">${fmtDay(e.ymd)}</b><br>${e.allDay ? 'All day' : fmtTime(e.at)}</td>
  <td valign="top" style="${td}"><b style="font-size:14px;color:${NAVY}">${esc(e.title)}</b><br>${esc(e.watch)}</td>
  <td valign="top" align="right" style="padding:11px 0;border-bottom:1px solid ${LINE}">${e.forecast || e.previous ? `<b style="color:${NAVY}">${esc(e.forecast || '—')}</b><br>${esc(e.previous || '—')}` : '&mdash;'}</td>
</tr>`,
        )
        .join('\n')
    : `<tr><td colspan="3" style="${td}">No high- or medium-impact US releases are scheduled this week.</td></tr>`;

  const watch = copy.watch
    .map(
      (w, i) => `<td class="col" width="50%" valign="top" style="padding:12px ${i ? '0 0 14px' : '14px 0 0'}">
  <div style="border-top:2px solid ${NAVY};padding-top:10px">
    <div style="font-size:11px;font-weight:bold;letter-spacing:.5px;text-transform:uppercase;color:${BLUE}">${esc(w.label)}</div>
    <div style="margin:2px 0 4px;font:bold 16px/22px ${F};color:${NAVY}">${esc(w.title)}</div>
    ${esc(w.text)}
  </div>
</td>`,
    )
    .join('');

  const picked = copy.headlines.map((i) => news.items[i]).filter(Boolean);
  const headlines = picked.length
    ? `<tr><td class="px" style="padding:30px 32px 0">
  ${h2('In the news', 6)}
  ${T(' style="font-size:15px;line-height:21px"')}
    ${picked
      .map(
        (h) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${LINE}">
      <a href="${esc(h.link)}" style="color:${NAVY};font-weight:bold;text-decoration:none">${esc(h.title)}</a>
      <div style="margin-top:3px;font-size:12px;color:${MUTED}">${esc(h.source)} · ${fmtDay(h.at.toISOString().slice(0, 10))}</div>
    </td></tr>`,
      )
      .join('')}
  </table>
</td></tr>`
    : '';

  const box = `<td width="28" valign="top" style="padding:3px 0 9px"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="12" height="12" style="width:12px;height:12px;border:2px solid ${BLUE};border-radius:2px;font-size:0;line-height:0">&nbsp;</td></tr></table></td>`;

  const body = `<tr><td class="px" style="padding:30px 32px 0">
  ${eyebrow('Economic calendar and market watch')}
  ${h1('THE WEEK AHEAD', 44)}
  <p style="margin:10px 0 0;font-size:17px;line-height:25px;color:${MUTED}">${esc(copy.dek)}</p>
</td></tr>
<tr><td style="padding:24px 0 0"><img src="cid:${HERO_CID}" width="600" height="240" class="fluid" alt="Candlestick chart illustration" style="display:block;width:600px;height:auto;background:${NAVY}"></td></tr>
<tr><td class="px" style="padding:6px 32px 0;font-size:12px;color:${MUTED}">Chart illustration. Not market data.</td></tr>

<tr><td class="px" style="padding:22px 32px 0;font-size:15px;line-height:23px">
  <p style="margin:0;font-size:17px;line-height:25px;color:${NAVY}">${esc(copy.lead)}</p>
  <p style="margin:12px 0 0">${esc(copy.body)}</p>
</td></tr>

<tr><td class="px" style="padding:28px 32px 0">
  ${h2('Key events for USD, XAUUSD and Crypto')}
  ${T(` style="font-size:13px;line-height:18px;color:${MUTED}"`)}
    <tr>
      <td width="92" style="padding:0 10px 7px 0;border-bottom:2px solid ${NAVY};font-size:12px">Date (IST)</td>
      <td style="padding:0 10px 7px 0;border-bottom:2px solid ${NAVY};font-size:12px">Event</td>
      <td width="96" align="right" style="padding:0 0 7px;border-bottom:2px solid ${NAVY};font-size:12px">Forecast / Prev.</td>
    </tr>
    ${events}
  </table>
  <p style="margin:10px 0 0;font-size:12px;line-height:17px;color:${MUTED}">All times IST. Forecasts and previous values are calendar estimates, not guaranteed outcomes. Check your broker’s holiday hours. Source: <a href="${esc(ffWeek)}" style="color:${BLUE};font-weight:bold;text-decoration:none">Forex Factory weekly calendar</a>.</p>
</td></tr>

<tr><td class="px" style="padding:30px 32px 0">
  ${h2('What traders should watch', 4)}
  ${T(' style="font-size:14px;line-height:21px"')}<tr>${watch}</tr></table>
</td></tr>
${headlines}

<tr><td style="padding:28px 0 0">${T(` style="background:${SOFT}"`)}<tr>
  <td class="px" style="padding:24px 32px 18px">
    ${h2('Our trading checklist', 14)}
    ${T(' style="font-size:15px;line-height:21px"')}
      ${CHECKLIST.map((c) => `<tr>${box}<td style="padding-bottom:9px">${c}</td></tr>`).join('\n')}
    </table>
  </td>
</tr></table></td></tr>
${marathon(cfg, 'mentors', sendDate)}`;

  const html = shell({ title: `The Week Ahead | ${siteName}`, preheader: copy.lead, dateLabel: range, body, cfg, siteName });
  return { subject: copy.subject, preheader: copy.lead, html, text: toText(html) };
}

/* ------------------------------------------------------------------ plain text */

/** The plain-text part: the HTML without tags, links written out after their text. */
export function toText(html) {
  return html
    .replace(/<head[\s\S]*?<\/head>/i, '')
    .replace(/<div style="display:none[\s\S]*?<\/div>/g, '')
    .replace(/<img\b[^>]*>/g, '')
    .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, text) => `${text.replace(/<[^>]+>/g, '').trim()} (${href.replace(/&amp;/g, '&')})`)
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/(p|div|h1|h2|tr|table)>/g, '\n')
    .replace(/<\/td>/g, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&times;/g, '×')
    .replace(/&mdash;/g, '—')
    .replace(/&#9632;/g, '■')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
