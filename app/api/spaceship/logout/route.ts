import { destroyAdminSession } from "@/lib/auth/admin";
import { badOrigin, ok } from "@/lib/http";

export async function POST(request: Request) {
  const bad = badOrigin(request);
  if (bad) return bad;
  await destroyAdminSession();
  return ok({});
}
