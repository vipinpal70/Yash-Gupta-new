import "server-only";
import { rows } from "./db";

export type Partner = {
  id: number;
  kind: "broker" | "prop";
  name: string;
  code: string | null;
  url: string;
  logo_url: string | null;
  description: string | null;
  sort_order: number;
  is_active: number;
  clicks: number;
};

export async function getPartners(includeInactive = false): Promise<Partner[]> {
  return rows<Partner>(`SELECT * FROM partners ${includeInactive ? "" : "WHERE is_active = 1"} ORDER BY sort_order, id`);
}
