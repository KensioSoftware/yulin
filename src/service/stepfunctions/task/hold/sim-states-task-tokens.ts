import { randomBytes } from "node:crypto";

import type { SimStatesTaskHold } from "./sim-states-task-hold.js";

/**
 * One task token that was handed out, and the attempt it answers for.
 */
export interface SimStatesTaskTokenEntry {
  readonly hold: SimStatesTaskHold;

  /**
   * The state machine the token belongs to, which is the resource a caller
   * sending it back is authorized against.
   */
  readonly stateMachineArn: string;
}

const tokenBytes = 192;

/**
 * The task tokens one simulated Step Functions has handed out.
 *
 * A token is kept after its attempt has closed. Sending one back late is
 * refused as timed out, and a token nothing here handed out is refused as
 * invalid.
 */
export class SimStatesTaskTokens {
  readonly #entries = new Map<string, SimStatesTaskTokenEntry>();

  /**
   * Hand out a token for one attempt.
   */
  issue(entry: SimStatesTaskTokenEntry): string {
    const token = randomBytes(tokenBytes).toString("base64");

    this.#entries.set(token, entry);

    return token;
  }

  find(token: string): SimStatesTaskTokenEntry | undefined {
    return this.#entries.get(token);
  }
}
