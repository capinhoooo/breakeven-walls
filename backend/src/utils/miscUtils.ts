import { customAlphabet } from 'nanoid';

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const alphanumericNanoid = customAlphabet(alphabet, 16);

// custom alphabet, alphanumeric
export const getAlphanumericId = (length: number = 16): string => {
  return alphanumericNanoid(length);
};

export const shortenAddress = (address: string, startLength: number = 6, endLength: number = 4): string => {
  return address.slice(0, startLength) + '...' + address.slice(-endLength);
};

// Upstream token names can carry bidi overrides (seen: U+202E in a pump.fun symbol) and control chars that spoof display.
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f؜​-‏‪-‮⁠-⁩﻿]/g;

/** Third-party display text: strips control, zero-width and bidi characters, trims, caps length; null when empty. */
export const cleanText = (v: unknown, max = 128): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(UNSAFE_TEXT, '').trim().slice(0, max);
  return s.length ? s : null;
};
