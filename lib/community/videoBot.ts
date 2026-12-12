import "server-only";
import { exec, one } from "../db";
import { logActivity, recordIncident } from "../log";
import { upsertPersonByTelegram, type Person } from "../people";
import { flag, type Settings } from "../settings";
import { tg } from "../telegram";
import { normalizeUrl } from "../vip/config";
import {
  answerTelegramLogin,
  openTelegramLogin,
  setTelegramLoginPrompt,
  type TgPurpose,
} from "../member/telegramLogin";
import {
  DeliveryError,
  deliverVideos,
  recordDelivery,
} from "../videos/delivery";
import {
  MEMBER_SELECT,
  memberLabel,
  memberVideos,
  minutesLabel,
  pendingVideoIds,
  setPendingVideos,
  type MemberVideo,
  type VideoMember,
} from "../videos/members";

/*
 * The VIDEO DELIVERY bot (telegram.bot_token), driven by the website webhook /api/bot/webhook.
 * Implements docs/bot-rewrite/videos.md: /start [video] (sends pending_video_ids), /videos (lesson list with
 * inline Get buttons), the callbacks, and the status / not-linked screens. Deliveries go through
 * lib/videos/delivery.ts (channel 'bot'). Every private message marks people.video_bot_started_at.
 */

type TgUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  is_bot?: boolean;
};
type TgMessage = {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
};
type TgCallbackQuery = {
  id: string;
  from: TgUser;
  data?: string;
  message?: { message_id: number; chat: { id: number; type?: string } };
};
export type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
};

type Button = { text: string; callback_data?: string; url?: string };
type Screen = { text: string; keyboard: { inline_keyboard: Button[][] } };
type Ctx = { s: Settings; token: string; site: string };

const PAGE_SIZE = 10;
const esc = (v: string) =>
  v.replace(
    /[&<>]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!,
  );
const trim = (v: string, n: number) =>
  v.length > n ? `${v.slice(0, n - 1)}…` : v;
const httpsUrl = (u: string | undefined | null) =>
  u && /^https:\/\//i.test(u.trim()) ? u.trim() : null;
const msUntil = (iso: string | null) =>
  iso ? Date.parse(iso) - Date.now() : 0;

