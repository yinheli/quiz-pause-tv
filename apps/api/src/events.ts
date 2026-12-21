import { RedisClient } from "bun";

const CHANNEL = "quizpause:tv-events";

export interface TvEventHub {
  publish(deviceId: string, reason: string): void;
  subscribe(deviceId: string, listener: () => void): () => void;
  close(): void;
}

class LocalTvEventHub implements TvEventHub {
  private readonly listeners = new Map<string, Set<() => void>>();

  publish(deviceId: string, _reason: string): void {
    this.notifyLocal(deviceId);
  }

  subscribe(deviceId: string, listener: () => void): () => void {
    let set = this.listeners.get(deviceId);
    if (!set) {
      set = new Set();
      this.listeners.set(deviceId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) this.listeners.delete(deviceId);
    };
  }

  close(): void {
    this.listeners.clear();
  }

  protected notifyLocal(deviceId: string): void {
    const set = this.listeners.get(deviceId);
    if (!set) return;
    for (const listener of set) {
      try {
        listener();
      } catch {
        // One stale SSE listener must not block other subscribers.
      }
    }
  }
}

class ValkeyTvEventHub extends LocalTvEventHub {
  private readonly origin = crypto.randomUUID();
  private readonly publisher: RedisClient;
  private readonly subscriber: RedisClient;
  private closed = false;

  constructor(url: string) {
    super();
    let publisher: RedisClient | null = null;
    try {
      publisher = new RedisClient(url);
      this.publisher = publisher;
      this.subscriber = new RedisClient(url);
    } catch (error) {
      try {
        publisher?.close();
      } catch {
        // Ignore cleanup failures for an invalid client configuration.
      }
      throw error;
    }
    this.start().catch((error: unknown) => {
      console.warn(
        `[events] Valkey unavailable at ${url}; falling back to local TV wakeups: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  private async start(): Promise<void> {
    await this.publisher.connect();
    await this.subscriber.connect();
    await this.subscriber.subscribe(CHANNEL, (message: unknown) => {
      if (this.closed) return;
      try {
        const text =
          typeof message === "string"
            ? message
            : Buffer.isBuffer(message)
              ? message.toString("utf8")
              : String(message);
        const payload = JSON.parse(text) as { deviceId?: unknown; origin?: unknown };
        if (
          typeof payload.deviceId === "string" &&
          (typeof payload.origin !== "string" || payload.origin !== this.origin)
        ) {
          this.notifyLocal(payload.deviceId);
        }
      } catch {
        // Ignore malformed pub/sub messages.
      }
    });
  }

  override publish(deviceId: string, reason: string): void {
    this.notifyLocal(deviceId);
    if (this.closed) return;
    const payload = JSON.stringify({ deviceId, reason, origin: this.origin });
    const warn = (error: unknown) => {
      console.warn(
        `[events] Valkey publish failed; local wakeup already sent: ${error instanceof Error ? error.message : String(error)}`,
      );
    };
    try {
      void this.publisher.publish(CHANNEL, payload).catch(warn);
    } catch (error) {
      warn(error);
    }
  }

  override close(): void {
    this.closed = true;
    super.close();
    try {
      this.publisher.close();
    } catch {
      // Ignore close failures during shutdown.
    }
    try {
      this.subscriber.close();
    } catch {
      // Ignore close failures during shutdown.
    }
  }
}

export function createEventHub(url = process.env.VALKEY_URL?.trim()): TvEventHub {
  if (!url) return new LocalTvEventHub();
  try {
    return new ValkeyTvEventHub(url);
  } catch (error) {
    console.warn(
      `[events] Invalid Valkey configuration; falling back to local TV wakeups: ${error instanceof Error ? error.message : String(error)}`,
    );
    return new LocalTvEventHub();
  }
}
