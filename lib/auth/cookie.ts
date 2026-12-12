/**
 * Secure cookies need HTTPS. COOKIE_SECURE=0 allows logging in over plain http (e.g. http://IP:port before a domain
 * and SSL are set up); leave it unset or set 1 once the site is served over https.
 */
const secure = () => (process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "1" : process.env.NODE_ENV === "production");

export const cookieName = (base: string) => (secure() ? `__Host-${base}` : base);
export const cookieOpts = () => ({ httpOnly: true, secure: secure(), sameSite: "lax" as const, path: "/" });
