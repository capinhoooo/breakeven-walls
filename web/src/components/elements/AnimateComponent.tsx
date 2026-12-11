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

