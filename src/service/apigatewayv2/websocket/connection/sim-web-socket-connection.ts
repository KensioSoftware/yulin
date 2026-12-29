import { randomBytes } from "node:crypto";

import type { BackgroundTask } from "../../../../util/background/background.js";
import type { SimHttpApiStage } from "../../api/stage/sim-http-api-stage.js";
import type { SimWebSocketAuthorizerContext } from "../serve/sim-web-socket-event.type.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import type {
  SimWebSocketClient,
  SimWebSocketClose,
} from "./sim-web-socket-client.type.js";
import { SimWebSocketConnectionLimits } from "./sim-web-socket-connection-limits.js";

/**
 * Make an id in the shape AWS gives connections, messages and extended
 * request ids, such as `BFaT_fALIAMCKug=`.
 */
export function makeSimWebSocketId(): string {
  return `${randomBytes(11).toString("base64url")}=`;
}

/**
 * What authorizing a client adds to every event of its connection.
 */
export interface SimWebSocketAdmission {
  /** What a Lambda authorizer said about the client. */
  readonly authorizer?: Readonly<SimWebSocketAuthorizerContext>;
  /** The members of `requestContext.identity` that name an IAM caller. */
  readonly identity?: Readonly<Record<string, string>>;
}

interface SimWebSocketConnectionProperties {
  readonly api: SimWebSocketApi;
  readonly stage: SimHttpApiStage;
  /** The hostname the client connected to. */
  readonly domainName: string;
  readonly client: SimWebSocketClient;
  readonly connectedAt: Date;
  readonly sourceIp: string;
  readonly userAgent: string | undefined;
}

/**
 * One client's connection to a stage of a simulated WebSocket API.
 *
 * The API's connection store holds it from when `$connect` succeeds until it
 * closes. A connection that `$connect` refused never enters the store.
 */
export class SimWebSocketConnection {
  public readonly connectionId = makeSimWebSocketId();
  public readonly api: SimWebSocketApi;
  public readonly stage: SimHttpApiStage;
  public readonly domainName: string;
  public readonly connectedAt: Date;
  public readonly sourceIp: string;
  public readonly userAgent: string | undefined;

  readonly #client: SimWebSocketClient;
  #lastActiveAt: Date;
  #admission: SimWebSocketAdmission = {};
  #limits: SimWebSocketConnectionLimits | undefined;

  constructor(properties: SimWebSocketConnectionProperties) {
    this.api = properties.api;
    this.stage = properties.stage;
    this.domainName = properties.domainName;
    this.connectedAt = properties.connectedAt;
    this.sourceIp = properties.sourceIp;
    this.userAgent = properties.userAgent;
    this.#client = properties.client;
    this.#lastActiveAt = properties.connectedAt;
  }

  /**
   * Whether the client can still send and be sent to.
   */
  get isOpen(): boolean {
    return this.api.connections.find(this.connectionId) === this;
  }

  /**
   * When a message last went over the connection, in either direction. A
   * connection that has carried none was last active when it opened.
   */
  get lastActiveAt(): Date {
    return this.#lastActiveAt;
  }

  /**
   * Record that a message went over the connection.
   */
  active(): void {
    this.#lastActiveAt = this.api.scheduler.now();
  }

  /**
   * What the `$connect` route's authorization said about the client. AWS
   * authorizes a connection once, and this lasts as long as the connection.
   */
  get admission(): SimWebSocketAdmission {
    return this.#admission;
  }

  /**
   * Record that the `$connect` route's authorization admitted the client.
   */
  admit(admission: SimWebSocketAdmission): void {
    this.#admission = admission;
  }

  /**
   * Accept the connection, and have it expire at the limits API Gateway puts
   * on one.
   */
  open(expire: BackgroundTask): void {
    this.api.connections.add(this);
    this.#limits = new SimWebSocketConnectionLimits({
      connection: this,
      scheduler: this.api.scheduler,
      expire,
    });
    this.#limits.start();
  }

  /**
   * Send a message to the client. A client that has gone receives nothing.
   */
  post(message: string): void {
    if (!this.isOpen) {
      return;
    }

    this.active();
    this.#client.receive(message);
  }

  /**
   * Close the connection and tell the client. Answers false for a connection
   * that had already closed.
   */
  close(close: SimWebSocketClose): boolean {
    if (!this.api.connections.remove(this.connectionId)) {
      return false;
    }

    this.#limits?.stop();
    this.#client.closed(close);

    return true;
  }
}
