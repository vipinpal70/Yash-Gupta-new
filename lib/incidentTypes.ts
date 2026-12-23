// Incident types from every product. Shared by the server (recording) and /spaceship (labels, filters).
// The 5X Traders community bot (5x-traders-community-bot/) and the website's community joining write the
// vip_bot ones; the source key stays "vip_bot" in the database.

export type Source = "vip_bot" | "videos" | "cashback" | "newsletter" | "indicators" | "support" | "website" | "spaceship" | "system";
export type Severity = "info" | "warning" | "error";

export const SOURCES: Record<Source, string> = {
  vip_bot: "5X Traders",
  videos: "Exclusive videos",
  cashback: "Cashback",
  newsletter: "Newsletter",
  indicators: "MTF indicators",
  support: "Support",
  website: "Website",
  spaceship: "Spaceship",
  system: "System",
};

export const INCIDENT_TYPES = {
  // Support widget
  support_ai_error: { label: "Support AI failed", severity: "error", hint: "The AI assistant couldn’t answer a ticket, so it was left for the team. Check Support → Settings (API key, model)." },
  // Brokers (any product)
  elefin_api_error: { label: "Elefin API error", severity: "error", hint: "Checking an account with Elefin failed. Check Integrations → Brokers." },
  xm_api_error: { label: "XM API error", severity: "error", hint: "Checking an XM account failed. Check Integrations → Brokers and test the connection." },
  coinswitch_api_error: { label: "CoinSwitch error", severity: "error", hint: "CoinSwitch login or lookup failed." },
  elefin_sync_failed: { label: "Elefin sync failed", severity: "error", hint: "Downloading the Elefin client list failed." },
  not_affiliated: { label: "Not affiliated", severity: "info", hint: "The account isn’t under Yash Gupta’s partner link. The person was shown the sign-up link." },
  requirements_failed: { label: "Requirements not met", severity: "info", hint: "The account is under the partner link but doesn’t meet the requirements yet." },
  referral_link_missing: { label: "Sign-up link not set", severity: "warning", hint: "Someone who isn’t affiliated got no sign-up link. Set it in Integrations → Brokers." },
  account_taken: { label: "Account already linked", severity: "warning", hint: "Someone tried a broker account that another person already verified." },
  // 5X Traders community (bot + website joining)
  discord_unavailable: { label: "Discord link unavailable", severity: "error", hint: "The bot couldn’t create a Discord join button. Check 5X Traders community → Settings." },
  discord_join_failed: { label: "Discord join failed", severity: "error", hint: "Adding someone to the server after “Authorize” failed." },
  discord_login_rejected: { label: "Discord login rejected", severity: "warning", hint: "A Discord login was refused (wrong account, already linked, or banned)." },
  discord_connection_error: { label: "Discord connection error", severity: "error", hint: "The bot couldn’t connect to Discord, e.g. an invalid bot token." },
  channel_unavailable: { label: "Channel link unavailable", severity: "error", hint: "The bot couldn’t create a Telegram channel link." },
  channel_join_declined: { label: "Channel join declined", severity: "info", hint: "Someone who isn’t verified (or is banned) asked to join the channel." },
  channel_approve_failed: { label: "Channel approval failed", severity: "error", hint: "Approving a verified person’s join request failed." },
  removal_failed: { label: "Kick/ban failed", severity: "error", hint: "A kick, ban or allow-rejoin failed." },
  phone_verification_failed: { label: "Phone verification failed", severity: "error", hint: "Sending or checking a phone code through Telegram Gateway failed." },
  bot_error: { label: "Bot error", severity: "error", hint: "Something unexpected went wrong in the Telegram bot." },
  // Telegram messages (any product)
  notify_failed: { label: "Telegram message failed", severity: "info", hint: "The bot couldn’t message someone, usually because they blocked it." },
  // Exclusive videos
  video_delivery_failed: { label: "Video delivery failed", severity: "error", hint: "Sending a video failed for a reason other than the person not having started the bot." },
  video_unavailable: { label: "Video unavailable", severity: "error", hint: "A video can’t be copied (bot not admin of the channel, or the message was deleted)." },
  telegram_login_failed: { label: "Telegram login failed", severity: "warning", hint: "Telegram Login on the website (login, connect or confirm) failed." },
  email_failed: { label: "Email failed", severity: "error", hint: "Sending an email (OTP code) failed. Check Exclusive videos → Settings → Email." },
  // Cashback
  cashback_join_failed: { label: "Cashback join failed", severity: "error", hint: "Checking an Elefin account while a member joined cashback failed. The member was asked to try again." },
  cashback_sync_failed: { label: "Cashback sync failed", severity: "error", hint: "The worker couldn’t read an account’s trades from Elefin. The window is retried later, so nothing is lost." },
  cashback_worker_error: { label: "Cashback worker error", severity: "error", hint: "A cashback worker cycle crashed. Check the worker (pm2 logs yash-cashback-worker)." },
  cashback_payout_error: { label: "Cashback payout error", severity: "error", hint: "A payout request or an approve / reject failed on the server." },
  // Newsletter (scripts/newsletter-worker.mjs)
  newsletter_build_failed: { label: "Newsletter build failed", severity: "error", hint: "A newsletter couldn’t be built (trade record, Forex Factory or news feeds unreachable or not ready). The worker retries every 15 minutes until the send time passes." },
  newsletter_send_failed: { label: "Newsletter send failed", severity: "error", hint: "Sending through the SMTP mailbox failed (login, sending limit or network). Sending pauses for 15 minutes (an hour when the mailbox’s daily limit is reached) and resumes where it stopped." },
  newsletter_worker_error: { label: "Newsletter worker error", severity: "error", hint: "A newsletter worker pass crashed. Check pm2 logs yash-gupta-newsletter-worker." },
  // Website
  site_error: { label: "Website error", severity: "error", hint: "A page or API on the website failed." },
} as const satisfies Record<string, { label: string; severity: Severity; hint: string }>;

export type IncidentType = keyof typeof INCIDENT_TYPES;
export const INCIDENT_STATUSES = ["open", "resolved", "ignored"] as const;
