import { requireAdmin } from "@/lib/auth/admin";
import { fail } from "@/lib/http";
import { EXPORT_LIMIT, exportIncidents, parseIncidentFilters } from "@/lib/incidents";
import { logAdmin } from "@/lib/log";
import { toCsv, toXlsx } from "@/lib/videos/export";

export const dynamic = "force-dynamic";

/** Excel (default) or CSV (?format=csv) of the incidents matching the same filters as /spaceship/incidents. Needs people.export. */
export async function GET(request: Request) {
  const { admin, response } = await requireAdmin(request, "people.export");
  if (!admin) return response;
  const sp = new URL(request.url).searchParams;
  const filters = parseIncidentFilters((k) => sp.get(k));
  const csv = sp.get("format") === "csv";

  const result = await exportIncidents(filters);
  if (!result) return fail(`More than ${EXPORT_LIMIT.toLocaleString("en-US")} incidents match. Pick a shorter date range and export again.`, 400);
  const { headers, data } = result;
  const body = csv ? toCsv(headers, data) : new Uint8Array(toXlsx("Incidents", headers, data));

  await logAdmin(admin, "incidents_exported", `Exported ${data.length} incident${data.length === 1 ? "" : "s"} (${csv ? "CSV" : "Excel"})`, { target: "incidents", details: { filters } });
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10); // India time
  return new Response(body, {
    headers: {
      "Content-Type": csv ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="incidents-${filters.status}-${today}.${csv ? "csv" : "xlsx"}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
