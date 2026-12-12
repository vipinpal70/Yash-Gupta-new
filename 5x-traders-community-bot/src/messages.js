// Every user-facing text of the 5X Traders community bot (Telegram HTML parse mode).
// Adapted from the old VIP bot (tg-discord-automation/src/bot/messages.js).

export const COMMUNITY = '5X Traders community';

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const orList = (labels) => (labels.length > 1 ? `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}` : labels[0] ?? '');
const accountKind = (broker) => (broker === 'xm' ? 'MT5 account' : broker === 'coinswitch' ? 'account' : 'email');

/* ------------------------------------------------------------------ welcome */

function sendLine(ids) {
  const parts = [];
  if (ids.includes('elefin')) parts.push(ids.includes('xm') ? 'your Elefin email' : 'the email you registered with on <b>Elefin</b>');
  if (ids.includes('xm')) parts.push('your <b>XM MT5 account ID</b>');
  const send = parts.length ? `Send ${parts.join(' or ')}` : '';
  const cs = ids.includes('coinswitch') ? 'CoinSwitch: log in on our website' : '';
  return [send, cs].filter(Boolean).join(' (').concat(send && cs ? ')' : '');
}

// `brokers`: the brokers people can verify with, e.g. [{ id: 'elefin', label: 'Elefin' }, …].
export const welcome = (firstName, brokerList) => {
  const brokers = brokerList.map((b) => b.label);
  return `
👋 <b>Hey ${esc(firstName) || 'Trader'}, welcome to the ${COMMUNITY}!</b>

You just found the doorway to our <b>private trading community</b> 🔐📈

Here's what's waiting for you inside:
📊 <b>Daily market outlook</b>: key levels, news and setups before the session opens
💡 <b>Setups as they form</b>: structure, entry zone and invalidation, with the reasoning
🧠 <b>Learn from real traders</b>: breakdowns of live trades, wins <i>and</i> losses
🤝 <b>A focused community</b>: no spam, no noise, just people levelling up

<b>How to get in (takes about 30 seconds):</b>
1️⃣ Tap <b>“Verify my account”</b> below${brokers.length > 1 ? ` and pick your broker (<b>${orList(brokers)}</b>)` : brokers.length ? ` (<b>${esc(brokers[0])}</b>)` : ''}
2️⃣ ${sendLine(brokerList.map((b) => b.id))}
3️⃣ Get your <b>personal join links</b> and you're in 🎟️

Already verified on our website? Connect Telegram there and you'll see your status here.

Ready? Let's go 👇`.trim();
};

export const verificationClosed = `
🔒 <b>Verification is closed right now.</b>

Please check back later or contact support.`.trim();

export const brokerClosed = (broker) => `
🔒 <b>${esc(broker)} verification is closed right now.</b>

Please check back later or contact support.`.trim();

export const chooseBroker = `
🏦 <b>Which broker is your trading account with?</b>

Pick one below.`.trim();

/* ------------------------------------------------------------------ account input */

export const askEmail = `
📧 <b>Send me the email address you use on your Elefin account.</b>

Just type it in the chat, e.g. <code>you@example.com</code>`.trim();

export const invalidEmail = `
🤔 Hmm, that doesn't look like a valid email.

Please send the exact email you registered with on Elefin, e.g. <code>you@example.com</code>`.trim();

export const askXm = `
🔢 <b>Send me your XM MT5 account ID.</b>

It's the number you log in to MetaTrader 5 with (numbers only), e.g. <code>12345678</code>`.trim();

export const invalidXm = `
🤔 Hmm, that doesn't look like an XM MT5 account ID.

Please send just the numbers, e.g. <code>12345678</code>`.trim();

export const coinswitchOnWebsite = (hasLink) => `
🪙 <b>CoinSwitch accounts are verified on our website.</b>

CoinSwitch needs you to log in with your CoinSwitch account, which can't be done inside Telegram.

1️⃣ ${hasLink ? 'Tap <b>“Log in on the website”</b> below' : 'Open our website'} and log in with <b>CoinSwitch</b>
2️⃣ Connect your Telegram account there
3️⃣ Come back here and send /status, or tap <b>Join</b> on the website

Everything you verify on the website shows up here too, and the other way round.`.trim();

export const checking = (broker) => `🔎 Checking your ${esc(broker)} account… one moment.`;
export const checkingAll = '🔎 Checking your broker accounts… one moment.';

