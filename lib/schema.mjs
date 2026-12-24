// Shared database schema for the whole Yash Gupta ecosystem:
//   - the public website (this repo)
//   - /spaceship, the one admin panel for everything
//   - the VIP bot (tg-discord-automation: Telegram bot + Discord server + Telegram channel)
//   - Exclusive videos (verify a broker account on the website, get videos on Telegram)
//
// Declarative: `migrate()` creates any missing table, column or index listed here.
// Existing columns are never dropped or altered, so the bot and the website can both run it safely.
// Plain JS (.mjs) so the bot (Node, no TypeScript) can import this exact file. See docs/BOT_REWRITE.md.
//
// Conventions
//   - Every time is UTC (DATETIME written with UTC_TIMESTAMP()).
//   - `product` is one of: 'vip' (VIP bot: Discord + Telegram channel), 'videos' (exclusive videos), 'website'.
//   - `broker` is one of: 'elefin' | 'xm' | 'coinswitch'.
//   - `source` on logs says which program wrote the row: 'vip_bot' | 'videos' | 'website' | 'spaceship' | 'system'.

const TS = 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP';
const TS_UPD = 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP';

export const tables = {
  /* ------------------------------------------------------------------ admin panel */

  // People who can sign in to /spaceship. Passwords are bcrypt hashes ($2…).
  // role: super (everything) | readonly (see everything) | custom (see everything + `permissions`).
  // session_version goes up on password change / role change, which signs out existing sessions.
  admins: {
    columns: {
      id: 'INT UNSIGNED NOT NULL AUTO_INCREMENT',
      username: 'VARCHAR(64) NOT NULL',
      display_name: 'VARCHAR(128) NULL',
      password_hash: 'VARCHAR(255) NOT NULL',
      role: "VARCHAR(20) NOT NULL DEFAULT 'readonly'",
      permissions: 'TEXT NULL', // JSON array of permission ids (see lib/permissions.ts)
      session_version: 'INT NOT NULL DEFAULT 0',
      is_active: 'TINYINT(1) NOT NULL DEFAULT 1',
      created_by: 'INT UNSIGNED NULL',
      last_login_at: 'DATETIME NULL',
      last_login_ip: 'VARCHAR(64) NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: { uq_admins_username: { columns: ['username'], unique: true } },
  },

  // Every sign-in attempt to /spaceship (success or not). Used for lock-out and auditing.
  admin_login_attempts: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      username: 'VARCHAR(64) NOT NULL',
      admin_id: 'INT UNSIGNED NULL',
      success: 'TINYINT(1) NOT NULL DEFAULT 0',
      reason: 'VARCHAR(100) NULL',
      ip: 'VARCHAR(64) NULL',
      user_agent: 'VARCHAR(255) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: {
      idx_login_user_time: { columns: ['username', 'created_at'] },
      idx_login_ip_time: { columns: ['ip', 'created_at'] },
    },
  },

  // Website member logins ("My account"): one row per signed-in browser. The cookie holds a random token;
  // only its SHA-256 is stored. Admins can see and revoke sessions in /spaceship → People.
  member_sessions: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      token_hash: 'CHAR(64) NOT NULL',
      method: 'VARCHAR(20) NOT NULL', // email | telegram (elefin | xm | coinswitch on sessions from before email login)
      email_verified: 'TINYINT(1) NOT NULL DEFAULT 0',
      ip: 'VARCHAR(64) NULL',
      user_agent: 'VARCHAR(255) NULL',
      created_at: TS,
      last_seen_at: 'DATETIME NULL',
      expires_at: 'DATETIME NOT NULL',
      revoked_at: 'DATETIME NULL',
      revoked_by: 'VARCHAR(64) NULL', // 'member' (logout) or an admin username
    },
    primaryKey: ['id'],
    indexes: {
      uq_msess_token: { columns: ['token_hash'], unique: true },
      idx_msess_person: { columns: ['person_id', 'revoked_at'] },
    },
  },

  // "Log in with Telegram": the website creates a request, the browser opens t.me/<video bot>?start=login_<token>,
  // the video bot asks "Log in?" and records the answer, and the browser that started it polls until it is approved.
  telegram_logins: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      token: 'VARCHAR(48) NOT NULL', // goes in the start link; useless without the browser cookie
      browser_hash: 'CHAR(64) NOT NULL', // sha256 of the secret in the yg_tg_login cookie of the browser that started it
      purpose: 'VARCHAR(10) NOT NULL', // login | connect | confirm
      person_id: 'BIGINT UNSIGNED NULL', // connect: the signed-in member
      next_path: 'VARCHAR(255) NULL',
      status: "VARCHAR(12) NOT NULL DEFAULT 'pending'", // pending | opened | approved | denied | done | failed
      telegram_id: 'VARCHAR(32) NULL',
      telegram_username: 'VARCHAR(64) NULL',
      telegram_first_name: 'VARCHAR(128) NULL',
      telegram_last_name: 'VARCHAR(128) NULL',
      prompt_message_id: 'BIGINT NULL', // the bot's "Log in?" message, edited when answered
      ip: 'VARCHAR(64) NULL',
      user_agent: 'VARCHAR(255) NULL',
      error: 'VARCHAR(255) NULL',
      created_at: TS,
      opened_at: 'DATETIME NULL',
      answered_at: 'DATETIME NULL',
      completed_at: 'DATETIME NULL',
      expires_at: 'DATETIME NOT NULL',
    },
    primaryKey: ['id'],
    indexes: {
      uq_tglogin_token: { columns: ['token'], unique: true },
      idx_tglogin_ip: { columns: ['ip', 'created_at'] },
    },
  },

  // One key/value store for every setting of every product. Keys are namespaced:
  //   site.*  website content    | broker.elefin.* / broker.xm.* / broker.coinswitch.*  shared broker API access
  //   telegram.*  the Telegram bot | discord.*  Discord server   | vip.*  VIP bot rules
  //   videos.*  exclusive videos  | email.*  OTP email (Resend)   | cashback.*  Elefin fee cashback
  // is_secret rows are never sent back to the browser.
  settings: {
    columns: {
      key: 'VARCHAR(120) NOT NULL',
      value: 'MEDIUMTEXT NULL',
      is_secret: 'TINYINT(1) NOT NULL DEFAULT 0',
      description: 'VARCHAR(500) NULL',
      updated_by: 'VARCHAR(64) NULL',
      updated_at: TS_UPD,
    },
    primaryKey: ['key'],
  },

  /* ------------------------------------------------------------------ people */

  // ONE row per real person across every product. Whoever reaches us first (VIP bot, the videos
  // page) creates the row; later products attach to it by Telegram ID, email or phone.
  people: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      // Telegram identity (from the bot or Telegram Login on the website)
      telegram_id: 'BIGINT NULL',
      telegram_username: 'VARCHAR(64) NULL',
      telegram_first_name: 'VARCHAR(128) NULL',
      telegram_last_name: 'VARCHAR(128) NULL',
      telegram_photo_url: 'VARCHAR(500) NULL',
      telegram_linked_at: 'DATETIME NULL',
      // What they told us (VIP bot questionnaire, website forms)
      full_name: 'VARCHAR(191) NULL',
      email: 'VARCHAR(191) NULL',
      email_verified_at: 'DATETIME NULL',
      phone: 'VARCHAR(32) NULL',
      phone_verified_at: 'DATETIME NULL',
      contact_phone: 'VARCHAR(32) NULL', // typed by the member in My account → Profile (not verified; `phone` is the verified CoinSwitch one)
      country: 'VARCHAR(100) NULL',
      // Bots this person has messaged (a bot can only message people who started it).
      video_bot_started_at: 'DATETIME NULL', // video delivery bot (telegram.bot_token)
      community_bot_started_at: 'DATETIME NULL', // 5X Traders community bot (community.bot_token)
      // Discord account linked through "Login with Discord" (5X Traders community)
      discord_user_id: 'VARCHAR(32) NULL',
      discord_username: 'VARCHAR(64) NULL',
      discord_linked_at: 'DATETIME NULL',
      // Global block: blocked people can't use any product until an admin unblocks them.
      is_blocked: 'TINYINT(1) NOT NULL DEFAULT 0',
      blocked_reason: 'VARCHAR(255) NULL',
      blocked_at: 'DATETIME NULL',
      blocked_by: 'VARCHAR(64) NULL',
      first_source: "VARCHAR(20) NOT NULL DEFAULT 'website'", // vip_bot | videos | website | spaceship
      admin_notes: 'TEXT NULL',
      last_seen_at: 'DATETIME NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      uq_people_telegram: { columns: ['telegram_id'], unique: true },
      uq_people_discord: { columns: ['discord_user_id'], unique: true },
      idx_people_email: { columns: ['email'] },
      idx_people_phone: { columns: ['phone'] },
      idx_people_created: { columns: ['created_at'] },
    },
  },

  // Broker accounts a person verified. One broker account belongs to one person only
  // (uq_broker_account), whichever product they used. Replaces tg_users.verified_email/xm_login_id
  // (VIP bot) and members.email/broker_account_id (exclusive videos).
  //   account_ref: Elefin → lower-cased email · XM → MT5 login ID · CoinSwitch → client (user) ID
  broker_accounts: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      broker: 'VARCHAR(20) NOT NULL',
      account_ref: 'VARCHAR(191) NOT NULL',
      external_client_id: 'VARCHAR(64) NULL', // Elefin client_id, CoinSwitch user_id
      email: 'VARCHAR(191) NULL',
      phone: 'VARCHAR(32) NULL',
      name: 'VARCHAR(191) NULL',
      country: 'VARCHAR(100) NULL',
      affiliated: 'TINYINT(1) NULL',
      status: 'VARCHAR(30) NULL',
      lots: 'DECIMAL(18,2) NULL',
      net_deposit: 'DECIMAL(18,2) NULL',
      balance: 'DECIMAL(18,2) NULL',
      trades: 'INT NULL',
      last_trade_at: 'DATETIME NULL',
      last_check_json: 'MEDIUMTEXT NULL', // the broker's raw answer at the last check
      last_checked_at: 'DATETIME NULL',
      verified_at: 'DATETIME NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      uq_broker_account: { columns: ['broker', 'account_ref'], unique: true },
      idx_baccounts_person: { columns: ['person_id'] },
      idx_baccounts_external: { columns: ['broker', 'external_client_id'] },
    },
  },

  // A person's access to one product. One row per (person, product).
  //   vip:    verified for the VIP bot (Discord server / Telegram channel join links)
  //   videos: eligible for exclusive videos
  // status: active | ineligible | revoked (kicked / reset; can verify again) | banned (until an admin allows)
  product_access: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      product: 'VARCHAR(20) NOT NULL',
      broker_account_id: 'BIGINT UNSIGNED NULL',
      broker: 'VARCHAR(20) NULL',
      status: "VARCHAR(20) NOT NULL DEFAULT 'active'",
      eligible: 'TINYINT(1) NOT NULL DEFAULT 0',
      verified_at: 'DATETIME NULL',
      revoked_at: 'DATETIME NULL',
      revoked_reason: 'VARCHAR(255) NULL',
      revoked_by: 'VARCHAR(64) NULL',
      // exclusive videos
      deliveries_count: 'INT NOT NULL DEFAULT 0',
      last_delivered_at: 'DATETIME NULL',
      pending_video_ids: 'TEXT NULL', // JSON array: requested while the bot couldn't message them yet
      delivery_reset_at: 'DATETIME NULL', // deliveries before this are ignored by re-delivery rules
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      uq_access_person_product: { columns: ['person_id', 'product'], unique: true },
      idx_access_product_status: { columns: ['product', 'status'] },
      idx_access_baccount: { columns: ['broker_account_id'] },
    },
  },

  // Every broker check from any product (VIP bot, videos page, admin "refresh").
  // Replaces verification_logs (VIP bot) and lookup_logs (exclusive videos).
  // result: passed | failed (requirements) | not_found (not affiliated) | taken (linked to someone else) | error
  verification_checks: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      product: 'VARCHAR(20) NOT NULL',
      source: 'VARCHAR(20) NOT NULL',
      person_id: 'BIGINT UNSIGNED NULL',
      telegram_id: 'BIGINT NULL',
      broker: 'VARCHAR(20) NOT NULL',
      account_ref: 'VARCHAR(191) NOT NULL',
      result: 'VARCHAR(20) NOT NULL',
      lots: 'DECIMAL(18,2) NULL',
      reason: 'VARCHAR(500) NULL',
      details: 'MEDIUMTEXT NULL', // JSON: requirement results and broker data at the time
      ip: 'VARCHAR(64) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: {
      idx_vchecks_person: { columns: ['person_id'] },
      idx_vchecks_tg: { columns: ['telegram_id'] },
      idx_vchecks_account: { columns: ['broker', 'account_ref'] },
      idx_vchecks_product_time: { columns: ['product', 'created_at'] },
      idx_vchecks_ip_time: { columns: ['ip', 'created_at'] },
    },
  },

  // Join requirements per product and broker. value is a number or '0'/'1'.
  //   VIP · elefin: min_deposit, min_balance, min_lots, min_trades, last_trade_within_days
  //   VIP · xm / videos · xm: min_lots, lots_window_days, reject_archived, require_balance
  //   videos · elefin: min_lots, require_affiliated, require_active, min_net_deposit
  //   videos · coinswitch: require_kyc
  eligibility_rules: {
    columns: {
      id: 'INT UNSIGNED NOT NULL AUTO_INCREMENT',
      product: 'VARCHAR(20) NOT NULL',
      broker: 'VARCHAR(20) NOT NULL',
      rule_key: 'VARCHAR(50) NOT NULL',
      label: 'VARCHAR(191) NOT NULL',
      value: "VARCHAR(64) NOT NULL DEFAULT '0'",
      is_active: 'TINYINT(1) NOT NULL DEFAULT 0',
      sort_order: 'INT NOT NULL DEFAULT 0',
      updated_by: 'VARCHAR(64) NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: { uq_rule: { columns: ['product', 'broker', 'rule_key'], unique: true } },
  },

  /* ------------------------------------------------------------------ VIP bot */

  // The VIP bot's conversation state per Telegram user (not who they are: that's `people`).
  vip_bot_sessions: {
    columns: {
      telegram_id: 'BIGINT NOT NULL',
      person_id: 'BIGINT UNSIGNED NULL',
      state: 'VARCHAR(30) NULL',
      selected_broker: 'VARCHAR(20) NULL',
      last_checked_account: 'VARCHAR(191) NULL',
      pending_phone: 'VARCHAR(32) NULL',
      phone_request_id: 'VARCHAR(64) NULL',
      phone_code_sent_at: 'DATETIME NULL',
      channel_invite_link: 'VARCHAR(255) NULL',
      channel_invite_expires_at: 'DATETIME NULL',
      last_message_at: 'DATETIME NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['telegram_id'],
    indexes: { idx_vbs_person: { columns: ['person_id'] } },
  },

  // One-time "Login with Discord" links.
  discord_oauth_states: {
    columns: {
      state: 'VARCHAR(64) NOT NULL',
      person_id: 'BIGINT UNSIGNED NULL',
      telegram_id: 'BIGINT NULL', // set when started from the community bot
      source: "VARCHAR(20) NOT NULL DEFAULT 'bot'", // website | bot
      return_to: 'VARCHAR(255) NULL', // website path to come back to after Discord
      expires_at: 'DATETIME NOT NULL',
      used_at: 'DATETIME NULL',
      discord_user_id: 'VARCHAR(32) NULL',
      created_at: TS,
    },
    primaryKey: ['state'],
    indexes: { idx_oauth_tg: { columns: ['telegram_id'] } },
  },

  // Everyone in the Discord server (joined through the bot or not).
  discord_members: {
    columns: {
      discord_user_id: 'VARCHAR(32) NOT NULL',
      person_id: 'BIGINT UNSIGNED NULL',
      telegram_id: 'BIGINT NULL',
      broker_account_id: 'BIGINT UNSIGNED NULL',
      username: 'VARCHAR(64) NULL',
      display_name: 'VARCHAR(128) NULL',
      status: "VARCHAR(20) NOT NULL DEFAULT 'member'", // member | left | kicked | banned
      joined_at: 'DATETIME NULL',
      left_at: 'DATETIME NULL',
      action_reason: 'VARCHAR(255) NULL',
      action_by: 'VARCHAR(64) NULL',
      action_at: 'DATETIME NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['discord_user_id'],
    indexes: {
      idx_dm_person: { columns: ['person_id'] },
      idx_dm_tg: { columns: ['telegram_id'] },
      idx_dm_status: { columns: ['status'] },
      idx_dm_baccount: { columns: ['broker_account_id'] },
    },
  },

  // Everyone in the private Telegram channel.
  channel_members: {
    columns: {
      telegram_id: 'BIGINT NOT NULL',
      channel_id: 'VARCHAR(32) NOT NULL',
      person_id: 'BIGINT UNSIGNED NULL',
      broker_account_id: 'BIGINT UNSIGNED NULL',
      status: "VARCHAR(20) NOT NULL DEFAULT 'member'", // member | left | kicked | banned
      joined_at: 'DATETIME NULL',
      left_at: 'DATETIME NULL',
      action_reason: 'VARCHAR(255) NULL',
      action_by: 'VARCHAR(64) NULL',
      action_at: 'DATETIME NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['telegram_id', 'channel_id'],
    indexes: {
      idx_cm_person: { columns: ['person_id'] },
      idx_cm_status: { columns: ['status'] },
      idx_cm_baccount: { columns: ['broker_account_id'] },
    },
  },

  // Chats the Telegram bot was added to (so admins can pick the channel instead of typing an ID).
  bot_chats: {
    columns: {
      chat_id: 'VARCHAR(32) NOT NULL',
      title: 'VARCHAR(255) NULL',
      type: 'VARCHAR(20) NULL',
      username: 'VARCHAR(64) NULL',
      bot_status: 'VARCHAR(20) NULL',
      updated_at: TS_UPD,
    },
    primaryKey: ['chat_id'],
  },

  /* ------------------------------------------------------------------ broker caches */

  // Local copy of the Elefin partner client list (inactivity cleanup, bulk block).
  elefin_clients: {
    columns: {
      client_id: 'BIGINT NOT NULL',
      email: 'VARCHAR(191) NULL',
      name: 'VARCHAR(191) NULL',
      country: 'VARCHAR(100) NULL',
      status: 'VARCHAR(20) NULL',
      registered_at: 'DATETIME NULL',
      deposits: 'DECIMAL(18,2) NULL',
      net_deposit: 'DECIMAL(18,2) NULL',
      balance: 'DECIMAL(18,2) NULL',
      equity: 'DECIMAL(18,2) NULL',
      lots: 'DECIMAL(18,2) NULL',
      trades: 'INT NULL',
      last_trade_at: 'DATETIME NULL',
      last_deposit_at: 'DATETIME NULL',
      is_funded: 'TINYINT(1) NULL',
      data: 'MEDIUMTEXT NULL',
      synced_at: 'DATETIME NOT NULL',
    },
    primaryKey: ['client_id'],
    indexes: {
      idx_ec_email: { columns: ['email'] },
      idx_ec_synced: { columns: ['synced_at'] },
    },
  },

  // Server-side copy of the CoinSwitch affiliate lead list.
  cs_leads: {
    columns: {
      client_id: 'BIGINT NOT NULL',
      phone_last4: 'VARCHAR(8) NULL',
      user_name: 'VARCHAR(255) NULL',
      signup_date: 'DATETIME NULL',
      last_activity_date: 'DATETIME NULL',
      user_stage: 'VARCHAR(64) NULL',
      kyc_status: 'VARCHAR(64) NULL',
      bank_status: 'VARCHAR(64) NULL',
      deposit_status: 'VARCHAR(64) NULL',
      trade_status: 'VARCHAR(64) NULL',
      lead_source: 'VARCHAR(255) NULL',
      synced_at: TS_UPD,
    },
    primaryKey: ['client_id'],
    indexes: { idx_cs_activity: { columns: ['last_activity_date'] } },
  },

  // Broker sync runs (Elefin client list, CoinSwitch leads, XM activity) with their outcome.
  sync_runs: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      kind: 'VARCHAR(40) NOT NULL', // elefin_clients | cs_leads | xm_activity
      source: 'VARCHAR(20) NOT NULL',
      status: "VARCHAR(20) NOT NULL DEFAULT 'running'", // running | ok | failed
      items: 'INT NULL',
      error: 'VARCHAR(1000) NULL',
      started_by: 'VARCHAR(64) NULL',
      started_at: TS,
      finished_at: 'DATETIME NULL',
    },
    primaryKey: ['id'],
    indexes: { idx_sync_kind: { columns: ['kind', 'started_at'] } },
  },

  /* ------------------------------------------------------------------ exclusive videos */

  videos: {
    columns: {
      id: 'INT UNSIGNED NOT NULL AUTO_INCREMENT',
      title: 'VARCHAR(255) NOT NULL',
      description: 'VARCHAR(1000) NULL', // shown on the website list
      link: 'VARCHAR(500) NOT NULL', // https://t.me/c/<chat>/<message>
      from_chat_id: 'VARCHAR(100) NOT NULL',
      message_id: 'BIGINT NOT NULL',
      chat_title: 'VARCHAR(255) NULL',
      caption: 'TEXT NULL',
      sort_order: 'INT NOT NULL DEFAULT 0',
      is_active: 'TINYINT(1) NOT NULL DEFAULT 1',
      verify_status: "VARCHAR(20) NOT NULL DEFAULT 'unverified'", // unverified | ok | error
      verify_message: 'VARCHAR(1000) NULL',
      verified_at: 'DATETIME NULL',
      created_by: 'VARCHAR(64) NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: { idx_videos_order: { columns: ['is_active', 'sort_order'] } },
  },

  // One row per video message sent to someone.
  video_deliveries: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      video_id: 'INT UNSIGNED NULL', // NULL for the intro / outro message
      telegram_id: 'BIGINT NOT NULL',
      channel: "VARCHAR(20) NOT NULL DEFAULT 'website'", // website | bot | broadcast | admin
      broadcast_id: 'BIGINT UNSIGNED NULL',
      status: 'VARCHAR(10) NOT NULL', // sent | failed
      telegram_message_id: 'BIGINT NULL',
      error: 'VARCHAR(1000) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: {
      idx_vd_person_video: { columns: ['person_id', 'video_id', 'status', 'created_at'] },
      idx_vd_created: { columns: ['created_at'] },
      idx_vd_broadcast: { columns: ['broadcast_id'] },
    },
  },

  // Bulk "send videos to everyone" runs.
  broadcasts: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      kind: "VARCHAR(20) NOT NULL DEFAULT 'videos'",
      mode: 'VARCHAR(20) NULL', // new_only | all
      started_by: 'VARCHAR(64) NULL',
      status: "VARCHAR(20) NOT NULL DEFAULT 'running'", // running | done | stopped | failed
      recipients: 'INT NOT NULL DEFAULT 0',
      sent: 'INT NOT NULL DEFAULT 0',
      failed: 'INT NOT NULL DEFAULT 0',
      not_started: 'INT NOT NULL DEFAULT 0',
      skipped: 'INT NOT NULL DEFAULT 0',
      started_at: TS,
      finished_at: 'DATETIME NULL',
    },
    primaryKey: ['id'],
  },

  /* ------------------------------------------------------------------ verification codes */

  // One-time codes: email OTP on the website. Codes are stored hashed.
  otp_codes: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      purpose: "VARCHAR(30) NOT NULL DEFAULT 'videos_email'",
      target: 'VARCHAR(191) NOT NULL', // email address or phone
      code_hash: 'VARCHAR(255) NOT NULL',
      attempts: 'INT NOT NULL DEFAULT 0',
      expires_at: 'DATETIME NOT NULL',
      consumed_at: 'DATETIME NULL',
      ip: 'VARCHAR(64) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: { idx_otp_target: { columns: ['purpose', 'target', 'created_at'] } },
  },

  // Every email the system sent (OTP codes, tests), with the provider's answer.
  email_log: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      purpose: 'VARCHAR(30) NOT NULL',
      to_email: 'VARCHAR(191) NOT NULL',
      subject: 'VARCHAR(255) NULL',
      status: 'VARCHAR(10) NOT NULL', // sent | failed
      provider_id: 'VARCHAR(100) NULL',
      error: 'VARCHAR(1000) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: { idx_email_time: { columns: ['created_at'] } },
  },

  /* ------------------------------------------------------------------ incidents + activity */

  // Problems any part of the system ran into, as a to-do list for admins.
  // An identical open incident (same source, type, reason and person) is counted, not duplicated.
  incidents: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      source: "VARCHAR(20) NOT NULL DEFAULT 'system'", // vip_bot | videos | website | spaceship | system
      type: 'VARCHAR(50) NOT NULL',
      severity: "VARCHAR(10) NOT NULL DEFAULT 'warning'", // info | warning | error
      person_id: 'BIGINT UNSIGNED NULL',
      telegram_id: 'BIGINT NULL',
      reason: 'VARCHAR(255) NULL',
      details: 'MEDIUMTEXT NULL',
      occurrences: 'INT UNSIGNED NOT NULL DEFAULT 1',
      last_seen_at: 'DATETIME NULL',
      status: "VARCHAR(10) NOT NULL DEFAULT 'open'", // open | resolved | ignored
      resolved_by: 'VARCHAR(64) NULL',
      resolution_note: 'VARCHAR(2000) NULL',
      resolved_at: 'DATETIME NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: {
      idx_inc_status: { columns: ['status', 'last_seen_at'] },
      idx_inc_source_type: { columns: ['source', 'type'] },
      idx_inc_person: { columns: ['person_id'] },
      idx_inc_tg: { columns: ['telegram_id'] },
    },
  },

  // Everything that happened, by anyone: user actions (verified, joined, got videos), system events
  // (left the server), and every admin change in /spaceship (kick, ban, settings saved, video added...).
  activity_log: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      source: 'VARCHAR(20) NOT NULL', // vip_bot | videos | website | spaceship | system
      action: 'VARCHAR(60) NOT NULL', // e.g. vip.verified, vip.discord_joined, videos.delivered, admin.member_kicked
      actor_type: "VARCHAR(10) NOT NULL DEFAULT 'system'", // user | admin | system
      actor_id: 'VARCHAR(64) NULL', // admin username, or telegram id for users
      person_id: 'BIGINT UNSIGNED NULL',
      telegram_id: 'BIGINT NULL',
      target: 'VARCHAR(191) NULL', // what was acted on, e.g. 'video:12', 'setting:videos.min_lots'
      summary: 'VARCHAR(500) NULL',
      details: 'MEDIUMTEXT NULL',
      ip: 'VARCHAR(64) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: {
      idx_act_time: { columns: ['created_at'] },
      idx_act_person: { columns: ['person_id', 'created_at'] },
      idx_act_source_action: { columns: ['source', 'action'] },
      idx_act_actor: { columns: ['actor_type', 'actor_id'] },
    },
  },

  /* ------------------------------------------------------------------ website content */

  partners: {
    columns: {
      id: 'INT UNSIGNED NOT NULL AUTO_INCREMENT',
      kind: "VARCHAR(10) NOT NULL DEFAULT 'broker'", // broker | prop
      name: 'VARCHAR(120) NOT NULL',
      code: 'VARCHAR(60) NULL',
      url: 'VARCHAR(500) NOT NULL',
      logo_url: 'VARCHAR(500) NULL',
      description: 'VARCHAR(500) NULL',
      sort_order: 'INT NOT NULL DEFAULT 0',
      is_active: 'TINYINT(1) NOT NULL DEFAULT 1',
      clicks: 'INT UNSIGNED NOT NULL DEFAULT 0',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
  },

  // Clicks on outbound partner links (counted through /go/<id>).
  partner_clicks: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      partner_id: 'INT UNSIGNED NOT NULL',
      referrer: 'VARCHAR(255) NULL',
      ip_hash: 'VARCHAR(64) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: { idx_pc_partner_time: { columns: ['partner_id', 'created_at'] } },
  },

  /* ------------------------------------------------------------------ cashback (Elefin fee cashback) */

  // One row per Elefin client account that joined cashback. A person can have several (one per Elefin email).
  // The worker (scripts/cashback-worker.mjs) adds up the commission of the account's MT5 trades since the last
  // check and credits commission × rate to the person's wallet. Rate: rate_override (admin, per account) →
  // the highest cashback_rules tier the person's lifetime cashback has reached → cashback.default_rate.
  cashback_participants: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      broker_account_id: 'BIGINT UNSIGNED NULL',
      email: 'VARCHAR(191) NOT NULL', // lower-cased Elefin email (the lookup key)
      client_id: 'BIGINT NULL', // Elefin client_id
      name: 'VARCHAR(191) NULL',
      country: 'VARCHAR(100) NULL',
      referral_code: 'VARCHAR(64) NULL',
      registered_at: 'DATETIME NULL', // Elefin registration; trades before it (and before joining) never count
      status: "VARCHAR(12) NOT NULL DEFAULT 'active'", // active | paused (admin; worker skips) | left
      logins: 'TEXT NULL', // JSON array of MT5 logins at the last check
      eligible_lots: 'DECIMAL(18,2) NOT NULL DEFAULT 0', // lots counted for cashback since joining
      commission_total: 'DECIMAL(18,4) NOT NULL DEFAULT 0', // Elefin commission counted since joining
      cashback_total: 'DECIMAL(18,4) NOT NULL DEFAULT 0', // cashback credited from this account
      applied_rate: 'DECIMAL(5,2) NULL', // rate used at the last credit
      rate_override: 'DECIMAL(5,2) NULL', // custom rate for this account (wins over the rules)
      // Snapshot from the Elefin lookup at the last check
      lots: 'DECIMAL(18,2) NULL',
      deposits: 'DECIMAL(18,2) NULL',
      withdrawals: 'DECIMAL(18,2) NULL',
      net_deposit: 'DECIMAL(18,2) NULL',
      net_profit: 'DECIMAL(18,2) NULL',
      consent_at: 'DATETIME NULL', // accepted the cashback terms
      last_trade_check_at: 'DATETIME NULL', // end of the last credited window (UTC)
      next_check_at: 'DATETIME NULL', // after a failure: don't retry before this
      force_check: 'TINYINT(1) NOT NULL DEFAULT 0', // Spaceship "Sync now": check on the next worker cycle
      last_error: 'VARCHAR(500) NULL',
      last_error_at: 'DATETIME NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      uq_cbp_email: { columns: ['email'], unique: true },
      idx_cbp_person: { columns: ['person_id'] },
      idx_cbp_client: { columns: ['client_id'] },
      idx_cbp_status: { columns: ['status', 'last_trade_check_at'] },
    },
  },

  // A person's cashback wallet (one per person, across all their accounts). balance = SUM(cashback_transactions.amount).
  cashback_wallets: {
    columns: {
      person_id: 'BIGINT UNSIGNED NOT NULL',
      balance: 'DECIMAL(18,4) NOT NULL DEFAULT 0', // available to withdraw
      earned_total: 'DECIMAL(18,4) NOT NULL DEFAULT 0', // add + refer + audit
      withdrawn_total: 'DECIMAL(18,4) NOT NULL DEFAULT 0', // paid out (successful payouts)
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['person_id'],
  },

  // The cashback ledger. Every change to a wallet is one row, signed.
  //   add      +  trading cashback credited by the worker (commission × rate for one account and window)
  //   refer    +  referral bonus (reserved)
  //   audit    ±  manual correction by an admin (note says why)
  //   withdraw −  payout requested (amount locked)
  //   refund   +  payout rejected or cancelled, amount returned
  cashback_transactions: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      participant_id: 'BIGINT UNSIGNED NULL',
      type: 'VARCHAR(12) NOT NULL',
      amount: 'DECIMAL(18,4) NOT NULL',
      commission: 'DECIMAL(18,4) NULL', // add: Elefin commission in the window
      lots: 'DECIMAL(18,2) NULL', // add: lots in the window
      rate: 'DECIMAL(5,2) NULL', // add: % applied
      window_from: 'DATETIME NULL',
      window_to: 'DATETIME NULL',
      withdrawal_id: 'BIGINT UNSIGNED NULL',
      note: 'VARCHAR(255) NULL',
      created_by: 'VARCHAR(64) NULL', // 'worker', 'member' or an admin username
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: {
      idx_cbt_person: { columns: ['person_id', 'created_at'] },
      idx_cbt_type_time: { columns: ['type', 'created_at'] },
      idx_cbt_participant: { columns: ['participant_id'] },
    },
  },

  // Payout requests. status: pending → success (paid) | reject (refund_status 1 = amount returned) | cancelled (by the member).
  cashback_withdrawals: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      amount: 'DECIMAL(18,2) NOT NULL', // USD
      inr_amount: 'DECIMAL(18,2) NULL', // at the rate below, for reference
      fx_rate: 'DECIMAL(10,4) NULL',
      method: 'VARCHAR(20) NOT NULL', // usdt_trc20 | usdt_bep20
      address: 'VARCHAR(191) NOT NULL',
      phone: 'VARCHAR(32) NULL',
      status: "VARCHAR(12) NOT NULL DEFAULT 'pending'",
      reject_message: 'VARCHAR(500) NULL',
      refund_status: 'TINYINT(1) NOT NULL DEFAULT 0',
      tx_ref: 'VARCHAR(191) NULL', // transaction hash / reference entered when paid
      processed_by: 'VARCHAR(64) NULL',
      processed_at: 'DATETIME NULL',
      ip: 'VARCHAR(64) NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      idx_cbw_person: { columns: ['person_id', 'created_at'] },
      idx_cbw_status: { columns: ['status', 'created_at'] },
    },
  },

  // Commission rules (rate ladder): once a person's lifetime cashback (add + audit) reaches `threshold` USD,
  // their accounts earn `percentage` % of commission. Below the first rule, cashback.default_rate applies.
  cashback_rules: {
    columns: {
      id: 'INT UNSIGNED NOT NULL AUTO_INCREMENT',
      threshold: 'DECIMAL(18,2) NOT NULL',
      percentage: 'DECIMAL(5,2) NOT NULL',
      created_by: 'VARCHAR(64) NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: { uq_cbr_threshold: { columns: ['threshold'], unique: true } },
  },

  // MTF indicators: TradingView access requests, one row per person (a new request reopens it).
  // Eligibility follows the 5X Traders community ('vip' in product_access); access is given by hand on TradingView.
  //   status: pending → granted | rejected;  granted → removed (by an admin, e.g. after 5X Traders access was revoked)
  indicator_requests: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      tradingview_username: 'VARCHAR(64) NOT NULL',
      status: "VARCHAR(12) NOT NULL DEFAULT 'pending'",
      name: 'VARCHAR(191) NULL', // contact details as they were when the request was made
      phone: 'VARCHAR(32) NULL',
      email: 'VARCHAR(191) NULL',
      requested_at: 'DATETIME NULL',
      decided_at: 'DATETIME NULL', // granted or rejected
      decided_by: 'VARCHAR(64) NULL',
      reject_reason: 'VARCHAR(255) NULL',
      removed_at: 'DATETIME NULL',
      removed_by: 'VARCHAR(64) NULL',
      removed_reason: 'VARCHAR(255) NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      uq_ind_person: { columns: ['person_id'], unique: true },
      idx_ind_status: { columns: ['status', 'requested_at'] },
    },
  },

  /* ------------------------------------------------------------------ support (widget tickets) */

  // One support request from a signed-in member. Shown as a chat in the website's support widget.
  // status: open (waiting for the team) | answered (last reply from the team or the AI) | closed
  // ai_paused: the AI no longer replies (a person asked for a human, the AI handed over, or an admin took over).
  support_tickets: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      subject: 'VARCHAR(191) NOT NULL',
      category: 'VARCHAR(64) NULL',
      status: "VARCHAR(12) NOT NULL DEFAULT 'open'",
      needs_human: 'TINYINT(1) NOT NULL DEFAULT 0',
      ai_paused: 'TINYINT(1) NOT NULL DEFAULT 0',
      ai_pending: 'TINYINT(1) NOT NULL DEFAULT 0', // an AI reply is being written right now
      message_count: 'INT UNSIGNED NOT NULL DEFAULT 0',
      last_message_at: 'DATETIME NULL',
      last_message_by: 'VARCHAR(8) NULL', // user | admin | ai | system
      member_seen_at: 'DATETIME NULL',
      admin_seen_at: 'DATETIME NULL',
      closed_at: 'DATETIME NULL',
      closed_by: 'VARCHAR(64) NULL',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      idx_support_person: { columns: ['person_id', 'last_message_at'] },
      idx_support_status: { columns: ['status', 'needs_human', 'last_message_at'] },
    },
  },

  // Messages in a ticket. author_type: user | admin | ai | system. AI replies keep the model and token use.
  support_messages: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      ticket_id: 'BIGINT UNSIGNED NOT NULL',
      author_type: 'VARCHAR(8) NOT NULL',
      author_name: 'VARCHAR(128) NULL',
      body: 'TEXT NOT NULL',
      ai_model: 'VARCHAR(96) NULL',
      ai_tokens: 'INT UNSIGNED NULL',
      created_at: 'DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)',
    },
    primaryKey: ['id'],
    indexes: { idx_support_msg_ticket: { columns: ['ticket_id', 'id'] } },
  },

  // Images attached to messages. Files live on the server's disk (SUPPORT_STORAGE_DIR, default ./storage/support),
  // never in /public; they are served only to the ticket's owner and to admins.
  support_attachments: {
    columns: {
      id: 'CHAR(32) NOT NULL',
      person_id: 'BIGINT UNSIGNED NULL', // uploader when a member uploaded it
      admin_username: 'VARCHAR(64) NULL', // uploader when an admin uploaded it
      ticket_id: 'BIGINT UNSIGNED NULL',
      message_id: 'BIGINT UNSIGNED NULL', // NULL until the message is sent
      ai_message_id: 'BIGINT UNSIGNED NULL', // set instead when the image was sent in an Ask AI chat
      filename: 'VARCHAR(191) NOT NULL',
      mime_type: 'VARCHAR(64) NOT NULL',
      size: 'INT UNSIGNED NOT NULL',
      storage_path: 'VARCHAR(255) NOT NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: { idx_support_att_msg: { columns: ['message_id'] }, idx_support_att_ticket: { columns: ['ticket_id'] } },
  },

  // Ask AI: a member's conversation with the AI assistant (separate from tickets, which are answered by people).
  support_ai_chats: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      person_id: 'BIGINT UNSIGNED NOT NULL',
      title: 'VARCHAR(191) NULL', // the first question, shortened
      message_count: 'INT UNSIGNED NOT NULL DEFAULT 0',
      handoff: 'TINYINT(1) NOT NULL DEFAULT 0', // the AI suggested raising a ticket
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: { idx_aichat_person: { columns: ['person_id', 'updated_at'] } },
  },

  // Messages in an Ask AI chat. role: user | assistant. Assistant replies keep the model and token use.
  support_ai_messages: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      chat_id: 'BIGINT UNSIGNED NOT NULL',
      role: 'VARCHAR(10) NOT NULL',
      body: 'TEXT NOT NULL',
      handoff: 'TINYINT(1) NOT NULL DEFAULT 0',
      ai_model: 'VARCHAR(96) NULL',
      ai_tokens: 'INT UNSIGNED NULL',
      created_at: 'DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)',
    },
    primaryKey: ['id'],
    indexes: { idx_aimsg_chat: { columns: ['chat_id', 'id'] } },
  },

  // Questions and answers shown in the widget (Home and Help) and given to the AI as knowledge.
  support_faqs: {
    columns: {
      id: 'INT UNSIGNED NOT NULL AUTO_INCREMENT',
      category: 'VARCHAR(64) NULL',
      question: 'VARCHAR(255) NOT NULL',
      answer: 'TEXT NOT NULL',
      sort_order: 'INT NOT NULL DEFAULT 0',
      is_published: 'TINYINT(1) NOT NULL DEFAULT 1',
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: { idx_support_faq: { columns: ['is_published', 'sort_order'] } },
  },

  /* ------------------------------------------------------------------ newsletter (scripts/newsletter-worker.mjs) */

  // One row per scheduled send of a newsletter. (kind, scheduled_for) is the schedule slot, so a slot is built
  // and sent once; send_at is when it actually goes out (Spaceship's Send dialog moves it). html/text_body still hold the
  // %%UNSUBSCRIBE_URL%% and %%REF%% placeholders, filled per recipient.
  newsletter_editions: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      kind: 'VARCHAR(10) NOT NULL', // trades | week
      scheduled_for: 'DATETIME NOT NULL', // UTC
      send_at: 'DATETIME NOT NULL', // UTC
      status: "VARCHAR(12) NOT NULL DEFAULT 'building'", // building | scheduled | sending | sent | cancelled | skipped | failed | rebuild
      period_start: 'DATE NULL',
      period_end: 'DATE NULL',
      subject: 'VARCHAR(255) NULL',
      preheader: 'VARCHAR(255) NULL',
      html: 'MEDIUMTEXT NULL',
      text_body: 'MEDIUMTEXT NULL',
      data: 'MEDIUMTEXT NULL', // the facts it was built from (JSON), for checking later
      notes: 'VARCHAR(2000) NULL', // warnings from the build (AI fallback, feeds skipped, stale data)
      error: 'VARCHAR(1000) NULL',
      build_attempts: 'INT UNSIGNED NOT NULL DEFAULT 0',
      next_build_at: 'DATETIME NULL',
      built_at: 'DATETIME NULL',
      preview_sent_at: 'DATETIME NULL',
      recipients: 'INT UNSIGNED NOT NULL DEFAULT 0',
      sent_count: 'INT UNSIGNED NOT NULL DEFAULT 0',
      failed_count: 'INT UNSIGNED NOT NULL DEFAULT 0',
      started_at: 'DATETIME NULL',
      finished_at: 'DATETIME NULL',
      changed_by: 'VARCHAR(64) NULL', // admin who cancelled / sent now / rebuilt
      force_send: 'TINYINT(1) NOT NULL DEFAULT 0', // set in Spaceship's Send dialog, sends even if this newsletter is switched off: 1 = now, 2 = at send_at
      created_at: TS,
      updated_at: TS_UPD,
    },
    primaryKey: ['id'],
    indexes: {
      uq_nl_slot: { columns: ['kind', 'scheduled_for'], unique: true },
      idx_nl_status: { columns: ['status', 'send_at'] },
    },
  },

  // Who an edition goes to: snapshotted when sending starts, one row per address, so a restart never emails
  // anyone twice and the daily limit can spread a send over several days.
  newsletter_deliveries: {
    columns: {
      id: 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
      edition_id: 'BIGINT UNSIGNED NOT NULL',
      person_id: 'BIGINT UNSIGNED NULL',
      email: 'VARCHAR(191) NOT NULL',
      status: "VARCHAR(10) NOT NULL DEFAULT 'queued'", // queued | sent | failed | skipped (unsubscribed meanwhile)
      attempts: 'TINYINT UNSIGNED NOT NULL DEFAULT 0',
      error: 'VARCHAR(500) NULL',
      message_id: 'VARCHAR(191) NULL',
      sent_at: 'DATETIME NULL',
      created_at: TS,
    },
    primaryKey: ['id'],
    indexes: {
      uq_nld_edition_email: { columns: ['edition_id', 'email'], unique: true },
      idx_nld_edition_status: { columns: ['edition_id', 'status'] },
      idx_nld_sent: { columns: ['sent_at'] },
    },
  },

  // Addresses that unsubscribed (lower-cased). Checked again right before each email goes out.
  newsletter_unsubscribes: {
    columns: {
      email: 'VARCHAR(191) NOT NULL',
      source: "VARCHAR(12) NOT NULL DEFAULT 'link'", // link | one_click | admin
      created_at: TS,
    },
    primaryKey: ['email'],
  },
};

