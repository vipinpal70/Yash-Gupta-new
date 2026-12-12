"use client";

import { motion, useReducedMotion } from "framer-motion";
import Image from "next/image";

/** Hero visual: the cut-out portrait, large, standing on the bottom edge of the hero. No frame, no backdrop. */
export default function HeroPortrait() {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 1.1, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
      className="relative mx-auto aspect-[2290/2748] w-full max-w-[24rem] self-end sm:max-w-[30rem] lg:h-[min(calc(100svh-6.5rem),54rem)] lg:w-auto lg:max-w-none"
    >
      <Image
        src="/images/yg-hero.webp"
        alt="Yash Gupta, crypto and gold trader"
        fill
        priority
        sizes="(min-width: 1024px) 45rem, (min-width: 640px) 30rem, 24rem"
        className="object-contain object-bottom"
      />
    </motion.div>
  );
}
