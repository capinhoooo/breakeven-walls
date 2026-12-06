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

