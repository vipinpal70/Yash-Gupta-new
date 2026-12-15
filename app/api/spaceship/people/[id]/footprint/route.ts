import { requireAdmin } from "@/lib/auth/admin";
import { fail, ok } from "@/lib/http";
import { personFootprint } from "@/lib/member/remove";
import { getPerson } from "@/lib/people";

export const dynamic = "force-dynamic";

/**
 * GET: what deleting this person would erase, for the "Delete user permanently" dialog. Needs people.delete.
 * Loaded when the dialog opens, so the person page doesn't run these counts on every view.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { admin, response } = await requireAdmin(request, "people.delete");
  if (!admin) return response;
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) return fail("Unknown person", 404);
  const person = await getPerson(id);
  if (!person) return fail("This person doesn’t exist any more", 404);
  return ok({ footprint: await personFootprint(person) });
}
