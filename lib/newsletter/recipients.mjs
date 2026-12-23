// Who the newsletters go to: members (people) with an email (verified, unless switched off in settings), not
// blocked, not unsubscribed. One row per address. Shared by the worker (what it sends) and Spaceship (the count).

export function recipientsSql({ verifiedOnly }) {
  return `SELECT MIN(p.id) AS person_id, LOWER(TRIM(p.email)) AS email
    FROM people p
    LEFT JOIN newsletter_unsubscribes u ON u.email = LOWER(TRIM(p.email))
    WHERE p.email IS NOT NULL AND p.email LIKE '%_@_%._%' AND p.is_blocked = 0 AND u.email IS NULL
      ${verifiedOnly ? 'AND p.email_verified_at IS NOT NULL' : ''}
    GROUP BY LOWER(TRIM(p.email))`;
}

export const countRecipientsSql = (cfg) => `SELECT COUNT(*) AS n FROM (${recipientsSql(cfg)}) x`;
