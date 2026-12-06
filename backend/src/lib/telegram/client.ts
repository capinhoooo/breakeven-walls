import { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } from '../../config/main-config.ts';
import { sleep } from '../../utils/miscUtils.ts';

// Docs: https://core.telegram.org/bots/api (sendMessage, sendPhoto, HTML style, ResponseParameters).
export const MAX_TEXT = 4096; // sendMessage text, characters after entities parsing
export const MAX_CAPTION = 1024; // sendPhoto caption, characters after entities parsing
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
// Longer flood waits are surfaced as errors instead of stalling the worker.
const MAX_RETRY_AFTER_SEC = 120;

export class TelegramError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfter: number | null = null
  ) {
    super(message);
  }
}

/** HTML parse mode: every <, > and & outside a tag must be an entity; " is escaped for attributes. */
export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Length Telegram counts after entities parsing: tags removed, the four supported named entities decoded. */
export const visibleLength = (html: string): number =>
  [...html.replace(/<[^>]*>/g, '').replace(/&(lt|gt|amp|quot);/g, '_')].length;

export const telegramConfigured = (): boolean => !!TELEGRAM_BOT_TOKEN && !!TELEGRAM_CHAT_ID;

// The only place the token is turned into a URL; neither ever leaves this function.
async function call(method: 'sendMessage' | 'sendPhoto', body: () => FormData): Promise<number> {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) throw new TelegramError('Telegram is not configured', 0);
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`;

  for (let attempt = 1; attempt <= 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', body: body(), signal: AbortSignal.timeout(30_000) });
    } catch (err) {
      // Network errors can echo the request URL, so only the error name is kept.
      throw new TelegramError(`Telegram ${method} network error: ${err instanceof Error ? err.name : 'unknown'}`, 0);
    }
    let json: { ok?: boolean; result?: { message_id?: unknown }; description?: string; parameters?: { retry_after?: number } };
    try {
      json = (await res.json()) as typeof json;
    } catch {
      throw new TelegramError(`Telegram ${method} returned non-JSON (HTTP ${res.status})`, res.status);
    }
    if (json.ok && typeof json.result?.message_id === 'number') return json.result.message_id;

    const retryAfter = json.parameters?.retry_after ?? null;
    const desc = String(json.description ?? 'no description').slice(0, 300);
    if (res.status === 429 && attempt === 1 && retryAfter !== null && retryAfter <= MAX_RETRY_AFTER_SEC) {
      console.warn(JSON.stringify({ level: 'warn', msg: 'telegram: flood control, retrying once', method, retryAfter }));
      await sleep(retryAfter * 1000);
      continue;
    }
    throw new TelegramError(`Telegram ${method} failed (HTTP ${res.status}): ${desc}`, res.status, retryAfter);
  }
  throw new TelegramError(`Telegram ${method} still rate limited after retry`, 429);
}

/** Sends an HTML message to the configured chat. Returns the message_id. */
export function sendMessage(html: string): Promise<number> {
  const n = visibleLength(html);
  if (n < 1 || n > MAX_TEXT) return Promise.reject(new TelegramError(`Message length ${n} outside 1..${MAX_TEXT}`, 0));
  return call('sendMessage', () => {
    const f = new FormData();
    f.append('chat_id', TELEGRAM_CHAT_ID!);
    f.append('text', html);
    f.append('parse_mode', 'HTML');
    return f;
  });
}

/** Uploads a PNG with an HTML caption to the configured chat. Returns the message_id. */
export function sendPhoto(png: Uint8Array, caption: string): Promise<number> {
  const n = visibleLength(caption);
  if (n > MAX_CAPTION) return Promise.reject(new TelegramError(`Caption length ${n} exceeds ${MAX_CAPTION}`, 0));
  if (!png.byteLength || png.byteLength > MAX_PHOTO_BYTES) return Promise.reject(new TelegramError(`Photo size ${png.byteLength} B outside limits`, 0));
  const blob = new Blob([new Uint8Array(png)], { type: 'image/png' });
  return call('sendPhoto', () => {
    const f = new FormData();
    f.append('chat_id', TELEGRAM_CHAT_ID!);
    f.append('photo', blob, 'walls.png');
    f.append('caption', caption);
    f.append('parse_mode', 'HTML');
    return f;
  });
}