/** Compact time for buttons: "45m", "2h 5m", "3d 4h". */
function shortWait(ms: number) {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  if (h < 24) return mins % 60 ? `${h}h ${mins % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

const findMember = (telegramId: number | string) =>
  one<VideoMember>(
    `${MEMBER_SELECT} WHERE a.product = 'videos' AND p.telegram_id = ?`,
    [String(telegramId)],
  );
const isBlocked = (m: VideoMember) =>
  !!Number(m.person_blocked) || m.status === "banned";
const isEligible = (m: VideoMember) =>
  !isBlocked(m) && Number(m.eligible) === 1 && m.status === "active";

/** Every private message or button press: make sure the person exists and remember they started this bot. */
async function touchPerson(from: TgUser): Promise<Person> {
  const person = await upsertPersonByTelegram("videos", {
    id: from.id,
    username: from.username ?? null,
    first_name: from.first_name ?? null,
    last_name: from.last_name ?? null,
  });
  await exec(
    "UPDATE people SET video_bot_started_at = COALESCE(video_bot_started_at, UTC_TIMESTAMP()) WHERE id = ?",
    [person.id],
  );
  return person;
}

/* ---------------------------------------------------------------- sending */

function send(ctx: Ctx, chatId: number, screen: Screen) {
  return tg(ctx.token, "sendMessage", {
    chat_id: chatId,
    text: screen.text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: screen.keyboard,
  });
}

/** Replaces a bot message with a new screen ("message is not modified" is ignored). */
function edit(ctx: Ctx, chatId: number, messageId: number, screen: Screen) {
  return tg(ctx.token, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: screen.text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: screen.keyboard,
  }).catch(() => {});
}

/* ---------------------------------------------------------------- screens */

/** Not signed up / never connected this Telegram on the website. */
function notLinkedScreen(ctx: Ctx): Screen {
  const login = `${ctx.site}/login`;
  return {
    text: `To get the ${esc(ctx.s["site.name"] || "The Trader Circle")} videos, log in at ${esc(login)} and connect this Telegram account. Then come back and send /videos.`,
    keyboard: {
      inline_keyboard: httpsUrl(login)
        ? [[{ text: "🌐 Log in on the website", url: login }]]
        : [],
    },
  };
}

/** Telegram is connected to a website account, but it has no exclusive videos access yet. */
function noAccessScreen(ctx: Ctx): Screen {
  const page =
    httpsUrl(ctx.s["videos.page_url"]) ?? httpsUrl(`${ctx.site}/exclusive`);
  return {
    text: `Your Telegram is connected to your ${esc(ctx.s["site.name"] || "The Trader Circle")} account, but you don’t have access to the mentorship videos yet. Verify your trading account on the website to unlock them.`,
    keyboard: {
      inline_keyboard: page
        ? [[{ text: "🌐 Open the website", url: page }]]
        : [],
    },
  };
}

function statusScreen(ctx: Ctx, m: VideoMember, greeting?: string): Screen {
  const support =
    httpsUrl(ctx.s["videos.support_url"]) ??
    httpsUrl(ctx.s["site.telegram_url"]);
  const page = httpsUrl(ctx.s["videos.page_url"]);
  const supportRow: Button[][] = support
    ? [[{ text: "💬 Contact support", url: support }]]
    : [];
  const hello = greeting ? `${greeting}\n\n` : "";
  const label = esc(memberLabel(m));
  if (isBlocked(m)) {
    return {
      text: `${hello}⛔ <b>Your access is blocked.</b>\n\nYour Telegram is linked to <b>${label}</b>, but this account can’t receive the mentorship videos right now. If you think this is a mistake, please contact support.`,
      keyboard: { inline_keyboard: supportRow },
    };
  }
  if (!isEligible(m)) {
    return {
      text: `${hello}⚠️ <b>Not eligible right now.</b>\n\nYour Telegram is linked to <b>${label}</b>, but the account doesn’t currently meet the requirements for the mentorship videos. Verify again on the website once it does.`,
      keyboard: {
        inline_keyboard: [
          ...(page ? [[{ text: "🌐 Open the website", url: page }]] : []),
          ...supportRow,
        ],
      },
    };
  }
  return {
    text: `${hello}✅ <b>You’re already linked</b> as <b>${label}</b> and eligible for the mentorship videos.\n\nTap below to see the lessons and get them here.`,
    keyboard: {
      inline_keyboard: [[{ text: "🎬 Get videos", callback_data: "menu:0" }]],
    },
  };
}

function lessonButton(v: MemberVideo, page: number): Button {
  const title = trim(v.title, 40);
  const data = `v:${v.id}:${page}`;
  if (v.status === "cooldown")
    return {
      text: `⏳ ${title} · ${shortWait(msUntil(v.availableAt))}`,
      callback_data: data,
    };
  if (v.status === "sent") return { text: `✅ ${title}`, callback_data: data };
  return { text: `▶️ ${title}`, callback_data: data };
}

async function videoListScreen(
  ctx: Ctx,
  m: VideoMember,
  requestedPage: number,
): Promise<Screen> {
  const videos = await memberVideos(m, ctx.s);
  const back: Button[] = [{ text: "« Back", callback_data: "home" }];
  if (!videos.length)
    return {
      text: "🎬 <b>Your mentorship videos</b>\n\nNo videos are available yet. Please check back later.",
      keyboard: { inline_keyboard: [back] },
    };

  const pages = Math.ceil(videos.length / PAGE_SIZE);
  const page = Math.min(Math.max(0, requestedPage), pages - 1);
  const slice = videos.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const available = videos.filter((v) => v.status === "available").length;
  const rows: Button[][] = slice.map((v) => [lessonButton(v, page)]);
  if (pages > 1) {
    const nav: Button[] = [];
    if (page > 0)
      nav.push({ text: "‹ Prev", callback_data: `menu:${page - 1}` });
    nav.push({ text: `${page + 1} / ${pages}`, callback_data: `menu:${page}` });
    if (page < pages - 1)
      nav.push({ text: "Next ›", callback_data: `menu:${page + 1}` });
    rows.push(nav);
  }
  if (available > 1)
    rows.push([
      {
        text: `📥 Get all available (${available})`,
        callback_data: `all:${page}`,
      },
    ]);
  rows.push(back);
  const legend = flag(ctx.s["videos.allow_redelivery"])
    ? "▶️ available · ⏳ time left until you can get it again"
    : "▶️ available · ✅ already sent";
  const pageInfo = pages > 1 ? ` (page ${page + 1} of ${pages})` : "";
  return {
    text: `🎬 <b>Your mentorship videos</b>${pageInfo}\n\nTap a lesson to receive it here. ${available ? `${available} available now.` : "Nothing new to get right now."}\n<i>${legend}</i>`,
    keyboard: { inline_keyboard: rows },
  };
}

/* ---------------------------------------------------------------- delivery */

/**
 * Delivers videos (§3) and tells the person about anything skipped or failed.
 * getAll: intro/outro around the delivery. Without ids = every available video (lib/videos/delivery does the
 * intro/outro itself); with ids (several pending videos) the intro/outro are sent here.
 */
async function deliverAndReport(
  ctx: Ctx,
  m: VideoMember,
  chatId: number,
  opts: { ids?: number[]; getAll: boolean },
) {
  const notify = (text: string) =>
    tg(ctx.token, "sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }).catch(() => {});
  const actor = { type: "user" as const, id: m.telegram_id };
  const protect = flag(ctx.s["videos.protect_content"]);
  const wrapHere = opts.getAll && !!opts.ids;
  try {
    if (wrapHere) {
      const avail = (await memberVideos(m, ctx.s)).filter(
        (v) => opts.ids!.includes(v.id) && v.status === "available",
      );
      const intro = ctx.s["videos.intro_message"]?.trim();
      if (avail.length && intro) {
        const r = await tg<{ message_id: number }>(ctx.token, "sendMessage", {
          chat_id: chatId,
          text: intro,
          parse_mode: "HTML",
          protect_content: protect,
          disable_web_page_preview: true,
        }).catch(() => null);
        if (r)
          await recordDelivery({
            personId: m.person_id,
            videoId: null,
            telegramId: String(chatId),
            channel: "bot",
            ok: true,
            messageId: r.message_id,
          });
      }
    }
    const report = await deliverVideos(m, ctx.s, {
      videoIds: opts.getAll && !opts.ids ? undefined : opts.ids,
      channel: "bot",
      actor,
    });
    if (wrapHere && report.sent > 0) {
      const outro = ctx.s["videos.outro_message"]?.trim();
      if (outro) {
        const r = await tg<{ message_id: number }>(ctx.token, "sendMessage", {
          chat_id: chatId,
          text: outro,
          parse_mode: "HTML",
          protect_content: protect,
          disable_web_page_preview: true,
        }).catch(() => null);
        if (r)
          await recordDelivery({
            personId: m.person_id,
            videoId: null,
            telegramId: String(chatId),
            channel: "bot",
            ok: true,
            messageId: r.message_id,
          });
      }
    }
    const notes = report.results
      .filter((r) => !r.ok)
      .map(
        (r) =>
          `• ${esc(r.title)}: ${esc(r.skipped ? (r.error ?? "Not available") : "couldn't be sent, please try again later")}`,
      );
    if (notes.length)
      await notify(`Some videos weren't sent:\n${notes.join("\n")}`);
  } catch (e) {
    if (e instanceof DeliveryError) {
      if (e.code === "need_start") return; // they blocked the bot meanwhile: nothing more will get through
      return notify(esc(e.message));
    }
    await recordIncident({
      source: "videos",
      type: "bot_error",
      reason: `Bot delivery failed: ${(e as Error).message}`.slice(0, 255),
      personId: m.person_id,
      telegramId: m.telegram_id,
      error: e,
    });
    await notify("Sorry, something went wrong. Please try again in a moment.");
  }
}