/* ------------------------------------------------------------------ seed data (inserted only if missing) */

// [key, default value, is_secret, description]
export const defaultSettings = [
  // Website
  ['site.name', 'The Trader Circle', 0, 'Brand name used in emails, bot messages and the cashback certificate'],
  ['site.tagline', 'Welcome to The Trader Circle', 0, 'Homepage headline (the words “The Trader Circle” are highlighted)'],
  ['site.hero_text', 'I have traded Crypto and Gold for 12+ years with my own multi-timeframe system, and I teach it exactly the way I use it: trade mathematics, risk management and repeatable execution.', 0, 'Text under the homepage headline'],
  ['site.telegram_url', 'https://t.me/YashGuptaTrader', 0, 'Public Telegram'],
  ['site.instagram_url', 'https://www.instagram.com/iiamyashgupta', 0, 'Instagram'],
  ['site.youtube_url', 'https://www.youtube.com/@iamyashgupta', 0, 'YouTube'],
  ['site.whatsapp_url', 'https://wa.me/919516814034', 0, 'WhatsApp for contact buttons'],
  ['site.contact_email', '', 0, 'Public contact email (optional)'],
  ['site.vip_bot_username', '', 0, 'Telegram username of the VIP bot (without @), for the "Join the VIP community" button'],
  ['site.announcement', '', 0, 'Optional one-line banner at the top of the website (empty = hidden)'],

  // Shared broker API access (used by the VIP bot AND exclusive videos)
  ['broker.elefin.enabled', '1', 0, 'Elefin clients can verify (email)'],
  ['broker.elefin.api_base', '', 0, 'Elefin partner API base URL, no trailing slash (ends in /api/v1)'],
  ['broker.elefin.api_token', '', 1, 'Elefin partner API token (Bearer)'],
  ['broker.elefin.signup_url', 'https://partners.elefin.com/go/YASH', 0, 'Elefin sign-up / referral link shown to people who are not under your link'],
  ['broker.xm.enabled', '0', 0, 'XM clients can verify (MT5 account ID)'],
  ['broker.xm.api_base', 'https://mypartners.xm.com/api', 0, 'XM partners API base URL'],
  ['broker.xm.api_token', '', 1, 'XM partners API token (Bearer)'],
  ['broker.xm.signup_url', 'https://clicks.pipaffiliates.com/c?c=1154541&l=en&p=1', 0, 'XM sign-up link'],
  ['broker.coinswitch.enabled', '0', 0, 'CoinSwitch clients can verify on the exclusive videos page'],
  ['broker.coinswitch.ref_code', '', 0, 'Your CoinSwitch referral code(s), comma separated, case-sensitive'],
  ['broker.coinswitch.signup_url', 'https://coinswitch.co/pro/signup?code=qXSfkqh', 0, 'CoinSwitch sign-up link'],
  ['broker.coinswitch.partner_phone', '', 0, 'Partner login phone (for lead sync)'],
  ['broker.coinswitch.refresh_token', '', 1, 'Partner login refresh token (managed automatically)'],
  ['broker.coinswitch.access_token', '', 1, 'Partner login access token (managed automatically)'],
  ['broker.coinswitch.token_expires_at', '', 0, 'Partner login token expiry (managed automatically)'],
  ['broker.coinswitch.last_sync_at', '', 0, 'Last CoinSwitch lead sync (managed automatically)'],

  // Website
  ['site.public_url', '', 0, 'Public address of the website (https://…, no trailing slash). Bots use it to build links'],

  // Video delivery bot (the exclusive videos bot). Its updates come to the website webhook /api/bot/webhook.
  ['telegram.bot_token', '', 1, 'Video delivery bot token from @BotFather'],
  ['telegram.bot_username', '', 0, 'Filled in automatically from the token'],
  ['telegram.webhook_secret', '', 1, 'Secret Telegram sends with every webhook update (managed automatically)'],
  ['telegram.gateway_token', '', 1, 'Telegram Gateway API token, used to send phone verification codes'],
  ['telegram.test_chat_id', '', 0, 'Your own Telegram ID, for test messages'],
  ['telegram.channel_enabled', '0', 0, 'Members of the 5X Traders community can join the private Telegram group/channel'],
  ['telegram.channel_id', '', 0, 'The private Telegram group/channel of the 5X Traders community (the community bot must be an admin)'],

  // 5X Traders community bot (grammY, long polling, its own process: 5x-traders-community-bot/)
  ['community.bot_token', '', 1, '5X Traders community bot token from @BotFather'],
  ['community.bot_username', '', 0, 'Filled in automatically from the token'],

  // Discord
  ['discord.enabled', '1', 0, 'Send verified VIP users a Discord server join button'],
  ['discord.bot_token', '', 1, 'Discord bot token'],
  ['discord.guild_id', '', 0, 'Discord server ID'],
  ['discord.client_id', '', 0, 'Discord application ID (detected from the bot token)'],
  ['discord.client_secret', '', 1, 'Discord OAuth2 client secret'],
  ['discord.member_role_id', '', 0, 'Optional role given to members added by the bot'],
  ['discord.public_url', '', 0, 'Public HTTPS address of the bot server; Discord redirects to <public URL>/discord/callback'],

  // VIP bot rules
  ['vip.questionnaire_enabled', '1', 0, 'Ask for name and a Telegram-verified phone number first'],
  ['vip.join_link_ttl_minutes', '60', 0, 'How long Discord / channel join links stay valid'],
  ['vip.max_checks_per_hour', '10', 0, 'Account checks per Telegram user per hour'],
  ['vip.bot_heartbeat', '', 0, 'Written every minute by the bot process: {"at", "bot": {state, username, error}, "gateway": {state, error}} (managed automatically)'],
  ['vip.gateway_restart_requested_at', '', 0, 'Set by Spaceship to ask the bot process to reconnect the Discord gateway (managed automatically)'],

  // Exclusive videos
  ['videos.enabled', '1', 0, 'Show the exclusive videos page on the website'],
  ['videos.title', 'Exclusive mentorship videos', 0, 'Heading of the exclusive videos page'],
  ['videos.subtitle', 'Verify the trading account you opened under Yash Gupta and get the full mentorship series privately on Telegram.', 0, 'Text under the heading'],
  ['videos.allow_redelivery', '1', 0, 'People can request the same video again'],
  ['videos.redelivery_cooldown_minutes', '60', 0, 'Wait before the same video can be requested again (0 = no wait)'],
  ['videos.intro_message', '🎓 Welcome to Yash Gupta’s exclusive mentorship. Your videos are below.', 0, 'Telegram message before the videos (HTML allowed)'],
  ['videos.outro_message', '', 0, 'Telegram message after the videos (HTML allowed)'],
  ['videos.protect_content', '1', 0, 'Delivered videos cannot be forwarded or saved'],
  ['videos.page_url', '', 0, 'Public address of the exclusive videos page (https://…/exclusive); the bot links to it'],
  ['videos.support_url', '', 0, 'Where people can get help with the videos (Telegram or website link)'],

  // Email OTP
  ['email.otp_enabled', '0', 0, 'Elefin users confirm their email with a one-time code on the videos page'],
  ['email.resend_api_key', '', 1, 'Resend API key'],
  ['email.from_email', '', 0, 'From address (domain verified in Resend)'],
  ['email.from_name', 'Yash Gupta', 0, 'From name'],
  ['email.otp_expiry_minutes', '10', 0, 'How long a code stays valid'],
  ['email.header', '', 0, 'Text in the banner at the top of the code email (empty = the site name)'],
  ['email.dev_mode', '0', 0, 'Dev email mode: every email (sign-in codes included) goes to the dev email instead of the real recipient, in production too'],
  ['email.dev_email', '', 0, 'Receives every email while dev email mode is on'],

  // Support widget (Spaceship → Support → Settings)
  ['support.enabled', '1', 0, 'Show the support button on the website'],
  ['support.greeting', 'How can we help you today?', 0, 'Heading on the support widget'],
  ['support.subjects', 'Account and login\nBroker accounts\n5X Traders community\nExclusive videos\nMTF indicators\nCashback\nMentorship\nSomething else', 0, 'Ticket subjects members pick from, one per line'],
  ['support.ai_enabled', '0', 0, 'Show the Ask AI tab in the support widget'],
  ['support.ai_api_key', '', 1, 'AIMLAPI key (aimlapi.com). Leave empty to use the AIMLAPI_KEY environment variable'],
  ['support.ai_base_url', 'https://api.aimlapi.com/v1', 0, 'OpenAI-compatible API address'],
  ['support.ai_model', 'gpt-4o-mini', 0, 'Model id as listed by AIMLAPI'],
  ['support.ai_vision', '1', 0, 'Send attached images to the model (the model must support images)'],
  ['support.ai_max_replies', '40', 0, 'Most Ask AI messages one member can send per hour'],
  ['support.ai_system_prompt', '', 0, 'The AI assistant’s instructions. Empty = the default in support/system-prompt.txt'],

  // Cashback (Elefin fee cashback: /cashback, Spaceship → Cashback, scripts/cashback-worker.mjs)
  ['cashback.enabled', '1', 0, 'Members can join cashback on /cashback'],
  ['cashback.default_rate', '50', 0, 'Share of Elefin commission paid back as cashback, in % (below the first commission rule)'],
  ['cashback.min_withdrawal_usd', '20', 0, 'Smallest payout a member can request, in USD'],
  ['cashback.usd_inr_rate', '83.5', 0, 'USD → INR rate for the INR figures on /cashback, payouts and the certificate'],
  ['cashback.method_usdt_trc20', '1', 0, 'Members can request payouts in USDT on Tron (TRC20)'],
  ['cashback.method_usdt_bep20', '1', 0, 'Members can request payouts in USDT on BNB Smart Chain (BEP20)'],
  ['cashback.check_interval_hours', '24', 0, 'How often each account’s trades are checked and credited'],
  ['cashback.worker_enabled', '1', 0, 'The cashback worker credits cashback (off = it keeps running but does nothing)'],
  ['cashback.worker_sleep_minutes', '5', 0, 'Pause between worker cycles, in minutes'],
  ['cashback.worker_heartbeat', '', 0, 'Written every minute by the cashback worker: {"at", "state", "cycle", "lastRun"} (managed automatically)'],
  ['cashback.run_requested_at', '', 0, 'Set by Spaceship “Run now”; the worker starts a cycle when it changes (managed automatically)'],

  // Newsletters (Spaceship → Newsletter, scripts/newsletter-worker.mjs). SMTP login is in the server's .env.
  ['newsletter.trades_enabled', '0', 0, 'Send the weekly trade-results newsletter automatically'],
  ['newsletter.trades_day', 'tue', 0, 'Trade results: day it goes out (sun, mon, … sat). It covers the previous Monday–Sunday week, so Monday or Tuesday sends it soonest'],
  ['newsletter.trades_time', '10:00', 0, 'Trade results: time it goes out, 24-hour IST (e.g. 10:00)'],
  ['newsletter.week_enabled', '0', 0, 'Send the weekly week-ahead newsletter automatically'],
  ['newsletter.week_day', 'mon', 0, 'Week ahead: day it goes out. It covers the current Monday–Sunday week, or the next one when it goes out on a Sunday'],
  ['newsletter.week_time', '07:00', 0, 'Week ahead: time it goes out, 24-hour IST. Forex Factory’s calendar switches weeks on Sunday ≈ 10:30 AM IST, so send after that'],
  ['newsletter.preview_hours', '3', 0, 'Build each newsletter and email the preview this many hours before it goes out'],
  ['newsletter.preview_emails', '', 0, 'Who gets the previews (comma-separated). Empty = RECIPIENT_EMAIL from the server’s .env'],
  ['newsletter.verified_only', '1', 0, 'Send only to members whose email is verified'],
  ['newsletter.daily_limit', '480', 0, 'Most newsletter emails sent in any 24 hours. GoDaddy Professional Email allows 500 a day over SMTP, and previews, tests and other mail from the mailbox count too, so leave some room. The rest go out the next day'],
  ['newsletter.send_interval_seconds', '3', 0, 'Pause between two emails, in seconds'],
  ['newsletter.from_name', 'The Traders Circle By YG', 0, 'Sender name on the newsletters (the address is SENDER_EMAIL)'],
  ['newsletter.lot_size', '1', 0, 'Lot size per trade for the P&L in the trade-results newsletter'],
  ['newsletter.site_url', '', 0, 'Website address for links and unsubscribe pages in the emails. Empty = site.public_url, else https://thetradercircle.com'],
  ['newsletter.ai_model', '', 0, 'Model that writes the week-ahead commentary. Empty = the support assistant’s model (uses its API key)'],
  ['newsletter.marathon_enabled', '1', 0, 'Show the Traders Marathon section in both newsletters'],
  ['newsletter.marathon_next_batch', '2027-01-18', 0, 'Next Traders Marathon batch (YYYY-MM-DD). Hidden once the date has passed'],
  ['newsletter.marathon_fee', '₹1,00,000 + GST', 0, 'Programme fee shown in the Traders Marathon section (empty = hidden)'],
  ['newsletter.marathon_url', 'https://tradersmarathon.thetradercircle.com/', 0, 'Traders Marathon button link'],
  ['newsletter.worker_heartbeat', '', 0, 'Written every minute by the newsletter worker (managed automatically)'],
];

