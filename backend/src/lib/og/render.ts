import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { prismaQuery } from '../prisma.ts';
import { latestSnapshot } from '../walls/snapshot.ts';

export const CARD_W = 1200;
export const CARD_H = 630;

// Midnight emerald, matching the website (web/src/styles.css).
const C = {
  bg: '#071D16',
  panel: '#0E3B2E',
  line: '#174D38',
  text: '#F1FBF6',
  muted: '#9CC2B1',
  dim: '#6E9584',
  red: '#EF7B5F', // coral: underwater supply
  green: '#5EBE97', // mint: in profit
  you: '#FFD27A', // sun: the viewer's own position
  wallBand: 'rgba(239, 123, 95, 0.14)',
};

