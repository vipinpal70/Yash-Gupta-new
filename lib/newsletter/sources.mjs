// Where the newsletters' facts come from. Plain JavaScript (used by the worker and by Spaceship).
//   trades     verifiedtrades.thetradercircle.com/api/data: the public trade record, synced from the Google Sheet
//              every 15 minutes. Stats use the same rules as that site's stats.js, so the numbers match it.
//   calendar   Forex Factory's weekly JSON feed (forexfactory.com itself blocks automated requests). It covers only
//              the current Forex Factory week (Sunday–Saturday, New York time) and rate-limits repeated requests.
//   headlines  RSS feeds from FXStreet, FXEmpire, Investing.com and Cointelegraph (titles and links only; the
//              AI writes original commentary and the email links back to the source).

import { addDays, dayOfWeek, fromIst, istDate } from './time.mjs';

export const TRADES_URL = 'https://verifiedtrades.thetradercircle.com/api/data';
export const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
export const CALENDAR_PAGE = 'https://www.forexfactory.com/calendar';
export const NEWS_FEEDS = [
  { source: 'FXStreet', url: 'https://www.fxstreet.com/rss/news' },
  { source: 'FXStreet', url: 'https://www.fxstreet.com/rss/analysis' },
  { source: 'FXEmpire', url: 'https://www.fxempire.com/api/v1/en/articles/rss/news' },
  { source: 'Investing.com', url: 'https://www.investing.com/rss/news_1.rss' },
  { source: 'Investing.com', url: 'https://www.investing.com/rss/news_11.rss' },
  { source: 'Investing.com', url: 'https://www.investing.com/rss/news_301.rss' },
  { source: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TraderCircleNewsletter/1.0';

/** A source failed in a way worth retrying later (rate limit, not published yet, network). */
export class SourceError extends Error {
  constructor(message, { retry = true, details = null } = {}) {
    super(message);
    this.retry = retry;
    this.details = details;
  }
}

async function get(url, accept) {
  let res;
  try {
    res = await fetch(url, { headers: { 'user-agent': UA, accept }, signal: AbortSignal.timeout(20_000), redirect: 'follow' });
  } catch (e) {
    throw new SourceError(`Couldn’t reach ${new URL(url).host}: ${e.cause?.code || e.name || e.message}`);
  }
  const body = await res.text();
  if (!res.ok) throw new SourceError(`${new URL(url).host} answered HTTP ${res.status}`, { details: { url, status: res.status, body: body.slice(0, 300) } });
  return { body, type: res.headers.get('content-type') || '' };
}

async function getJson(url) {
  const { body, type } = await get(url, 'application/json');
  if (!/json/.test(type) || !/^\s*[[{]/.test(body)) {
    const limited = /rate limit/i.test(body);
    throw new SourceError(limited ? `${new URL(url).host} is rate-limiting requests` : `${new URL(url).host} didn’t return JSON`, { details: { url, type, body: body.slice(0, 300) } });
  }
  return JSON.parse(body);
}

/* ------------------------------------------------------------------ trades */

/** win | loss | be: the sheet's Result label decides; numbers only as fallback (as stats.js). */
export function outcome(t) {
  if (t.result === 'TP') return 'win';
  if (t.result === 'SL') return 'loss';
  if (t.result === 'BE') return 'be';
  const v = t.pips ?? t.r;
  return v > 0 ? 'win' : v < 0 ? 'loss' : 'be';
}

function tally(trades, lots) {
  const s = { count: trades.length, wins: 0, losses: 0, be: 0, usd: 0 };
  for (const t of trades) {
    const o = outcome(t);
    if (o === 'win') s.wins++;
    else if (o === 'loss') s.losses++;
    else s.be++;
    if (t.pips != null && t.pipValuePerLot) s.usd += Number(t.pips) * Number(t.pipValuePerLot) * lots;
  }
  s.usd = Math.round(s.usd * 100) / 100;
  s.winRate = s.wins + s.losses ? s.wins / (s.wins + s.losses) : null; // break-evens excluded, as on the site
  return s;
}

/** Trades dated from..to (inclusive, "YYYY-MM-DD") across every channel, with stats at `lots` per trade. */
export async function getTrades({ from, to, lots = 1, now = new Date() }) {
  const d = await getJson(TRADES_URL);
  if (!Array.isArray(d?.channels)) throw new SourceError('The trade record has an unexpected format', { retry: false, details: { keys: Object.keys(d || {}) } });
  const warnings = [];
  const all = [];
  const bySource = [];
  for (const c of d.channels) {
    const ts = (c.trades || [])
      .filter((t) => typeof t.date === 'string' && t.date >= from && t.date <= to)
      .map((t) => ({ ...t, pipValuePerLot: c.pipValuePerLot, channel: c.name }));
    all.push(...ts);
    if (ts.length) bySource.push({ name: c.name, instrument: c.instrument, ...tally(ts, lots) });
    if (c.lastError && c.lastError !== 'None') warnings.push(`${c.name}: the trade record reports a sync error (${String(c.lastError).slice(0, 120)})`);
    const synced = Date.parse(c.lastSyncedAt || '');
    if (!Number.isFinite(synced) || now.getTime() - synced > 6 * 3_600_000) warnings.push(`${c.name}: last synced ${c.lastSyncedAt || 'never'}`);
  }
  return { from, to, lots, ...tally(all, lots), bySource, generatedAt: d.generatedAt ?? null, warnings };
}

/* ------------------------------------------------------------------ calendar */

const WATCH_USD = 'USD, XAUUSD, Crypto';
// US releases traders watch even in weeks Forex Factory rates them low impact; used to fill a thin calendar.
const WATCHED_LOW = /^(Durable Goods Orders|Unemployment Claims|Personal (Income|Spending)|Retail Sales|Core Retail Sales|PPI|Core PPI|ISM|JOLTS|Pending Home Sales|New Home Sales|Existing Home Sales|Prelim UoM)/;

/**
 * USD events (high and medium impact, plus US bank holidays) for the Monday–Sunday week starting `weekStart`,
 * with times in IST, and Bitcoin's Deribit options expiries. Throws SourceError when the feed doesn't cover
 * that week yet (it switches on Sunday, New York time).
 */
export async function getCalendar({ weekStart, maxRows = 10, minRows = 7 }) {
  const weekEnd = addDays(weekStart, 6);
  const feed = await getJson(CALENDAR_URL);
  if (!Array.isArray(feed)) throw new SourceError('The Forex Factory feed has an unexpected format', { retry: false });
  const inWeek = (ymd) => ymd >= weekStart && ymd <= weekEnd;
  const parsed = feed.map((e) => ({ ...e, at: new Date(e.date) })).filter((e) => Number.isFinite(e.at.getTime()));
  // The feed is one New York Sunday–Saturday week: it must start by the week's Tuesday (a later start means it has
  // moved on, and an earlier week is gone for good) and run to its Friday (an earlier end means it hasn't switched yet).
  const days = parsed.map((e) => istDate(e.at)).sort();
  const gone = days.length > 0 && days[0] > addDays(weekStart, 1);
  if (gone)
    throw new SourceError(`Forex Factory only publishes the current week, and its feed has moved on to the week of ${days[0]}: the week of ${weekStart} can’t be built any more`, { retry: false });
  if (!days.length || days[days.length - 1] < addDays(weekStart, 4))
    throw new SourceError(`Forex Factory’s feed doesn’t cover the week of ${weekStart} yet (it switches to the new week on Sunday, New York time)`);

  const row = (e) =>
    e.impact === 'Holiday'
      ? { at: e.at, ymd: istDate(e.at), allDay: true, title: /^bank holiday$/i.test(e.title) ? 'US bank holiday' : `US bank holiday: ${e.title}`, impact: 'Holiday', forecast: '', previous: '', watch: 'Thin liquidity in XAUUSD and Crypto' }
      : { at: e.at, ymd: istDate(e.at), allDay: false, title: `US ${e.title}`, impact: e.impact, forecast: e.forecast || '', previous: e.previous || '', watch: WATCH_USD };
  const usd = parsed.filter((e) => e.country === 'USD' && inWeek(istDate(e.at)));
  const rows = usd.filter((e) => ['High', 'Medium', 'Holiday'].includes(e.impact)).map(row);
  rows.push(...btcExpiries(weekStart));

  // Keep every high-impact event and holiday, then medium-impact ones, then (in a thin week) watched low-impact ones.
  const byTime = (a, b) => a.at - b.at || a.title.localeCompare(b.title);
  const must = rows.filter((r) => r.impact !== 'Medium');
  const medium = rows.filter((r) => r.impact === 'Medium').sort(byTime);
  const picked = [...must, ...medium.slice(0, Math.max(0, maxRows - must.length))];
  if (picked.length < minRows) picked.push(...usd.filter((e) => e.impact === 'Low' && WATCHED_LOW.test(e.title)).map(row).sort(byTime).slice(0, minRows - picked.length));
  picked.sort(byTime);
  return { weekStart, weekEnd, events: picked, totalUsd: usd.length, source: CALENDAR_PAGE };
}

/** Deribit's monthly BTC options expire on the last Friday of each month at 08:00 UTC; Mar/Jun/Sep/Dec are quarterly. */
export function btcExpiries(weekStart) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const ymd = addDays(weekStart, i);
    const d = new Date(`${ymd}T00:00:00Z`);
    if (d.getUTCDay() !== 5 || addDays(ymd, 7).slice(5, 7) === ymd.slice(5, 7)) continue;
    const quarterly = [3, 6, 9, 12].includes(d.getUTCMonth() + 1);
    const at = new Date(`${ymd}T08:00:00Z`);
    out.push({ at, ymd: istDate(at), allDay: false, title: `Bitcoin ${quarterly ? 'quarterly' : 'monthly'} options expiry (Deribit)`, impact: quarterly ? 'High' : 'Medium', forecast: '', previous: '', watch: 'Crypto' });
  }
  return out;
}

/* ------------------------------------------------------------------ headlines */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) =>
  String(s ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
      e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e.toLowerCase()] ?? m),
    );
