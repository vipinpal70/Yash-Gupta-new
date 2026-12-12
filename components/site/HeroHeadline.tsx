"use client";

import { motion, useReducedMotion } from "framer-motion";

/*
 * Hero headline: words rise and fade in as a loose staggered group — the GetLayers "Word Rise"
 * motion (y 28 → 0, opacity 0 → 1, spring tension 180 / friction 22, 70ms per word), done with the
 * framer-motion spring the site already uses. `highlight` (e.g. "Bitcoin & Gold") gets the blue gradient.
 */
export default function HeroHeadline({ text, highlight, className }: { text: string; highlight?: string; className?: string }) {
  const reduce = useReducedMotion();
  const at = highlight ? text.indexOf(highlight) : -1;
  const parts: { word: string; hl: boolean }[] = [];
  const push = (s: string, hl: boolean) => s.split(/\s+/).filter(Boolean).forEach((word) => parts.push({ word, hl }));
  if (at >= 0 && highlight) {
    push(text.slice(0, at), false);
    push(highlight, true);
    push(text.slice(at + highlight.length), false);
  } else push(text, false);

  return (
    <h1 className={className} aria-label={text}>
      {parts.map((p, i) => (
        <motion.span
          key={i}
          aria-hidden
          className={`mr-[0.24em] inline-block pb-[0.08em] ${p.hl ? "text-gradient-blue" : ""}`}
          initial={reduce ? false : { opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 180, damping: 22, delay: 0.15 + i * 0.07 }}
        >
          {p.word}
        </motion.span>
      ))}
    </h1>
  );
}