/* ---------------------------------------------------------------- handlers */

/* ---------------------------------------------------------------- "Log in with Telegram" (lib/member/telegramLogin.ts) */

const LOGIN_ACTION: Record<TgPurpose, string> = {
  login: "log in to the website with this Telegram account",
  connect: "connect this Telegram account to an account on the website",
  confirm: "confirm a broker account sign-in on the website",
};

/** /start login_<token>: ask "Log in?" with Yes / No. The answer is what the waiting browser polls for. */
async function onLoginStart(ctx: Ctx, msg: TgMessage, token: string) {
  const from = msg.from!;
  const r = await openTelegramLogin(token, from);
  if (!r.ok) {
    const text =
      r.reason === "expired"
        ? "⌛ This login link has expired. Go back to the website and tap <b>Log in with Telegram</b> again."
        : r.reason === "used"
          ? "This login link was already used. Go back to the website and start again if you still need to log in."
          : "This login link isn’t valid. Go back to the website and tap <b>Log in with Telegram</b> again.";
    return tg(ctx.token, "sendMessage", {
      chat_id: msg.chat.id,
      text,
      parse_mode: "HTML",
    });
  }
  const site = esc(ctx.s["site.name"] || "The Trader Circle");
  const sent = await tg<{ message_id: number }>(ctx.token, "sendMessage", {
    chat_id: msg.chat.id,
    parse_mode: "HTML",
    text: `🔐 <b>${site}</b>\n\nSomeone asked to ${LOGIN_ACTION[r.purpose]} just now.\n\nTap <b>Yes</b> only if it was you, on your own device.`,
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Yes, it’s me", callback_data: `tl:y:${r.id}` },
          { text: "✖️ No", callback_data: `tl:n:${r.id}` },
        ],
      ],
    },
  });
  if (sent?.message_id) await setTelegramLoginPrompt(r.id, sent.message_id);
}

