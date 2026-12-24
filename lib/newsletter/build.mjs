// Builds one edition of a newsletter: fetches its data, writes the commentary, renders the email.
// Used by scripts/newsletter-worker.mjs (scheduled and on request from Spaceship).

import { writeWeekAhead } from './ai.mjs';
import { BRAND } from './config.mjs';
import { renderTradeResults, renderWeekAhead } from './render.mjs';
import { getCalendar, getHeadlines, getTrades, SourceError, tradeWindowFor, weekStartFor } from './sources.mjs';
import { addDays, fromIst, istDate } from './time.mjs';

/**
 * When an edition for a send at `at` can be built: `previewHours` before the send, but not before its data is
 * complete (the trade week has ended and the sheet has synced; Forex Factory's feed has switched to the new week,
 * which happens on Sunday, New York time ≈ 10:30 AM IST).
 */
export function buildTimeFor(kind, at, previewHours) {
  const wanted = at.getTime() - previewHours * 3_600_000;
  const ready = kind === 'trades' ? tradeWindowFor(at).closesAt.getTime() + 20 * 60_000 : fromIst(addDays(weekStartFor(at), -1), '11:00').getTime();
  return new Date(Math.max(wanted, ready));
}

/** What the edition covers ("YYYY-MM-DD" IST days). */
export function periodFor(kind, at) {
  if (kind === 'trades') {
    const w = tradeWindowFor(at);
    return { start: w.from, end: w.to };
  }
  const start = weekStartFor(at);
  return { start, end: addDays(start, 6) };
}

/**
 * @param kind  "trades" | "week"
 * @param at    the scheduled send time (Date)
 * @param cfg   newsletterConfig()
 * @returns {Promise<{ skip?: string, subject?: string, preheader?: string, html?: string, text?: string,
 *                     period: {start: string, end: string}, notes: string[], data: object }>}
 * Throws SourceError when a source isn't ready or reachable (retry later).
 */
export async function buildEdition(kind, at, cfg, { siteName = BRAND, now = new Date() } = {}) {
  const sendDate = istDate(at);
  const period = periodFor(kind, at);

  if (kind === 'trades') {
    const w = tradeWindowFor(at);
    if (now < w.closesAt) throw new SourceError(`The trade week ends on ${w.to}; this edition can be built from ${istDate(w.closesAt)} 00:00 IST`);
    const t = await getTrades({ from: w.from, to: w.to, lots: cfg.lots, now });
    const data = { count: t.count, wins: t.wins, losses: t.losses, be: t.be, winRate: t.winRate, usd: t.usd, lots: t.lots, bySource: t.bySource, generatedAt: t.generatedAt };
    if (!t.count) return { skip: `No trades were recorded between ${w.from} and ${w.to}, so there is nothing to report.`, period, notes: t.warnings, data };
    return { ...renderTradeResults(t, { cfg, siteName, sendDate }), period, notes: t.warnings, data };
  }

  if (kind === 'week') {
    const cal = await getCalendar({ weekStart: period.start });
    let news;
    try {
      news = await getHeadlines({ since: new Date(now.getTime() - 4 * 86_400_000) });
    } catch (e) {
      news = { items: [], failed: [e.message] };
    }
    const { copy, usedAi, notes } = await writeWeekAhead(cal, news, cfg.ai);
    const out = renderWeekAhead(cal, news, copy, { cfg, siteName, sendDate });
    return {
      ...out,
      period,
      notes: [...notes, ...news.failed.map((f) => `News feed skipped: ${f}`)],
      data: {
        usedAi,
        events: cal.events.map((e) => ({ ...e, at: e.at.toISOString() })),
        headlines: copy.headlines.map((i) => news.items[i]).filter(Boolean).map((h) => ({ ...h, at: h.at.toISOString() })),
        headlinesRead: news.items.length,
      },
    };
  }

  throw new Error(`Unknown newsletter: ${kind}`);
}
