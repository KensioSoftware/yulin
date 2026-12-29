import type {
  BackgroundScheduler,
  BackgroundTask,
} from "../../../../util/background/background.js";
import type { SimWebSocketConnection } from "./sim-web-socket-connection.js";

const minuteMs = 60_000;
const idleTimeoutMs = 10 * minuteMs;
const maximumDurationMs = 120 * minuteMs;

interface SimWebSocketConnectionLimitsProperties {
  readonly connection: SimWebSocketConnection;
  readonly scheduler: BackgroundScheduler;
  /** Close a connection that has reached a limit. */
  readonly expire: BackgroundTask;
}

/**
 * How long API Gateway keeps one connection open.
 *
 * A connection closes after 10 minutes with no message in either direction,
 * and after 2 hours whatever it has carried. Both are quotas AWS does not
 * raise.
 *
 * One task waits on the simulation's clock for the nearer limit. It looks at
 * the connection when it runs, and waits again if a message has moved the idle
 * limit on.
 */
export class SimWebSocketConnectionLimits {
  readonly #connection: SimWebSocketConnection;
  readonly #scheduler: BackgroundScheduler;
  readonly #expire: BackgroundTask;
  readonly #check = async (): Promise<void> => {
    if (this.#deadline > this.#scheduler.now()) {
      this.start();

      return;
    }

    await this.#expire();
  };

  constructor(properties: SimWebSocketConnectionLimitsProperties) {
    this.#connection = properties.connection;
    this.#scheduler = properties.scheduler;
    this.#expire = properties.expire;
  }

  /** Wait for the nearer limit. */
  start(): void {
    this.#scheduler.scheduleAt(this.#deadline, this.#check);
  }

  /** Stop waiting, for a connection that has closed. */
  stop(): void {
    this.#scheduler.cancelScheduled(this.#check);
  }

  get #deadline(): Date {
    const { connectedAt, lastActiveAt } = this.#connection;

    return new Date(
      Math.min(
        lastActiveAt.getTime() + idleTimeoutMs,
        connectedAt.getTime() + maximumDurationMs,
      ),
    );
  }
}
