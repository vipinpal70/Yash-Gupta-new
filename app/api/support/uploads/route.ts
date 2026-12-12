import { getAdmin } from "@/lib/auth/admin";
import { badOrigin, fail, ok } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";
import { saveUpload, UploadError } from "@/lib/support/files";

export const dynamic = "force-dynamic";

/**
 * POST multipart/form-data { file, as?: "admin" }: upload one image for a support message (paste or attach).
 * Members upload as themselves; Spaceship sends as=admin. The image stays unattached until a message is sent with its id.
 */
export const POST = handle(async (request: Request) => {
  const bad = badOrigin(request);
  if (bad) return bad;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Couldn’t read the upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return fail("Choose an image to attach.");

  let owner: { personId?: string; admin?: string };
  if (form.get("as") === "admin") {
    const a = await getAdmin();
    if (!a) return fail("Please sign in to Spaceship.", 401);
    owner = { admin: a.username };
  } else {
    const m = await getMember();
    if (!m) return fail("Please log in to use support.", 401, { code: "signed_out" });
    owner = { personId: String(m.person.id) };
  }
  try {
    return ok({ attachment: await saveUpload(file, owner) });
  } catch (e) {
    if (e instanceof UploadError) return fail(e.message);
    throw e;
  }
});
