import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

/** A connected WebSocket, as much of the `ws` package's as serving needs. */
export interface SimWsSocket {
  on(event: "error", listener: () => void): unknown;
  on(
    event: "message",
    listener: (data: Buffer, isBinary: boolean) => void,
  ): unknown;
  on(event: "close", listener: (code: number, reason: Buffer) => void): unknown;
  send(message: string): void;
  close(code: number, reason: string): void;
}

/** What one upgrade request is answered with. */
export interface SimWsServerOptions {
  readonly noServer: true;
  readonly clientTracking: false;

  /**
   * Called with a request `ws` has found to be a valid opening handshake.
   * `ws` finishes the upgrade during the call to `accept`.
   */
  readonly verifyClient: (
    info: unknown,
    accept: (accepted: true) => void,
  ) => void;

  /** The subprotocol to answer with, or false to name none. */
  readonly handleProtocols: () => string | false;
}

interface SimWsServer {
  handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    opened: (socket: SimWsSocket) => void,
  ): void;
}

/** The one thing the local server needs out of `ws`. */
export interface SimWsModule {
  readonly WebSocketServer: new (options: SimWsServerOptions) => SimWsServer;
}

/**
 * The package name, held as a variable. Written into the `import()`, it would
 * make building this repository turn an optional dependency into a required
 * one.
 */
const webSocketPackage = "ws";

/**
 * A WebSocket connection to the local server in a project without `ws`.
 */
export class SimWsPackageMissing extends Error {
  public override readonly name = "SimWsPackageMissing";

  constructor(cause: unknown) {
    super(
      "Serving a simulated WebSocket API on localhost needs the ws package. " +
        "Add ws to your project as a dev dependency.",
      { cause },
    );
  }
}

/**
 * The WebSocket protocol implementation, loaded for the first client that asks
 * for an upgrade.
 *
 * `ws` is an optional peer dependency. A project serving HTTP alone never
 * installs it.
 *
 * The package name is a parameter for a test to ask for one that is not
 * installed.
 */
export async function simWsModule(
  packageName: string = webSocketPackage,
): Promise<SimWsModule> {
  try {
    return (await import(packageName)) as SimWsModule;
  } catch (error) {
    throw new SimWsPackageMissing(error);
  }
}
