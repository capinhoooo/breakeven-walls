import type { Transition } from "motion/react";

export const EASE_OUT_QUINT = [0.22, 1, 0.36, 1] as const;
export const EASE_OUT_QUART = [0.25, 1, 0.5, 1] as const;
export const EASE_OUT_CUBIC = [0.33, 1, 0.68, 1] as const;
export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;
export const EASE_SNAPPY_OUT = [0.19, 1, 0.22, 1] as const;

export const SPRING_SMOOTH_ONE = {
  type: "spring",
  duration: 0.45,
  bounce: 0,
} as Transition;

export const SPRING_BOUNCE_ONE = {
  type: "spring",
  duration: 0.6,
  bounce: 0.45,
} as Transition;

export const SPRING_SMOOTH_TWO = {
  type: "spring",
  stiffness: 300,
  damping: 30,
} as Transition;

export const SPRING_SMOOTH_SLIDE = {
  type: "spring",
  stiffness: 200,
  damping: 30,
  mass: 1,
} as Transition;

export const SPRING_CONTENT_ENTRY = {
  type: "spring",
  stiffness: 180,
  damping: 24,
  mass: 1,
} as Transition;

