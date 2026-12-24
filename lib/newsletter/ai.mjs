// Writes the week-ahead commentary from the calendar and the headlines, with the OpenAI-compatible API the
// support assistant uses (Support → AI & settings). Every field is checked: plain text, length limits, and no
// number that isn't in the source data (so the AI can't invent a figure). A field that fails is replaced by
// plain standard text, and the email still goes out.

import OpenAI from 'openai';
import { fmtDay, fmtTime } from './time.mjs';

const LIMITS = { subject: 80, dek: 190, lead: 230, body: 480, label: 24, title: 48, text: 300 };

const SYSTEM = `You write the "Week ahead" email of The Traders Circle By YG, a trading education brand whose readers trade USD, gold (XAUUSD) and Bitcoin.
Rules:
- Use ONLY the facts in the calendar and headlines provided. Never invent numbers, dates, prices, quotes or events.
- Neutral and factual. No trade recommendations, no price targets, no predictions stated as fact, no hype, no emojis.
- Plain English, short sentences. Times are IST. Write "gold" or "XAUUSD", "Bitcoin" or "BTC".
- Reply with one JSON object and nothing else.`;

const TASK = `Return JSON with exactly these keys:
{"subject": "email subject, max 70 characters, starting with 'The week ahead:' and naming the 2-3 biggest events",
 "dek": "one sentence (max 180 characters) on what the week means for USD, gold and Bitcoin",
 "lead": "one sentence (max 220 characters) setting the scene, using the headlines",
 "body": "two or three sentences (max 460 characters) on what traders are watching and why, using the headlines and calendar",
 "watch": [{"label": "2-3 word tag such as HIGH IMPACT or HOLIDAY LIQUIDITY", "title": "max 45 characters", "text": "max 290 characters"}, {"label": "...", "title": "...", "text": "..."}],
 "headlines": [up to 3 numbers of the most relevant headlines from the list, most important first]}`;

