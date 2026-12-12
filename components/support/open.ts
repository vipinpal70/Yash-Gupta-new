"use client";

/** Opens the support widget from anywhere on the site. view: where to start; subject: preselected for a new ticket. */
export type SupportOpen = { view?: "home" | "new" | "tickets" | "help"; subject?: string };

export const SUPPORT_EVENT = "yg:support";

export function openSupport(detail: SupportOpen = {}) {
  window.dispatchEvent(new CustomEvent<SupportOpen>(SUPPORT_EVENT, { detail }));
}