async function onLoginAnswer(
  ctx: Ctx,
  cq: TgCallbackQuery,
  id: string,
  yes: boolean,
) {
  const res = await answerTelegramLogin(id, cq.from.id, yes);
  await tg(ctx.token, "answerCallbackQuery", {
    callback_query_id: cq.id,
    text: res === "approved" ? "Logged in" : "",
  }).catch(() => {});
  const text =
    res === "approved"
      ? "✅ <b>Done.</b> Go back to your browser: you’re being logged in automatically."
      : res === "denied"
        ? "✖️ Declined. Nobody was logged in."
        : res === "expired"
          ? "⌛ This login request expired. Start again on the website."
          : "This login request is no longer valid.";
  if (cq.message)
    await tg(ctx.token, "editMessageText", {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text,
      parse_mode: "HTML",
    }).catch(() => {});
}

async function onMessage(ctx: Ctx, msg: TgMessage) {
  const from = msg.from!;
  const chatId = msg.chat.id;
  const [cmd, payload] = (msg.text ?? "").trim().split(/\s+/);
  const command = (cmd ?? "").toLowerCase().split("@")[0];
  if (command === "/start" && payload?.startsWith("login_"))
    return onLoginStart(ctx, msg, payload.slice(6));
  await touchPerson(from);

  const member = await findMember(from.id);
  if (command === "/start") {
    await logActivity({
      source: "videos",
      action: "videos.bot_start",
      actorType: "user",
      actorId: String(from.id),
      personId: member?.person_id ?? null,
      telegramId: String(from.id),
      summary: `Started the video bot${payload ? ` (${payload.slice(0, 40)})` : ""}`,
    });
  }
  if (!member) {
    // Signed up on the website (logged in or connected a broker account) but no videos access yet?
    const known = await one<{ signed_up: number }>(
      `SELECT (EXISTS(SELECT 1 FROM member_sessions s WHERE s.person_id = p.id) OR EXISTS(SELECT 1 FROM broker_accounts b WHERE b.person_id = p.id)) AS signed_up
       FROM people p WHERE p.telegram_id = ?`,
      [String(from.id)],
    );
    return send(
      ctx,
      chatId,
      Number(known?.signed_up) ? noAccessScreen(ctx) : notLinkedScreen(ctx),
    );
  }

  if (command === "/start") {
    // Videos requested on the website before the person could be messaged: send them now.
    const pending = pendingVideoIds(member);
    if (pending.length && isEligible(member)) {
      await setPendingVideos(member.person_id, null);
      await deliverAndReport(ctx, member, chatId, {
        ids: pending,
        getAll: pending.length > 1,
      });
    }
    const name = from.first_name ? `, ${esc(from.first_name)}` : "";
    return send(
      ctx,
      chatId,
      statusScreen(
        ctx,
        (await findMember(from.id)) ?? member,
        `👋 Welcome${name}!`,
      ),
    );
  }
  if (command === "/videos") {
    if (!isEligible(member))
      return send(ctx, chatId, statusScreen(ctx, member));
    return send(ctx, chatId, await videoListScreen(ctx, member, 0));
  }
  return send(ctx, chatId, statusScreen(ctx, member));
}