export const notAffiliated = (broker, ref, hasLink) => `
😕 <b>We couldn't find ${broker === 'xm' ? `XM account <code>${esc(ref)}</code>` : `<code>${esc(ref)}</code>`} under our partner link.</b>

To unlock the ${COMMUNITY}, please <b>open ${broker === 'xm' ? 'an XM' : 'an Elefin'} account using the link below</b> 👇
${hasLink ? '' : '\n<i>(The sign-up link is being set up. Please check back shortly.)</i>\n'}
Already signed up through us? Double-check the ${broker === 'xm' ? 'account ID' : 'email for typos'} and send it again.`.trim();

export const accountTaken = (broker) => `
🚫 This ${broker === 'xm' ? 'XM account' : broker === 'coinswitch' ? 'CoinSwitch account' : 'Elefin email'} is already linked to another person.

If this is your ${accountKind(broker)} and you didn't link it, please contact support.`.trim();

/* ------------------------------------------------------------------ status */

const ruleLines = (results) => results.map((r) => `   ${r.passed ? '✅' : '❌'} ${esc(r.label)}\n        <i>You: ${esc(r.actual)}</i>`);

const BROKER_LABEL = { elefin: 'Elefin', xm: 'XM', coinswitch: 'CoinSwitch' };

/** One connected account: { broker, ref, state: passed|failed|not_found|error|unchecked|disabled, results } */
function accountBlock(a) {
  const head = `🏦 <b>${BROKER_LABEL[a.broker] ?? esc(a.broker)}</b> · <code>${esc(a.ref)}</code>`;
  switch (a.state) {
    case 'passed':
      return a.results?.length ? `${head}\n${ruleLines(a.results).join('\n')}` : `${head}\n   ✅ Meets the requirements`;
    case 'failed':
      return `${head}\n${ruleLines(a.results ?? []).join('\n')}`;
    case 'not_found':
      return `${head}\n   😕 Not found under our partner link`;
    case 'error':
      return `${head}\n   ⚠️ We couldn't check this account right now`;
    case 'disabled':
      return `${head}\n   🔒 ${BROKER_LABEL[a.broker] ?? 'This broker'} verification is turned off right now`;
    default:
      return `${head}\n   ⏳ Not checked yet. Tap <b>“Check again”</b>`;
  }
}

const VERDICT = {
  eligible: "🎉 <b>You're in!</b> You meet the requirements of the 5X Traders community. Tap <b>“Join the community”</b> below.",
  not_eligible: "❌ <b>Not eligible yet.</b> Complete the ❌ items on any one of your accounts, then tap <b>“Check again”</b> and you'll be in 🚀",
  revoked: '🔄 <b>Your access was reset.</b> Tap <b>“Check again”</b>: if you still meet the requirements, you get new join links.',
  unchecked: '⏳ <b>Not checked yet.</b> Tap <b>“Check again”</b> to check your accounts now.',
  error: "⚠️ <b>We couldn't reach the broker right now.</b> Your access hasn't changed. Please try <b>“Check again”</b> in a few minutes.",
};

/** { name, accounts, verdict (null = no verdict line), header } */
export const status = ({ name, accounts, verdict, header }) =>
  [
    header || `📋 <b>${esc(name) || 'Trader'}, here's your ${COMMUNITY} status</b>`,
    '',
    accounts.map(accountBlock).join('\n\n'),
    ...(verdict === null ? [] : ['', VERDICT[verdict] ?? VERDICT.unchecked]),
  ].join('\n');

export const verifiedHeader = (broker) => `👍 <b>Your ${esc(BROKER_LABEL[broker] ?? broker)} account is linked with us!</b>`;

/* ------------------------------------------------------------------ joining */

// Status of each place: 'link' (button to join) | 'member' (already in) | 'unavailable' | null (turned off)
const DISCORD_LINE = {
  link: "💬 <b>Discord server</b>: tap <b>“Join the Discord server”</b>, log in with Discord on our website and tap <b>Authorize</b>. You're added automatically. Use the Discord account you want to keep: it gets linked to your profile.",
  member: "💬 <b>Discord server</b>: ✅ you're already in.",
  unavailable: '💬 <b>Discord server</b>: ⚠️ not available right now. Tap <b>“Try again”</b> in a few minutes.',
};
const CHANNEL_LINE = {
  link: '📢 <b>Telegram group</b>: tap <b>“Join the Telegram group”</b>, then <b>Request to join</b>. The bot approves you right away.',
  member: "📢 <b>Telegram group</b>: ✅ you're already in.",
  unavailable: '📢 <b>Telegram group</b>: ⚠️ not available right now. Tap <b>“Try again”</b> in a few minutes.',
};