// [product, broker, rule_key, label, value, is_active, sort_order]   {{value}} is replaced in labels.
export const defaultRules = [
  ['vip', 'elefin', 'min_deposit', 'Total deposits of at least ${{value}}', '100', 0, 1],
  ['vip', 'elefin', 'min_balance', 'Account balance of at least ${{value}}', '50', 0, 2],
  ['vip', 'elefin', 'min_lots', 'At least {{value}} lots traded', '1', 0, 3],
  ['vip', 'elefin', 'min_trades', 'At least {{value}} trades placed', '5', 0, 4],
  ['vip', 'elefin', 'last_trade_within_days', 'Last trade within the past {{value}} days', '30', 0, 5],
  ['vip', 'xm', 'min_lots', 'At least {{value}} lots traded in the window', '1', 1, 1],
  ['vip', 'xm', 'lots_window_days', 'Lots window: last {{value}} days', '90', 1, 2],
  ['vip', 'xm', 'reject_archived', 'Account is not archived', '1', 1, 3],
  ['vip', 'xm', 'require_balance', 'Balance above XM’s threshold', '1', 0, 4],
  ['videos', 'elefin', 'min_lots', 'At least {{value}} lots traded', '1', 1, 1],
  ['videos', 'elefin', 'require_affiliated', 'Account is under Yash Gupta’s partner link', '1', 1, 2],
  ['videos', 'elefin', 'require_active', 'Account status is active', '1', 0, 3],
  ['videos', 'elefin', 'min_net_deposit', 'Net deposit of at least ${{value}}', '0', 0, 4],
  ['videos', 'xm', 'min_lots', 'At least {{value}} lots traded in the window', '1', 1, 1],
  ['videos', 'xm', 'lots_window_days', 'Lots window: last {{value}} days', '90', 1, 2],
  ['videos', 'xm', 'reject_archived', 'Account is not archived', '1', 1, 3],
  ['videos', 'xm', 'require_balance', 'Balance above XM’s threshold', '1', 0, 4],
  ['videos', 'coinswitch', 'require_kyc', 'Basic KYC passed', '1', 0, 1],
];