const clean = (s, max) =>
  String(s ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const NUM = /\d+(?:[.,]\d+)*/g;
const normNum = (n) => n.replace(/,/g, '').replace(/\.0+$/, '').replace(/^0+(?=\d)/, '');

/** Numbers in `text` that don't appear anywhere in `allowed`. */
function strayNumbers(text, allowed) {
  return (text.match(NUM) || []).map(normNum).filter((n) => !allowed.has(n));
}

function sourceText(cal, news) {
  const events = cal.events.map(
    (e, i) =>
      `${i + 1}. ${fmtDay(e.ymd)} ${e.allDay ? 'all day' : fmtTime(e.at)} IST | ${e.title} | impact: ${e.impact}${e.forecast ? ` | forecast ${e.forecast}` : ''}${e.previous ? ` | previous ${e.previous}` : ''} | watch: ${e.watch}`,
  );
  const heads = news.items.map((h, i) => `[${i + 1}] ${h.source}, ${h.at.toISOString().slice(0, 10)}: ${h.title}${h.summary ? ` — ${h.summary}` : ''}`);
  return `Week: ${cal.weekStart} to ${cal.weekEnd}\n\nCALENDAR\n${events.join('\n') || '(no USD events)'}\n\nHEADLINES\n${heads.join('\n')}`;
}

/** Plain standard text, used when the AI is off, fails, or writes something that doesn't pass the checks. */
export function fallbackCopy(cal, news) {
  const high = cal.events.filter((e) => e.impact === 'High');
  const names = [...new Set(high.map((e) => e.title.replace(/^US /, '').replace(/\s+[mqy]\/[mqy]$/i, '')))].slice(0, 2);
  const holiday = cal.events.find((e) => e.impact === 'Holiday');
  const expiry = cal.events.find((e) => /options expiry/.test(e.title));
  const second = holiday || expiry || high[1];
  return {
    subject: names.length ? `The week ahead: ${names.join(', ')} and more` : 'The week ahead: key events for USD, gold and Bitcoin',
    dek: 'The events that matter for USD, gold (XAUUSD) and Bitcoin this week. Monitor volatility around scheduled announcements.',
    lead: 'Here are the scheduled releases and market events to plan around this week.',
    body: 'Check the calendar before opening a position, and expect spreads and volatility to rise around high-impact releases. Wait for price confirmation after the news rather than entering immediately before it.',
    watch: [
      high[0]
        ? { label: 'High impact', title: high[0].title, text: 'A surprise relative to the forecast can move USD pricing and rate expectations, which gold and Bitcoin often react to.' }
        : { label: 'Calendar', title: 'A quieter week for US data', text: 'With fewer high-impact releases scheduled, liquidity and headlines can matter more than data. Keep position sizes in line with your plan.' },
      second
        ? { label: second.impact === 'Holiday' ? 'Holiday liquidity' : second.watch === 'Crypto' ? 'Bitcoin' : 'High impact', title: second.title.replace(/ \(Deribit\)$/, ''), text: second.impact === 'Holiday' ? 'Thin holiday trading can widen spreads and produce irregular price movements. Check your broker’s holiday hours.' : second.watch === 'BTC' ? 'Options expiries can bring hedging flows and extra volatility around the settlement time.' : 'Another scheduled release that can move USD, gold and Bitcoin. Avoid entering impulsively just before it.' }
        : { label: 'Risk', title: 'Protect capital', text: 'Avoid forcing trades when market structure and confirmation are unclear, and keep predefined stop-loss and risk limits.' },
    ],
    headlines: pickHeadlines(news.items),
  };
}

/** One gold, one Bitcoin and one US-macro headline when there are some, else the newest. */
function pickHeadlines(items) {
  const out = [];
  for (const re of [/\b(gold|xau)/i, /\b(bitcoin|btc|crypto)/i, /\b(fed|fomc|pce|cpi|inflation|gdp|payrolls|jobs|dollar|usd|treasury)/i]) {
    const i = items.findIndex((h, k) => !out.includes(k) && re.test(h.title));
    if (i >= 0) out.push(i);
  }
  for (let k = 0; out.length < 3 && k < items.length; k++) if (!out.includes(k)) out.push(k);
  return out;
}

/** @returns {{ copy: ReturnType<typeof fallbackCopy>, usedAi: boolean, notes: string[] }} */
export async function writeWeekAhead(cal, news, ai) {
  const fallback = fallbackCopy(cal, news);
  if (!ai.apiKey) return { copy: fallback, usedAi: false, notes: ['AI commentary is off (no API key in Support → AI & settings), so standard text was used.'] };

  const source = sourceText(cal, news);
  const allowed = new Set([...(source.match(NUM) || []).map(normNum), ...Array.from({ length: 31 }, (_, i) => String(i + 1))]);
  let raw;
  try {
    const client = new OpenAI({ apiKey: ai.apiKey, baseURL: ai.baseUrl, timeout: 90_000, maxRetries: 1 });
    const req = { model: ai.model, temperature: 0.4, max_tokens: 1000, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: `${source}\n\n${TASK}` }] };
    const res = await client.chat.completions.create({ ...req, response_format: { type: 'json_object' } }).catch((e) => {
      if (e?.status === 400) return client.chat.completions.create(req); // providers without JSON mode
      throw e;
    });
    raw = res.choices?.[0]?.message?.content ?? '';
  } catch (e) {
    return { copy: fallback, usedAi: false, notes: [`The AI didn’t answer (${String(e?.message || e).slice(0, 160)}), so standard text was used.`] };
  }

  let out;
  try {
    out = JSON.parse((/\{[\s\S]*\}/.exec(raw) || [''])[0]);
  } catch {
    return { copy: fallback, usedAi: false, notes: ['The AI’s answer wasn’t valid JSON, so standard text was used.'] };
  }

  const notes = [];
  const pick = (key, value, max, fb) => {
    const v = clean(value, max);
    if (v.length < 12) return fb;
    const stray = strayNumbers(v, allowed);
    if (stray.length) {
      notes.push(`AI ${key} mentioned numbers not in the sources (${stray.slice(0, 3).join(', ')}); standard text used instead.`);
      return fb;
    }
    return v;
  };
  const copy = {
    subject: pick('subject', out.subject, LIMITS.subject, fallback.subject),
    dek: pick('dek', out.dek, LIMITS.dek, fallback.dek),
    lead: pick('lead', out.lead, LIMITS.lead, fallback.lead),
    body: pick('body', out.body, LIMITS.body, fallback.body),
    watch: [0, 1].map((i) => {
      const w = Array.isArray(out.watch) ? out.watch[i] || {} : {};
      const fb = fallback.watch[i];
      const title = pick(`watch ${i + 1} title`, w.title, LIMITS.title, null);
      const text = pick(`watch ${i + 1} text`, w.text, LIMITS.text, null);
      if (!title || !text) return fb;
      return { label: clean(w.label, LIMITS.label) || fb.label, title, text };
    }),
    headlines: (Array.isArray(out.headlines) ? out.headlines : [])
      .map((n) => Number(n) - 1)
      .filter((i, k, a) => Number.isInteger(i) && i >= 0 && i < news.items.length && a.indexOf(i) === k)
      .slice(0, 3),
  };
  if (!copy.subject.toLowerCase().startsWith('the week ahead')) copy.subject = fallback.subject;
  if (!copy.headlines.length) copy.headlines = fallback.headlines;
  return { copy, usedAi: true, notes };
}
