"use client";

import React from "react";
import { MotionConfig, motion } from "framer-motion";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Root motion wrapper honoring user OS reduced-motion preferences.
 * Renders no fixed progress overlays so TopColorBar stays clean and unobstructed.
 */
export const LandingMotionRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
};

/**
 * Restrained reveal transition for section blocks.
 */
export const MotionSectionReveal: React.FC<{
  children: React.ReactNode;
  delay?: number;
  className?: string;
}> = ({ children, delay = 0, className = "" }) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.38, delay, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
};
