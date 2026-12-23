export const GATEWAY = {
  url: 'wss://gateway.discord.gg',
  /** Waits between tries grow from the first to the longest. */
  firstWaitMs: 1000,
  longestWaitMs: 5 * 60_000,
  helloMs: 20_000,
  /** Only a connection that lasted this long makes the next wait short again. */
  steadyMs: 60_000,
};
/** Discord does not want another try: wrong token, wrong intents and the like. */
const FATAL = new Set([4004, 4010, 4011, 4012, 4013, 4014]);
const SESSION_GONE = new Set([4007, 4009]);
const OP = { event: 0, heartbeat: 1, identify: 2, resume: 6, reconnect: 7, invalidSession: 9, hello: 10, heartbeatAck: 11 };

interface Packet {
  op: number;
  d: any;
  s?: number | null;
  t?: string | null;
}

interface GatewayOptions {
  token: string;
  intents: number;
  /** Discord takes the token away after 1000 new sessions in a day, so each one is asked for first. */
  mayIdentify: () => Promise<boolean>;
  onEvent: (type: string, data: any) => void;
  onFatal: () => void;
}

/** Listens to what happens in the bot's Discord servers, and comes back by itself when the connection drops. */
export class Gateway {
  private ws: WebSocket | null = null;
  private session: { id: string; url: string } | null = null;
  private seq: number | null = null;
  private tries = 0;
  private readyAt = 0;
  private isAcked = true;
  private isClosed = false;
  /** The next heartbeat, the wait for hello or the wait before the next try. */
  private timer?: NodeJS.Timeout;

  constructor(private options: GatewayOptions) {}

  open(): void {
    const ws = new WebSocket(`${this.session?.url ?? GATEWAY.url}/?v=10&encoding=json`);
    this.ws = ws;
    this.isAcked = true;
    this.timer = setTimeout(() => this.drop(), GATEWAY.helloMs);
    ws.onmessage = ({ data }) => {
      if (this.ws !== ws) return;
      try {
        this.receive(JSON.parse(String(data)));
      } catch (err) {
        console.error('[discord] event not handled:', (err as Error).message);
      }
    };
    ws.onclose = ({ code }) => this.ws === ws && this.drop(code);
    ws.onerror = () => this.ws === ws && this.drop();
  }

  close(): void {
    this.isClosed = true;
    clearTimeout(this.timer);
    this.ws?.close(1000);
    this.ws = null;
  }

  private send(op: number, d: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ op, d }));
  }

  private receive({ op, d, s, t }: Packet): void {
    if (typeof s === 'number') this.seq = s;
    if (op === OP.hello) {
      this.beatIn(d.heartbeat_interval * Math.random(), d.heartbeat_interval);
      if (this.session) this.send(OP.resume, { token: this.options.token, session_id: this.session.id, seq: this.seq });
      else void this.identify();
    } else if (op === OP.heartbeat) this.send(OP.heartbeat, this.seq);
    else if (op === OP.heartbeatAck) this.isAcked = true;
    else if (op === OP.reconnect) this.drop();
    else if (op === OP.invalidSession) {
      if (!d) this.session = null;
      this.drop();
    } else if (op === OP.event) {
      if (t === 'READY') this.session = { id: d.session_id, url: d.resume_gateway_url };
      if (t === 'READY' || t === 'RESUMED') this.readyAt = Date.now();
      this.options.onEvent(t!, d);
    }
  }

  private beatIn(ms: number, everyMs: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!this.isAcked) return this.drop();
      this.isAcked = false;
      this.send(OP.heartbeat, this.seq);
      this.beatIn(everyMs, everyMs);
    }, ms);
  }

  private async identify(): Promise<void> {
    const ws = this.ws;
    const isAllowed = await this.options.mayIdentify().catch(() => false);
    if (this.ws !== ws || this.isClosed) return;
    if (!isAllowed) {
      this.tries = 20; // the longest wait
      return this.drop();
    }
    this.seq = null;
    const { token, intents } = this.options;
    this.send(OP.identify, { token, intents, properties: { os: process.platform, browser: 'kammelhom', device: 'kammelhom' } });
  }

  /** Leaves this connection and plans the next one. */
  private drop(code?: number): void {
    const ws = this.ws;
    this.ws = null;
    clearTimeout(this.timer);
    if (this.isClosed) return;
    ws?.close(4000); // 1000 would end the session, and with it the chance to resume
    if (code && FATAL.has(code)) {
      this.isClosed = true;
      console.error(`[discord] connection refused for good (${code}), the greeter is off until the next start`);
      return this.options.onFatal();
    }
    if (this.readyAt && Date.now() - this.readyAt > GATEWAY.steadyMs) this.tries = 0;
    this.readyAt = 0;
    if ((code && SESSION_GONE.has(code)) || this.tries >= 6) this.session = null;
    const wait = Math.min(GATEWAY.longestWaitMs, GATEWAY.firstWaitMs * 2 ** this.tries++) * (0.5 + Math.random() / 2);
    if (this.tries === 5) console.warn('[discord] connection keeps dropping, trying again more slowly');
    this.timer = setTimeout(() => this.open(), wait);
  }
}
