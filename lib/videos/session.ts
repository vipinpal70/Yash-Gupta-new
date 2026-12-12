import "server-only";
import { EncryptJWT, jwtDecrypt } from "jose";
import { cookies } from "next/headers";
import { cookieName, cookieOpts } from "../auth/cookie";

/*
 * Short-lived login state (CoinSwitch cookies, Telegram Login PKCE, a pending member sign-in) kept in encrypted
 * cookies, so the browser can hold it without being able to read or change it.
 *
 * Who is signed in is NOT kept here: the website has one member login (lib/member/session.ts, cookie yg_member)
 * used by "My account", the 5X Traders community and the exclusive videos page.
 */

/** AES-256-GCM key derived from SESSION_SECRET, for encrypted cookies. */
async function encKey() {
  const s = process.env.SESSION_SECRET || "";
  if (s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`videos-sealed:${s}`)));
}

/** Stores `payload` encrypted in a short-lived cookie (null removes it). */
export async function setSealed(base: string, payload: object | null, ttlSeconds: number) {
  const jar = await cookies();
  if (!payload) {
    jar.set(cookieName(base), "", { ...cookieOpts(), maxAge: 0 });
    return;
  }
  const token = await new EncryptJWT({ ...payload })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setAudience(base)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .encrypt(await encKey());
  jar.set(cookieName(base), token, { ...cookieOpts(), maxAge: ttlSeconds });
}

export async function getSealed<T>(base: string): Promise<T | null> {
  const token = (await cookies()).get(cookieName(base))?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtDecrypt(token, await encKey(), { audience: base });
    return payload as unknown as T;
  } catch {
    return null;
  }
}
