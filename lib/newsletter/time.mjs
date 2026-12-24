// Date helpers for the newsletters. Everything the reader sees is in Indian Standard Time (UTC+5:30, no DST);
// dates are passed around as "YYYY-MM-DD" strings (an IST calendar day) and instants as Date objects.

const IST_MS = 330 * 60_000;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Date → "YYYY-MM-DD" of that instant in IST. */
export const istDate = (d) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);

/** Date → "YYYY-MM-DDTHH:MM" in IST (the value of a datetime-local field). */
export const istDateTime = (d) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 16);

/** "YYYY-MM-DD" + "HH:MM" in IST → Date. */
export const fromIst = (ymd, hhmm = '00:00') => new Date(Date.parse(`${ymd}T${hhmm}:00Z`) - IST_MS);

/** "YYYY-MM-DD" ± n days. */
export const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 0 = Sunday … 6 = Saturday, for an IST calendar day. */
export const dayOfWeek = (ymd) => new Date(`${ymd}T00:00:00Z`).getUTCDay();

/** "sun".."sat" (or a full day name) → 0..6; null when it isn't a day. */
export function parseDay(v) {
  const i = DAYS.indexOf(String(v || '').trim().slice(0, 3).toLowerCase());
  return i < 0 ? null : i;
}

/** "7:00", "07:00" → "07:00"; null when it isn't a 24-hour time. */
export function parseTime(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/**
 * The send time this newsletter is working towards: the next `day` at `time` IST that is no earlier than
 * `now - graceHours`. The grace lets a send that is due (or a worker that was down for a moment) still go out
 * instead of jumping a week ahead.
 */
export function currentSlot(now, day, time, graceHours = 6) {
  const from = new Date(now.getTime() - graceHours * 3_600_000);
  let ymd = istDate(from);
  for (let i = 0; i < 8; i++, ymd = addDays(ymd, 1)) {
    if (dayOfWeek(ymd) !== day) continue;
    const at = fromIst(ymd, time);
    if (at >= from) return at;
  }
  throw new Error('No slot found');
}

/** "Tue, 22 Dec" */
export const fmtDay = (ymd) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`;
};

/** "22 December 2026" */
export const fmtLong = (ymd) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** "15–21 December 2026", "29 December 2026 – 4 January 2027", "28 Nov – 4 Dec 2026" style ranges. */
export function fmtRange(a, b) {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  if (ya === yb && ma === mb) return `${da}–${db} ${MONTHS[mb - 1]} ${yb}`;
  if (ya === yb) return `${da} ${MONTHS[ma - 1]} – ${db} ${MONTHS[mb - 1]} ${yb}`;
  return `${fmtLong(a)} – ${fmtLong(b)}`;
}

/** Short range for subjects: "15–21 Dec", "29 Dec – 4 Jan". */
export function fmtRangeShort(a, b) {
  const [, ma, da] = a.split('-').map(Number);
  const [, mb, db] = b.split('-').map(Number);
  return ma === mb ? `${da}–${db} ${MONTHS[mb - 1].slice(0, 3)}` : `${da} ${MONTHS[ma - 1].slice(0, 3)} – ${db} ${MONTHS[mb - 1].slice(0, 3)}`;
}

/** Date → "8:30 PM" in IST. */
export function fmtTime(d) {
  const t = new Date(d.getTime() + IST_MS);
  const h = t.getUTCHours();
  return `${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Date → "Sun, 27 Dec, 10:00 AM IST" */
export const fmtWhen = (d) => `${fmtDay(istDate(d))}, ${fmtTime(d)} IST`;

export const DAY_NAMES = DAYS;
