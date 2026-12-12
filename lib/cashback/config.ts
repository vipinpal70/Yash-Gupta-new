import "server-only";
import { rows } from "../db";
import { flag, getSettings, num, type Settings } from "../settings";
import { METHODS, type Method } from "./format";

/* Cashback settings (cashback.* in the settings table, edited in Spaceship → Cashback → Settings). */

export type CashbackConfig = {
  enabled: boolean;
  defaultRate: number;
  minWithdrawal: number;
  inrRate: number;
  methods: Method[];
  intervalHours: number;
};

export function cashbackConfig(s: Settings): CashbackConfig {
  const methods = (Object.keys(METHODS) as Method[]).filter((m) => flag(s[`cashback.method_${m}`]));
  return {
    enabled: flag(s["cashback.enabled"]),
    defaultRate: Math.min(100, Math.max(0, num(s["cashback.default_rate"], 50))),
    minWithdrawal: Math.max(0, num(s["cashback.min_withdrawal_usd"], 20)),
    inrRate: num(s["cashback.usd_inr_rate"], 83.5) > 0 ? num(s["cashback.usd_inr_rate"], 83.5) : 83.5,
    methods,
    intervalHours: Math.max(1, num(s["cashback.check_interval_hours"], 24)),
  };
}

export const getCashbackConfig = async () => cashbackConfig(await getSettings("cashback."));

export type Rule = { id: number; threshold: number; percentage: number; created_by: string | null; created_at: string };

/** The rate ladder, lowest threshold first. */
export const getRules = () => rows<Rule>("SELECT id, threshold, percentage, created_by, created_at FROM cashback_rules ORDER BY threshold ASC");

/** Rate for a lifetime cashback amount: the highest rule reached, else the default (same as the worker). */
export function tierRate(rules: Rule[], lifetime: number, defaultRate: number) {
  let rate: number | null = null;
  for (const r of rules) if (lifetime >= Number(r.threshold)) rate = Number(r.percentage);
  return rate ?? defaultRate;
}
