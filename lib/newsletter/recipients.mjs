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

/** Error stored on deliveries skipped by Stop, to tell them from members skipped because they unsubscribed. */
export const STOPPED = 'Cancelled in Spaceship';

/**
 * Queues whoever a Stop left out of an edition again, if they can still get newsletters. Params: STOPPED, edition id.
 * Those who already got it are 'sent', so nobody gets it twice.
 */
export const requeueStoppedSql = (cfg) => `UPDATE newsletter_deliveries d JOIN (${recipientsSql(cfg)}) x ON x.email = d.email
    SET d.status = 'queued', d.attempts = 0, d.error = NULL WHERE d.status = 'skipped' AND d.error = ? AND d.edition_id = ?`;

export const countRecipientsSql = (cfg) => `SELECT COUNT(*) AS n FROM (${recipientsSql(cfg)}) x`;
