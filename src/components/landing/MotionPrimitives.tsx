"use client";

import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import {
  MotionConfig,
  motion,
  useScroll,
  useSpring,
  useMotionValue,
  useMotionTemplate,
  useInView,
  useReducedMotion
} from "framer-motion";

interface AmbientMotionContextValue {
  ambientPaused: boolean;
  setAmbientPaused: React.Dispatch<React.SetStateAction<boolean>>;
}

const AmbientMotionContext = createContext<AmbientMotionContextValue>({
  ambientPaused: false,
  setAmbientPaused: () => {}
});

export function useAmbientMotion() {
  return useContext(AmbientMotionContext);
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const LandingMotionRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ambientPaused, setAmbientPaused] = useState(false);
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001
  });

  return (
    <MotionConfig reducedMotion="user">
      <AmbientMotionContext.Provider value={{ ambientPaused, setAmbientPaused }}>
        {/* Top smooth scroll reading progress indicator */}
        <motion.div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 h-[3px] bg-theme-blue origin-left z-50 pointer-events-none"
          style={{ scaleX }}
        />
        {children}
      </AmbientMotionContext.Provider>
    </MotionConfig>
  );
};

export const HeroAmbientCanvas: React.FC = () => {
  const { ambientPaused } = useAmbientMotion();
  const prefersReduced = useReducedMotion();
  const isAnimating = !ambientPaused && !prefersReduced;

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden pointer-events-none select-none"
    >
      {/* Subtle architectural dot-grid fading out near edges */}
      <div
        className="absolute inset-0 landing-dot-grid opacity-55"
        style={{
          maskImage: "radial-gradient(ellipse 75% 65% at 50% 35%, black 20%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 75% 65% at 50% 35%, black 20%, transparent 100%)"
        }}
      />

      {/* Primary drifting aura */}
      <motion.div
        className="absolute -top-24 left-1/2 -translate-x-1/2 w-[820px] h-[380px] rounded-full bg-theme-blue/10 blur-[110px]"
        animate={
          isAnimating
            ? {
                scale: [1, 1.07, 0.97, 1],
                x: ["-50%", "-47%", "-53%", "-50%"],
                y: [0, 14, -8, 0]
              }
            : { scale: 1, x: "-50%", y: 0 }
        }
        transition={{
          duration: 14,
          repeat: isAnimating ? Infinity : 0,
          ease: "easeInOut"
        }}
      />

      {/* Secondary accent orb (left) */}
      <motion.div
        className="hidden md:block absolute top-28 -left-24 w-[360px] h-[360px] rounded-full bg-theme-purple/10 blur-[100px]"
        animate={
          isAnimating
            ? {
                y: [0, -24, 14, 0],
                x: [0, 18, -10, 0],
                opacity: [0.55, 0.85, 0.6, 0.55]
              }
            : { y: 0, x: 0, opacity: 0.55 }
        }
        transition={{
          duration: 16,
          repeat: isAnimating ? Infinity : 0,
          ease: "easeInOut"
        }}
      />

      {/* Tertiary accent orb (right) */}
      <motion.div
        className="hidden md:block absolute top-40 -right-24 w-[340px] h-[340px] rounded-full bg-theme-green/10 blur-[100px]"
        animate={
          isAnimating
            ? {
                y: [0, 22, -16, 0],
                x: [0, -16, 12, 0],
                opacity: [0.45, 0.8, 0.5, 0.45]
              }
            : { y: 0, x: 0, opacity: 0.45 }
        }
        transition={{
          duration: 18,
          repeat: isAnimating ? Infinity : 0,
          ease: "easeInOut"
        }}
      />
    </div>
  );
};

export const RevealBlock: React.FC<{
  children: React.ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}> = ({ children, delay = 0, y = 18, className = "" }) => {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.5, delay, ease: EASE_OUT_EXPO }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const StaggerGrid: React.FC<{
  children: React.ReactNode;
  className?: string;
  staggerDelay?: number;
}> = ({ children, className = "", staggerDelay = 0.07 }) => {
  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.1 }}
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: staggerDelay
          }
        }
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const StaggerItem: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 18, scale: 0.98 },
        visible: {
          opacity: 1,
          y: 0,
          scale: 1,
          transition: { duration: 0.46, ease: EASE_OUT_EXPO }
        }
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const InteractiveSpotlightCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}> = ({ children, className = "", onClick }) => {
  const mouseX = useMotionValue(-300);
  const mouseY = useMotionValue(-300);

  const spotlightBg = useMotionTemplate`radial-gradient(280px circle at ${mouseX}px ${mouseY}px, color-mix(in srgb, var(--color-blue) 12%, transparent), transparent 78%)`;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
  };

  const handleMouseLeave = () => {
    mouseX.set(-300);
    mouseY.set(-300);
  };

  return (
    <motion.div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      whileHover={{ y: -4, transition: { type: "spring", stiffness: 360, damping: 24 } }}
      whileTap={{ scale: 0.99 }}
      className={`group relative rounded-xl transition-shadow duration-200 hover:shadow-card-hover ${className}`}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px rounded-xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-10"
        style={{ background: spotlightBg }}
      />
      {children}
    </motion.div>
  );
};

export const SpringInteractiveWrapper: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => (
  <motion.div
    whileHover={{ y: -2, scale: 1.02 }}
    whileTap={{ scale: 0.96 }}
    transition={{ type: "spring", stiffness: 420, damping: 24 }}
    className={className}
  >
    {children}
  </motion.div>
);

export const AnimatedMetricValue: React.FC<{
  target: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}> = ({ target, decimals = 2, suffix = "", className = "" }) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState<string>(target.toFixed(decimals));

  useEffect(() => {
    if (!inView || prefersReduced) {
      setDisplay(target.toFixed(decimals));
      return;
    }

    let rafId = 0;
    const duration = 680;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay((target * eased).toFixed(decimals));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(target.toFixed(decimals));
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [inView, prefersReduced, target, decimals]);

  return (
    <span ref={ref} className={className}>
      {display}
      {suffix}
    </span>
  );
};
