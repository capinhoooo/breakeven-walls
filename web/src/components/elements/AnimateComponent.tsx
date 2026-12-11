import { useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { cnm } from '@/utils/style'

type EntryAnimation =
  | 'fadeIn'
  | 'fadeInUp'
  | 'fadeInDown'
  | 'fadeInLeft'
  | 'fadeInRight'
  | 'scaleIn'
  | 'slideUp'

type ExitAnimation =
  | 'fadeOut'
  | 'fadeOutUp'
  | 'fadeOutDown'
  | 'fadeOutLeft'
  | 'fadeOutRight'
  | 'scaleOut'
  | 'slideDown'

interface AnimateComponentProps {
  /** Entry animation style */
  entry?: EntryAnimation
  /** Exit animation style */
  exit?: ExitAnimation
  /** GSAP easing function */
  ease?: string
  /** Animation duration in milliseconds */
  duration?: number
  /** Animation delay in milliseconds */
  delay?: number
  /** Additional CSS classes */
  className?: string
  /** Child elements to animate */
  children: React.ReactNode
  /** Whether to trigger animation on scroll */
  onScroll?: boolean
  /** Intersection observer threshold (0 to 1) */
  threshold?: number
  /** Intersection observer root margin */
  rootMargin?: string
  /** Whether to reset animation when element leaves viewport */
  resetOnLeave?: boolean
  /** Whether to stagger children animations */
  stagger?: boolean
  /** Stagger delay between children */
  staggerDelay?: number
}

