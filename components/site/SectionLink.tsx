"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Scrolls to `#id` when `href` points at a section of the page that's already open ("/#indicators" on "/").
 * A plain link does nothing on a second click, because the address doesn't change; this always scrolls.
 * Returns true when it handled the click.
 */
export function scrollToSection(href: string, path: string) {
  const [page, hash] = href.split("#");
  if (!hash || (page || "/") !== path) return false;
  const el = document.getElementById(hash);
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  window.history.replaceState(window.history.state, "", `${page || "/"}#${hash}`);
  return true;
}

/** A Link that also works for repeat clicks on a same-page section. */
export default function SectionLink({ href, onClick, ...rest }: React.ComponentProps<typeof Link> & { href: string }) {
  const path = usePathname();
  return (
    <Link
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && scrollToSection(href, path)) e.preventDefault();
      }}
    />
  );
}