async function onCallback(ctx: Ctx, cq: TgCallbackQuery) {
  const answer = (text = "", alert = false) =>
    tg(ctx.token, "answerCallbackQuery", {
      callback_query_id: cq.id,
      text,
      show_alert: alert,
    }).catch(() => {});
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const messageId = cq.message?.message_id;
  const show = (screen: Screen) =>
    messageId
      ? edit(ctx, chatId, messageId, screen)
      : send(ctx, chatId, screen);
  const login = /^tl:([yn]):(\d+)$/.exec(cq.data ?? "");
  if (login) return onLoginAnswer(ctx, cq, login[2], login[1] === "y");
  await touchPerson(cq.from);

  const member = await findMember(cq.from.id);
  if (!member) {
    await answer("Verify your account on the website first.", true);
    return show(notLinkedScreen(ctx));
  }
  if (isBlocked(member)) {
    await answer("Your access is blocked.", true);
    return show(statusScreen(ctx, member));
  }
  if (!isEligible(member)) {
    await answer("Your account isn't eligible right now.", true);
    return show(statusScreen(ctx, member));
  }

  const data = cq.data ?? "";
  let m: RegExpMatchArray | null;
  if (data === "home") {
    await answer();
    return show(statusScreen(ctx, member));
  }
  if ((m = data.match(/^menu:(\d+)$/))) {
    await answer();
    return show(await videoListScreen(ctx, member, Number(m[1])));
  }
  // One lesson. Older list messages used "get:<id>"; treat them the same, on page 0.
  if ((m = data.match(/^v:(\d+):(\d+)$/)) || (m = data.match(/^get:(\d+)$/))) {
    const videoId = Number(m[1]);
    const page = Number(m[2] ?? 0);
    const video = (await memberVideos(member, ctx.s)).find(
      (v) => v.id === videoId,
    );
    if (!video) {
      await answer("This video is no longer available.", true);
      return show(await videoListScreen(ctx, member, page));
    }
    if (video.status === "cooldown") {
      await answer(
        `⏳ You can get "${trim(video.title, 60)}" again in ${minutesLabel(msUntil(video.availableAt))}.`,
        true,
      );
      return show(await videoListScreen(ctx, member, page));
    }
    if (video.status === "sent")
      return answer(
        `✅ You've already received "${trim(video.title, 60)}". Check this chat for it.`,
        true,
      );
    await answer(`Sending "${trim(video.title, 60)}"…`);
    await deliverAndReport(ctx, member, chatId, {
      ids: [videoId],
      getAll: false,
    });
    return show(
      await videoListScreen(
        ctx,
        (await findMember(cq.from.id)) ?? member,
        page,
      ),
    );
  }
  if ((m = data.match(/^all:(\d+)$/)) || data === "get:all") {
    const page = Number(m?.[1] ?? 0);
    const available = (await memberVideos(member, ctx.s)).filter(
      (v) => v.status === "available",
    );
    if (!available.length) {
      await answer("Nothing new to get right now.", true);
      return show(await videoListScreen(ctx, member, page));
    }
    await answer(
      `Sending ${available.length} video${available.length === 1 ? "" : "s"}…`,
    );
    await deliverAndReport(ctx, member, chatId, { getAll: true });
    return show(
      await videoListScreen(
        ctx,
        (await findMember(cq.from.id)) ?? member,
        page,
      ),
    );
  }
  return answer();
}

/** Handles one webhook update. Never throws (problems become a bot_error incident). */
export async function handleVideoBotUpdate(
  update: TgUpdate,
  s: Settings,
  siteOrigin: string,
) {
  const ctx: Ctx = {
    s,
    token: s["telegram.bot_token"],
    site: normalizeUrl(siteOrigin),
  };
  const tgId =
    update.message?.from?.id ?? update.callback_query?.from.id ?? null;
  try {
    if (
      update.message?.from &&
      !update.message.from.is_bot &&
      update.message.chat.type === "private" &&
      typeof update.message.text === "string"
    ) {
      await onMessage(ctx, update.message);
    } else if (update.callback_query && !update.callback_query.from.is_bot) {
      await onCallback(ctx, update.callback_query);
    } else if (
      update.message?.from &&
      !update.message.from.is_bot &&
      update.message.chat.type === "private"
    ) {
      // Stickers, photos…: still a message, so they've started the bot.
      await touchPerson(update.message.from);
    }
  } catch (e) {
    await recordIncident({
      source: "videos",
      type: "bot_error",
      reason: (e as Error).message.slice(0, 255),
      telegramId: tgId,
      details: { update_id: update.update_id },
      error: e,
    });
  }
}