// [kind, name, code, url, logo, description, sort]
export const defaultPartners = [
  ['broker', 'Elefin', 'YASH', 'https://partners.elefin.com/go/YASH', null, 'Fee cashback for the community, paid into your Elefin account.', 1],
  ['broker', 'XM', 'YASHGUPTA', 'https://clicks.pipaffiliates.com/c?c=1154541&l=en&p=1', null, 'Global broker. Verify with your MT5 account ID.', 2],
  ['broker', 'CoinSwitch', '', 'https://coinswitch.co/pro/signup?code=qXSfkqh', null, 'Indian crypto exchange. Direct partner link.', 3],
  ['prop', 'Funded Squad', 'YG', 'https://fundedsquad.com/?squad=2548', null, 'Prop firm challenge. Message us after purchase for cashback.', 4],
  ['prop', 'Blue Guardian', 'YG', 'https://blueguardian.com/?afmc=YG', null, 'Prop firm challenge. Message us after purchase for cashback.', 5],
  ['prop', 'Bitfunded', 'YASHGUPTA', 'https://bitfunded.com/client/register?regid=5552644533', null, 'Crypto prop firm. Message us after purchase for cashback.', 6],
];

/** [category, question, answer, sort_order]. Empty: FAQs are written in Spaceship → Support → FAQs. */
export const defaultFaqs = [];