const plain = (s) => decode(decode(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export function parseRss(xml, source) {
  const items = [];
  for (const [, it] of String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const tag = (t) => (new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`).exec(it) || [])[1] ?? '';
    const title = plain(tag('title'));
    const link = plain(tag('link'));
    const date = new Date(plain(tag('pubDate')) || plain(tag('dc:date')));
    if (!title || !/^https?:\/\//.test(link)) continue;
    items.push({ source, title: title.slice(0, 220), link, at: Number.isFinite(date.getTime()) ? date : null, summary: plain(tag('description')).slice(0, 280) });
  }
  return items;
}

const RELEVANT = /\b(gold|xau|bitcoin|btc|crypto|ether(eum)?|fed|fomc|powell|pce|cpi|ppi|inflation|gdp|payrolls?|nfp|jobs?|jobless|unemployment|dollar|usd|dxy|treasur(y|ies)|yields?|rates?|central bank|tariffs?|recession|consumer confidence|ism|retail sales|durable goods|holiday|liquidity|etf)\b/i;

/** Recent market headlines relevant to USD, gold and Bitcoin, newest first. Feeds that fail are skipped. */
export async function getHeadlines({ since, max = 30, perSource = 8 }) {
  const results = await Promise.allSettled(NEWS_FEEDS.map(async (f) => parseRss((await get(f.url, 'application/rss+xml, application/xml, text/xml')).body, f.source)));
  const failed = results
    .map((r, i) => (r.status === 'rejected' ? `${NEWS_FEEDS[i].source} (${new URL(NEWS_FEEDS[i].url).pathname}): ${r.reason?.message ?? 'failed'}` : null))
    .filter(Boolean);
  const seen = new Set();
  const counts = {};
  const items = results
    .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .filter((h) => h.at && h.at >= since && RELEVANT.test(`${h.title} ${h.summary}`))
    .sort((a, b) => b.at - a.at)
    .filter((h) => {
      const key = h.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (seen.has(key) || (counts[h.source] ?? 0) >= perSource) return false;
      seen.add(key);
      counts[h.source] = (counts[h.source] ?? 0) + 1;
      return true;
    })
    .slice(0, max);
  if (!items.length) throw new SourceError('No recent market headlines could be read from the news feeds', { details: { failed } });
  return { items, failed };
}

/** Monday of the IST week (Monday–Sunday) that `ymd` is in. */
const mondayOf = (ymd) => addDays(ymd, -((dayOfWeek(ymd) + 6) % 7));

/**
 * The Monday–Sunday week (IST) a week-ahead email sent at `at` is about: the current week, or the next one when it
 * goes out on a Sunday (Forex Factory publishes the next week on Sunday morning, IST).
 */
export function weekStartFor(at) {
  const day = istDate(at);
  return dayOfWeek(day) === 0 ? addDays(day, 1) : mondayOf(day);
}

/**
 * What a trade-results email sent at `at` covers: the previous Monday–Sunday week (IST), the last full week before
 * the send day's week. Weeks run to Sunday because some channels trade at weekends.
 */
export function tradeWindowFor(at) {
  const monday = mondayOf(istDate(at));
  return { from: addDays(monday, -7), to: addDays(monday, -1), closesAt: fromIst(monday, '00:00') };
}
