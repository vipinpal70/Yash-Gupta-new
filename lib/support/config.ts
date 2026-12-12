import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { flag, getSettings, num, type Settings } from "../settings";

/*
 * Support widget settings (support.* in the settings table, edited in Spaceship → Support → Settings).
 * The AI assistant's instructions: support.ai_system_prompt when it isn't empty, else the default in
 * support/system-prompt.txt (in the repo, outside /public, so it's never served to the browser).
 */

export const PROMPT_FILE = path.join(process.cwd(), "support", "system-prompt.txt");

export type SupportConfig = {
  enabled: boolean;
  greeting: string;
  subjects: string[];
  ai: { enabled: boolean; apiKey: string; baseUrl: string; model: string; vision: boolean; maxReplies: number; customPrompt: string };
};

export function supportConfig(s: Settings): SupportConfig {
  return {
    enabled: flag(s["support.enabled"]),
    greeting: s["support.greeting"]?.trim() || "How can we help you today?",
    subjects: (s["support.subjects"] || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 30),
    ai: {
      enabled: flag(s["support.ai_enabled"]),
      apiKey: s["support.ai_api_key"]?.trim() || process.env.AIMLAPI_KEY?.trim() || "",
      baseUrl: (s["support.ai_base_url"]?.trim() || "https://api.aimlapi.com/v1").replace(/\/+$/, ""),
      model: s["support.ai_model"]?.trim() || "gpt-4o-mini",
      vision: flag(s["support.ai_vision"]),
      maxReplies: Math.max(1, num(s["support.ai_max_replies"], 8)),
      customPrompt: s["support.ai_system_prompt"] ?? "",
    },
  };
}

export const getSupportConfig = async () => supportConfig(await getSettings("support."));

/** The AI can answer: switched on and a key is set. */
export const aiReady = (c: SupportConfig) => c.ai.enabled && !!c.ai.apiKey;

/** The default instructions shipped with the website (support/system-prompt.txt). */
export async function defaultPrompt() {
  try {
    return (await readFile(PROMPT_FILE, "utf8")).trim();
  } catch {
    return "You are the support assistant on The Trader Circle, Yash Gupta's website. Answer briefly and politely. End with [HANDOFF] when a person from the team should reply.";
  }
}

/** The instructions in use right now. */
export async function systemPrompt(c: SupportConfig) {
  return c.ai.customPrompt.trim() || (await defaultPrompt());
}
