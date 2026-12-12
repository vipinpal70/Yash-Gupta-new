"use client";

import { animate, motion, useInView, useReducedMotion, type Variants } from "framer-motion";
import { useEffect, useRef, useState } from "react";

/*
 * Scroll-in motion for the marketing pages. Everything runs once, eases out softly (expo-like curve) and
 * lifts out of a light blur. People who ask for reduced motion get the content as-is, with no animation.
 *   <Reveal>                       one block
 *   <RevealGroup> + <RevealItem>   a list whose items cascade in one after another
 *   <CountUp value="55,000+" />    a stat that counts up when it comes into view
 *   <GrowBars> / <DrawSpark>       chart bars that grow / a sparkline that draws itself
 */

export const EASE = [0.22, 1, 0.36, 1] as const;
const VIEWPORT = { once: true, margin: "0px 0px -12% 0px" } as const;

type From = "up" | "left" | "right" | "scale";
const hidden = (from: From) => ({
  opacity: 0,
  filter: "blur(8px)",
  ...(from === "left" ? { x: -40 } : from === "right" ? { x: 40 } : from === "scale" ? { scale: 0.95, y: 18 } : { y: 32 }),
});
const shown = { opacity: 1, x: 0, y: 0, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } };

export default function Reveal({ children, delay = 0, className, from = "up" }: { children: React.ReactNode; delay?: number; className?: string; from?: From }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div className={className} initial={hidden(from)} whileInView={shown} viewport={VIEWPORT} transition={{ duration: 1, delay, ease: EASE }}>
      {children}
    </motion.div>
  );
}

type Tag = "div" | "ul" | "ol" | "li" | "dl";

export function RevealGroup({ children, className, as = "div", stagger = 0.09, delay = 0 }: { children: React.ReactNode; className?: string; as?: Tag; stagger?: number; delay?: number }) {
  const reduce = useReducedMotion();
  if (reduce) {
    const Tag = as;
    return <Tag className={className}>{children}</Tag>;
  }
  const M = motion[as] as typeof motion.div;
  const variants: Variants = { hidden: {}, show: { transition: { staggerChildren: stagger, delayChildren: delay } } };
  return (
    <M className={className} variants={variants} initial="hidden" whileInView="show" viewport={VIEWPORT}>
      {children}
    </M>
  );
}

export function RevealItem({ children, className, as = "div", from = "up" }: { children: React.ReactNode; className?: string; as?: Tag; from?: From }) {
  const reduce = useReducedMotion();
  if (reduce) {
    const Tag = as;
    return <Tag className={className}>{children}</Tag>;
  }
  const M = motion[as] as typeof motion.div;
  const variants: Variants = { hidden: hidden(from), show: { ...shown, transition: { duration: 0.9, ease: EASE } } };
  return (
    <M className={className} variants={variants}>
      {children}
    </M>
  );
}

/** "55,000+" counts 0 → 55,000 with the same prefix, suffix and separators. Text without a number is shown as-is. */
export function CountUp({ value, className, duration = 1.8 }: { value: string; className?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const reduce = useReducedMotion();
  const m = /^(\D*)([\d,]+(?:\.\d+)?)(.*)$/.exec(value);
  const target = m ? Number(m[2].replace(/,/g, "")) : NaN;
  const decimals = m?.[2].includes(".") ? m[2].split(".")[1].length : 0;
  const [n, setN] = useState(0);

  useEffect(() => {
    if (!inView || !Number.isFinite(target)) return;
    if (reduce) return setN(target);
    const c = animate(0, target, { duration, ease: EASE, onUpdate: setN });
    return () => c.stop();
  }, [inView, target, reduce, duration]);

  if (!m || !Number.isFinite(target)) return <span className={className}>{value}</span>;
  const text = n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <span ref={ref} className={className} aria-label={value}>
      <span aria-hidden>
        {m[1]}
        {text}
        {m[3]}
      </span>
    </span>
  );
}

/** Bar chart whose bars rise from the baseline one after another; the last bar gets `lastClass` instead of `barClass`. */
export function GrowBars({ values, className, barClass, lastClass }: { values: number[]; className?: string; barClass: string; lastClass?: string }) {
  const reduce = useReducedMotion();
  const max = Math.max(...values);
  return (
    <motion.div className={className} initial="hidden" whileInView="show" viewport={VIEWPORT} variants={{ show: { transition: { staggerChildren: 0.06, delayChildren: 0.35 } } }} aria-hidden>
      {values.map((v, i) => (
        <motion.div
          key={i}
          className={i === values.length - 1 && lastClass ? lastClass : barClass}
          style={{ height: `${(v / max) * 100}%`, originY: 1 }}
          variants={reduce ? undefined : { hidden: { scaleY: 0 }, show: { scaleY: 1, transition: { duration: 0.8, ease: EASE } } }}
        />
      ))}
    </motion.div>
  );
}

/** A small area sparkline that draws its line, then fades its fill in. */
export function DrawSpark({ points, color, className }: { points: string; color: string; className?: string }) {
  const reduce = useReducedMotion();
  const id = `spark-${color.slice(1)}`;
  return (
    <svg viewBox="0 0 180 50" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.25" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.polygon
        points={`0,50 ${points} 180,50`}
        fill={`url(#${id})`}
        initial={reduce ? false : { opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={VIEWPORT}
        transition={{ duration: 0.8, delay: 1.1 }}
      />
      <motion.polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        initial={reduce ? false : { pathLength: 0 }}
        whileInView={{ pathLength: 1 }}
        viewport={VIEWPORT}
        transition={{ duration: 1.4, delay: 0.3, ease: EASE }}
      />
    </svg>
  );
}