/* ------------------------------------------------------------------ migrate */

const q = (name) => '`' + String(name).replace(/`/g, '``') + '`';

/**
 * Creates missing tables / columns / indexes and inserts missing seed rows.
 * `run(sql, params)` must execute a statement and return rows for SELECTs.
 * Returns a list of human-readable changes.
 */
export async function migrate(run) {
  const changes = [];
  const existingTables = new Set(
    (await run('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()', [])).map((r) => r.t),
  );

  for (const [name, def] of Object.entries(tables)) {
    if (!existingTables.has(name)) {
      const cols = Object.entries(def.columns).map(([c, ddl]) => `${q(c)} ${ddl}`);
      cols.push(`PRIMARY KEY (${def.primaryKey.map(q).join(', ')})`);
      for (const [idx, i] of Object.entries(def.indexes ?? {})) {
        cols.push(`${i.unique ? 'UNIQUE KEY' : 'KEY'} ${q(idx)} (${i.columns.map(q).join(', ')})`);
      }
      await run(`CREATE TABLE ${q(name)} (\n  ${cols.join(',\n  ')}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`, []);
      changes.push(`created table ${name}`);
      continue;
    }
    const haveCols = new Set(
      (await run('SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [name])).map((r) => r.c),
    );
    for (const [c, ddl] of Object.entries(def.columns)) {
      if (!haveCols.has(c)) {
        await run(`ALTER TABLE ${q(name)} ADD COLUMN ${q(c)} ${ddl}`, []);
        changes.push(`added ${name}.${c}`);
      }
    }
    const haveIdx = new Set(
      (await run('SELECT DISTINCT INDEX_NAME AS i FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [name])).map((r) => r.i),
    );
    for (const [idx, i] of Object.entries(def.indexes ?? {})) {
      if (!haveIdx.has(idx)) {
        await run(`CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${q(idx)} ON ${q(name)} (${i.columns.map(q).join(', ')})`, []);
        changes.push(`added index ${name}.${idx}`);
      }
    }
  }

  for (const [key, value, secret, description] of defaultSettings) {
    const r = await run('INSERT IGNORE INTO settings (`key`, `value`, is_secret, description) VALUES (?, ?, ?, ?)', [key, value, secret, description]);
    if (r?.affectedRows) changes.push(`setting ${key}`);
  }
  // The newsletters were renamed: a sender name still on the old default follows.
  const renamed = await run("UPDATE settings SET `value` = 'The Traders Circle By YG' WHERE `key` = 'newsletter.from_name' AND `value` = 'The Trader Circle'", []);
  if (renamed?.affectedRows) changes.push('setting newsletter.from_name renamed');
  for (const [product, broker, ruleKey, label, value, active, sort] of defaultRules) {
    await run(
      'INSERT IGNORE INTO eligibility_rules (product, broker, rule_key, label, value, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [product, broker, ruleKey, label, value, active, sort],
    );
  }
  // Partners are seeded only while the table is empty, so deleting one in /spaceship sticks.
  // (Mentorship programs live in lib/programs.ts, not in the database.)
  if (Number((await run('SELECT COUNT(*) AS c FROM partners', []))[0].c) === 0) {
    for (const [kind, name, code, url, logo, description, sort] of defaultPartners) {
      await run('INSERT INTO partners (kind, name, code, url, logo_url, description, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        kind, name, code || null, url, logo, description, sort,
      ]);
    }
    changes.push('seeded partners');
  }
  if (Number((await run('SELECT COUNT(*) AS c FROM support_faqs', []))[0].c) === 0) {
    for (const [category, question, answer, sort] of defaultFaqs) {
      await run('INSERT INTO support_faqs (category, question, answer, sort_order) VALUES (?, ?, ?, ?)', [category, question, answer, sort]);
    }
    changes.push('seeded support FAQs');
  }
  return changes;
}
