import "server-only";
import { fail } from "../http";
import { recordIncident } from "../log";
import { getMember as getSignedInMember, type Member } from "../member/session";
import { getMember as getVideoMember, type VideoMember } from "./members";

/** Wraps a public route: unexpected errors become a JSON 500 and an incident. */
export function handle<A extends unknown[]>(
  fn: (...args: A) => Promise<Response>,
) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      // Next uses thrown errors for redirects / notFound; let those through.
      if (
        e &&
        typeof e === "object" &&
        "digest" in e &&
        String((e as { digest?: unknown }).digest).startsWith("NEXT_")
      )
        throw e;
      console.error("[videos] route failed:", e);
      await recordIncident({
        source: "videos",
        type: "site_error",
        reason: (e as Error)?.message?.slice(0, 255) ?? "Unknown error",
        details: { stack: (e as Error)?.stack?.slice(0, 2000) },
        error: e,
      });
      return fail(
        "Something went wrong on our side. Please try again in a moment.",
        500,
      );
    }
  };
}

/**
 * The signed-in website member (one login for the whole site) and their videos access record, if any.
 * `video` is null until refreshAccess() has created the person's 'videos' product_access row.
 */
export async function currentVideoMember(): Promise<{
  member: Member;
  video: VideoMember | null;
} | null> {
  const member = await getSignedInMember();
  if (!member) return null;
  return { member, video: await getVideoMember(member.person.id) };
}