export const joinLinks = ({ discord, channel, minutes }) => {
  const lines = [discord && DISCORD_LINE[discord], channel && CHANNEL_LINE[channel]].filter(Boolean);
  const hasLink = discord === 'link' || channel === 'link';
  const allIn = [discord, channel].filter(Boolean).every((s) => s === 'member');
  return [
    allIn ? "✅ <b>You're all set!</b>" : `🚀 <b>Last step: join the ${COMMUNITY}!</b>`,
    '',
    lines.join('\n\n'),
    ...(hasLink ? ['', `⏳ Join links work for ${minutes} minutes and only for you. Send /join if they expire.`] : []),
  ].join('\n');
};

export const joiningClosed = `
🔒 <b>Joining is closed right now.</b>

You're verified. Please check back later or contact support.`.trim();

export const notEligibleYet = `
🔒 <b>You don't have access to the ${COMMUNITY} yet.</b>

Send /start to verify your broker account, or /status to see what's missing.`.trim();

export const banned = `
🚫 <b>Your access to the ${COMMUNITY} was removed.</b>

If you think this is a mistake, please contact support.`.trim();

export const blocked = `
🚫 <b>Your access has been removed.</b>

If you think this is a mistake, please contact support.`.trim();

export const channelJoined = `
🎉 <b>You're in!</b> Welcome to the private Telegram group of the ${COMMUNITY}. 📈🔥`.trim();

export const channelJoinDeclined = (botUsername) => `
🔒 <b>Your request to join the group wasn't approved.</b>

Only verified members of the ${COMMUNITY} can join. ${botUsername ? `Open @${esc(botUsername)} and send /start` : 'Send /start to this bot'} to verify your broker account and get your personal join link.`.trim();

/* ------------------------------------------------------------------ misc */

export const rateLimited = '⏱️ Too many checks in the last hour. Please wait a bit and try again later.';

export const genericError = '⚠️ Something went wrong on our side. Please try again in a few minutes.';

export const brokerError = (broker) => `⚠️ We couldn't reach ${esc(BROKER_LABEL[broker] ?? broker)} right now. Please try again in a few minutes.`;

export const help = `
<b>${COMMUNITY} bot</b>

/start: welcome and your status
/status: your accounts and what's missing
/join: get your personal join links
/verify: check your broker accounts again now
/help: show this message

You can also manage everything on our website: log in with your broker, connect Telegram and tap <b>Join</b>.`.trim();

/* ------------------------------------------------------------------ questionnaire */

export const askName = `
👋 <b>Welcome to the ${COMMUNITY}! Before we start, a quick introduction.</b>

What's your <b>full name</b>? Just type it below.`.trim();

export const invalidName = '🤔 Please send your name as plain text (2 to 64 characters).';

export const askPhone = (name) => `
Nice to meet you, <b>${esc(name)}</b>! 🙌

📱 Now share your <b>phone number</b>: tap <b>“Share my phone number”</b> below, or type it with the country code, e.g. <code>+44 7700 900123</code>.

We'll send you a code on Telegram to confirm it.`.trim();

export const invalidPhone = `
🤔 That doesn't look like a valid phone number.

Please include the country code, e.g. <code>+44 7700 900123</code>, or tap <b>“Share my phone number”</b>.`.trim();

export const phoneUnavailable = `
😕 We couldn't send a code to this number. It needs to be a phone number with a Telegram account.

Please check it and try again.`.trim();

export const askCode = (phone, length) => `
📨 We've sent a <b>${length}-digit code</b> to <code>${esc(phone)}</code> as a Telegram message (from “Verification Codes”).

Type the code here.`.trim();

export const codeCooldown = (seconds) => `⏱️ A code was just sent. You can ask for a new one in ${seconds} seconds.`;

export const invalidCodeFormat = (length) => `🔢 Please type the ${length}-digit code we sent you.`;

export const wrongCode = "❌ That code isn't right. Please check it and try again.";

export const codeExpired = '⌛ This code has expired or had too many tries. Tap <b>“Send a new code”</b>.';

export const profileDone = (name) => `✅ <b>Thanks, ${esc(name)}!</b> Your phone number is confirmed.`;
