import type { SimWafBlockedResponse } from "../evaluate/sim-waf-blocked-response.js";
import type { SimWafInspectedRequest } from "../evaluate/sim-waf-inspected-request.js";
import {
  simWafInterpolatedHeaders,
  simWafInterpolatedResponse,
} from "../evaluate/sim-waf-label-interpolation.js";
import { invalidSimWafRule } from "../statement/sim-waf-rule-refusals.js";
import {
  refuseUnsimulatedSimWafAction,
  simWafBlockedResponse,
} from "./sim-waf-action-input.js";
import type {
  SimWafActionInput,
  SimWafActionKind,
  SimWafHandledActionInput,
} from "./sim-waf-action.type.js";
import { simWafInsertedHeaders } from "./sim-waf-custom-response.js";
import type {
  SimWafCustomResponseBodies,
  SimWafHeader,
} from "./sim-waf-custom-response.type.js";

interface SimWafActionProperties {
  readonly kind: SimWafActionKind;
  readonly insertHeaders: readonly SimWafHeader[];
  readonly blocked: SimWafBlockedResponse | undefined;
  readonly isResolved?: boolean | undefined;
}

/**
 * One resolved action, ready to apply to a request.
 *
 * `Count` is the odd one: it records that the rule matched and lets evaluation
 * carry on to the next rule, so it is the one action that does not decide
 * anything. `isTerminating` is what the evaluation loop reads.
 */
export class SimWafAction {
  public readonly kind: SimWafActionKind;
  public readonly insertHeaders: readonly SimWafHeader[];
  public readonly blocked: SimWafBlockedResponse | undefined;

  readonly #isResolved: boolean;

  private constructor(properties: SimWafActionProperties) {
    this.kind = properties.kind;
    this.insertHeaders = properties.insertHeaders;
    this.blocked = properties.blocked;
    this.#isResolved = properties.isResolved ?? false;
  }

  /**
   * Read the action a rule or a web ACL default named.
   */
  static read(
    action: SimWafActionInput | undefined,
    ruleName: string,
    bodies: SimWafCustomResponseBodies,
  ): SimWafAction {
    refuseUnsimulatedSimWafAction(action, ruleName);

    if (action?.Allow !== undefined) {
      return this.handling("ALLOW", action.Allow);
    }

    if (action?.Count !== undefined) {
      return this.handling("COUNT", action.Count);
    }

    if (action?.Block !== undefined) {
      return new SimWafAction({
        kind: "BLOCK",
        insertHeaders: [],
        blocked: simWafBlockedResponse(action.Block.CustomResponse, bodies),
      });
    }

    invalidSimWafRule(ruleName, "The action names no action to take");
  }

  private static handling(
    kind: SimWafActionKind,
    action: SimWafHandledActionInput,
  ): SimWafAction {
    return new SimWafAction({
      kind,
      insertHeaders: simWafInsertedHeaders(
        action.CustomRequestHandling?.InsertHeaders,
      ),
      blocked: undefined,
    });
  }

  /**
   * The counting a rule group answers a web ACL with, carrying the headers its
   * own rules asked to insert.
   */
  static counted(insertHeaders: readonly SimWafHeader[]): SimWafAction {
    return new SimWafAction({
      kind: "COUNT",
      insertHeaders,
      blocked: undefined,
      isResolved: true,
    });
  }

  /**
   * This action inserting other headers. A rule group answers with the headers
   * of every rule of its own that ran, the deciding one's among them.
   */
  inserting(insertHeaders: readonly SimWafHeader[]): SimWafAction {
    return new SimWafAction({
      kind: this.kind,
      insertHeaders,
      blocked: this.blocked,
      isResolved: this.#isResolved,
    });
  }

  /**
   * This action with the label placeholders in its headers and its response
   * filled in from one request.
   *
   * An action that came out of a rule group was filled in when the rule inside
   * the group matched, and is left as it is.
   */
  resolvedFor(request: SimWafInspectedRequest): SimWafAction {
    if (this.#isResolved) {
      return this;
    }

    return new SimWafAction({
      kind: this.kind,
      insertHeaders: simWafInterpolatedHeaders(this.insertHeaders, request),
      blocked:
        this.blocked && simWafInterpolatedResponse(this.blocked, request),
      isResolved: true,
    });
  }

  /**
   * Whether this action decides the request rather than noting it and moving
   * on.
   */
  get isTerminating(): boolean {
    return this.kind !== "COUNT";
  }
}
