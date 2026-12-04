import { COINGECKO_API_KEY } from '../../config/main-config.ts';

// Docs: https://docs.coingecko.com/websocket/index.md
// Server pings every 10 s and drops the socket after 20 s without a pong; Bun's client pongs automatically.

const WS_URL = 'wss://stream.coingecko.com/v1';
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_CAP_MS = 60_000;
// Two missed server pings plus slack; anything quieter means a half-open socket.
const STALE_AFTER_MS = 45_000;
const WATCHDOG_EVERY_MS = 10_000;
const STOP_TIMEOUT_MS = 3_000;

export type CgStreamMessage = Record<string, unknown>;

export interface CgStreamOptions {
  channel: string;
  /** Sent as a message after the subscription is confirmed. */
  filter?: Record<string, unknown>;
  /** Action for the filter message: set_filter (G4) or set_pools / set_tokens (G1 to G3, G5). */
  filterAction?: string;
  onMessage: (msg: CgStreamMessage) => void;
  /** Log prefix. */
  label?: string;
}

export class CoinGeckoStream {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = true;
  private lastSeen = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private readonly identifier: string;
  private readonly tag: string;

  constructor(private readonly opts: CgStreamOptions) {
    this.identifier = JSON.stringify({ channel: opts.channel });
    this.tag = `[${opts.label ?? `CgStream:${opts.channel}`}]`;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.watchdog = setInterval(() => this.checkStale(), WATCHDOG_EVERY_MS);
    this.connect();
  }

  /** Unsubscribes and closes; no reconnect afterwards. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.watchdog) clearInterval(this.watchdog);
    this.reconnectTimer = this.watchdog = null;
    const ws = this.ws;
    this.ws = null;
    if (!ws || ws.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, STOP_TIMEOUT_MS);
      ws.addEventListener('close', () => {
        clearTimeout(timer);
        resolve();
      });
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ command: 'unsubscribe', identifier: this.identifier }));
      ws.close(1000, 'client stop');
    });
  }

  private connect(): void {
    if (this.stopped) return;
    let ws: WebSocket;
    try {
      // Header auth keeps the key out of URLs, proxies and logs.
      ws = new WebSocket(WS_URL, { headers: { 'x-cg-pro-api-key': COINGECKO_API_KEY } });
    } catch (err) {
      console.error(`${this.tag} connect failed: ${(err as Error).message}`);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    this.lastSeen = Date.now();

    const touch = (): void => {
      this.lastSeen = Date.now();
    };
    // Bun-specific event; protocol pings count as liveness on quiet channels.
    (ws as unknown as EventTarget).addEventListener('ping', touch);

    ws.addEventListener('open', () => {
      touch();
      ws.send(JSON.stringify({ command: 'subscribe', identifier: this.identifier }));
    });

    ws.addEventListener('message', (ev: MessageEvent) => {
      touch();
      this.handleRaw(ws, ev.data);
    });

    ws.addEventListener('error', () => {
      // Bun's error Event carries no detail; the close event that follows drives reconnect.
      console.error(`${this.tag} socket error`);
    });

    ws.addEventListener('close', (ev: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped) return;
      console.warn(`${this.tag} closed code=${ev.code} reason=${String(ev.reason).slice(0, 120)}`);
      this.scheduleReconnect();
    });
  }

  private handleRaw(ws: WebSocket, data: unknown): void {
    const text = typeof data === 'string' ? data : Buffer.from(data as ArrayBuffer).toString('utf8');
    let msg: unknown;
    try {
      msg = JSON.parse(text);
    } catch {
      console.warn(`${this.tag} non-JSON frame (${text.length} bytes)`);
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    const m = msg as CgStreamMessage;

    if (m.type === 'confirm_subscription') {
      if (this.opts.filter) {
        ws.send(
          JSON.stringify({
            command: 'message',
            identifier: this.identifier,
            data: JSON.stringify({ ...this.opts.filter, action: this.opts.filterAction ?? 'set_filter' }),
          })
        );
      } else {
        this.markReady('subscribed');
      }
      return;
    }
    if (m.type === 'welcome' || m.type === 'ping') return;
    if (typeof m.code === 'number') {
      if (m.code === 2000) this.markReady(String(m.message ?? 'filter set'));
      else if (m.code !== 3000) console.warn(`${this.tag} server code=${m.code} message=${String(m.message ?? '').slice(0, 200)}`);
      return;
    }
    if (typeof m.c !== 'string') return;

    try {
      this.opts.onMessage(m);
    } catch (err) {
      console.error(`${this.tag} onMessage handler threw:`, err);
    }
  }

  // Backoff only resets once the server has accepted the subscription, so auth/plan failures keep backing off.
  private markReady(detail: string): void {
    this.attempt = 0;
    console.log(`${this.tag} ready: ${detail}`);
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** this.attempt);
    // Jitter avoids a thundering herd after a server-wide deploy.
    const delay = Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
    this.attempt++;
    console.log(`${this.tag} reconnecting in ${delay} ms (attempt ${this.attempt})`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private checkStale(): void {
    const ws = this.ws;
    // Also covers a handshake stuck in CONNECTING.
    if (!ws || ws.readyState > WebSocket.OPEN || Date.now() - this.lastSeen < STALE_AFTER_MS) return;
    console.warn(`${this.tag} no traffic for ${STALE_AFTER_MS} ms, forcing reconnect`);
    this.ws = null;
    const term = (ws as unknown as { terminate?: () => void }).terminate;
    if (term) term.call(ws);
    else ws.close();
    this.scheduleReconnect();
  }
}
