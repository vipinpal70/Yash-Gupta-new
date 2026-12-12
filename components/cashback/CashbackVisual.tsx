"use client";

import { animate, motion, useInView, useReducedMotion } from "framer-motion";
import { ArrowDownLeft, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * Hero illustration for /cashback: a wallet card whose balance counts up, two weeks of daily credits growing in,
 * a USDT coin and two notifications floating around it. Pure markup + framer-motion, no data.
 */
const BARS = [22, 30, 18, 41, 35, 27, 48, 39, 30, 56, 44, 61, 50, 72];
const BALANCE = 1284.5;

const ease = [0.22, 1, 0.36, 1] as const;

function useCount(to: number, run: boolean, reduce: boolean) {
  const [v, setV] = useState(reduce ? to : 0);
  useEffect(() => {
    if (!run || reduce) return;
    const c = animate(0, to, { duration: 1.8, ease, onUpdate: setV });
    return () => c.stop();
  }, [to, run, reduce]);
  return v;
}

function Float({ children, className, delay = 0, y = 8, reduce }: { children: React.ReactNode; className?: string; delay?: number; y?: number; reduce: boolean }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.8, delay, ease }}
    >
      <motion.div animate={reduce ? undefined : { y: [0, -y, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut", delay: delay + 0.8 }}>
        {children}
      </motion.div>
    </motion.div>
  );
}

function Coin({ reduce }: { reduce: boolean }) {
  return (
    <div className="[perspective:600px]">
      <motion.div
        className="relative grid size-[5.5rem] place-items-center rounded-full"
        style={{
          background: "radial-gradient(circle at 32% 28%, #7ee2c0 0%, #26a17b 42%, #13654c 100%)",
          boxShadow: "inset 0 -6px 12px rgba(0,0,0,0.28), inset 0 4px 10px rgba(255,255,255,0.45), 0 22px 40px -18px rgba(19,101,76,0.75)",
        }}
        animate={reduce ? undefined : { rotateY: [0, 18, 0, -18, 0] }}
        transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
      >
        <span className="absolute inset-[7px] rounded-full ring-1 ring-white/35" />
        <span className="font-display text-[2.1rem] font-bold leading-none text-white [text-shadow:0_2px_6px_rgba(0,0,0,0.25)]">₮</span>
      </motion.div>
    </div>
  );
}

export default function CashbackVisual() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-10% 0px" });
  const reduce = !!useReducedMotion();
  const balance = useCount(BALANCE, inView, reduce);
  const max = Math.max(...BARS);

  return (
    <div ref={ref} aria-hidden className="relative mx-auto aspect-[1/1.22] w-full sm:aspect-[1/1.02] max-w-[34rem] select-none">
      {/* ground: soft glow + dot field */}
      <div className="absolute inset-[6%] rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.22),transparent)] blur-2xl" />
      <div
        className="absolute inset-0 opacity-70 [mask-image:radial-gradient(closest-side,black,transparent)]"
        style={{ backgroundImage: "radial-gradient(rgba(11,18,32,0.16) 1px, transparent 1.2px)", backgroundSize: "18px 18px" }}
      />

      {/* the wallet */}
      <motion.div
        className="absolute left-1/2 top-[52%] w-[88%] -translate-x-1/2 -translate-y-1/2 sm:top-1/2 sm:w-[78%]"
        initial={{ opacity: 0, y: 30, rotate: -2 }}
        animate={inView ? { opacity: 1, y: 0, rotate: -4 } : undefined}
        transition={{ duration: 1, ease }}
      >
        <div className="relative overflow-hidden rounded-[1.75rem] bg-[#0b1220] p-6 text-white shadow-[0_50px_100px_-40px_rgba(11,18,32,0.7)] sm:p-7">
          <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-[radial-gradient(closest-side,rgba(56,189,248,0.4),transparent)]" />
          <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />
          <div className="relative">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-white/55">Cashback balance</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/80 ring-1 ring-white/10">
                <span className="size-1.5 rounded-full bg-[#4ade80]" /> Live
              </span>
            </div>
            <p className="mt-3 font-display text-[clamp(2.2rem,4.4vw,3rem)] font-bold leading-none tracking-[-0.04em] tabular-nums">
              ${balance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="mt-1.5 text-xs text-white/45">Last 14 days</p>

            <div className="mt-5 flex h-24 items-end gap-[5px]">
              {BARS.map((h, i) => (
                <motion.span
                  key={i}
                  className="flex-1 origin-bottom rounded-[4px]"
                  style={{
                    height: `${(h / max) * 100}%`,
                    background: i === BARS.length - 1 ? "linear-gradient(180deg,#7dd3fc,#2563eb)" : "linear-gradient(180deg,rgba(125,211,252,0.55),rgba(37,99,235,0.35))",
                  }}
                  initial={{ scaleY: reduce ? 1 : 0 }}
                  animate={inView ? { scaleY: 1 } : undefined}
                  transition={{ duration: 0.7, delay: 0.35 + i * 0.05, ease }}
                />
              ))}
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4 text-[13px]">
              <span className="invisible text-white/55 sm:visible">Paid out in</span>
              <span className="font-semibold">USDT · TRC20 / BEP20</span>
            </div>
          </div>
        </div>
      </motion.div>

      {/* credited today */}
      <Float className="absolute right-0 top-0 sm:-right-2 sm:top-[9%]" delay={0.9} reduce={reduce}>
        <div className="flex items-center gap-3 rounded-2xl bg-white/90 px-4 py-3 shadow-[0_24px_50px_-24px_rgba(11,18,32,0.45)] ring-1 ring-line backdrop-blur">
          <span className="grid size-9 place-items-center rounded-full bg-gain-soft text-gain">
            <ArrowDownLeft className="size-4" />
          </span>
          <div className="text-[13px] leading-tight">
            <div className="font-semibold text-ink">Trading cashback</div>
            <div className="text-muted">Credited today</div>
          </div>
          <span className="ml-1 font-semibold tabular-nums text-gain">+$86.20</span>
        </div>
      </Float>

      {/* payout sent */}
      <Float className="absolute bottom-0 right-[4%] sm:bottom-[8%]" delay={1.2} y={6} reduce={reduce}>
        <div className="flex items-center gap-2.5 rounded-full bg-white/90 py-2 pl-2 pr-4 text-[13px] shadow-[0_24px_50px_-24px_rgba(11,18,32,0.45)] ring-1 ring-line backdrop-blur">
          <span className="grid size-7 place-items-center rounded-full bg-accent text-white">
            <Check className="size-3.5" strokeWidth={3} />
          </span>
          <span className="font-semibold text-ink">Payout sent</span>
          <span className="text-muted">$200.00</span>
        </div>
      </Float>

      {/* the coin */}
      <Float className="absolute bottom-[3%] left-[5%]" delay={1.05} y={12} reduce={reduce}>
        <Coin reduce={reduce} />
      </Float>
    </div>
  );
}
