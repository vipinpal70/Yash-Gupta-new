/* Links shared by several parts of the site (safe to import from client and server code). */

/** The mentorship page: the header menu and the support AI point here. */
export const MENTORSHIP_URL = "/mentorship";

/** The verified trade record (its own site): the header menu opens it in a new tab. */
export const VERIFIED_RESULTS_URL = "https://verifiedtrades.thetradercircle.com/";

/** True for a link that leaves this site (opened in a new tab). */
export const isExternalUrl = (href: string) => /^https?:\/\//i.test(href);
