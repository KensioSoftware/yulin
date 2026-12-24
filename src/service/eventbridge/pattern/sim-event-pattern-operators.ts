import type { JSONValue } from "../../../util/type-guard/json.js";
import {
  eventPatternAnythingButOperator,
  SimEventAnythingButMatch,
} from "./match/sim-event-anything-but-match.js";
import {
  eventPatternCidrOperator,
  SimEventCidrMatch,
} from "./match/sim-event-cidr-match.js";
import {
  eventPatternExistsOperator,
  SimEventExistsMatch,
} from "./match/sim-event-exists-match.js";
import {
  eventPatternNumericOperator,
  SimEventNumericMatch,
} from "./match/sim-event-numeric-match.js";
import type { SimEventPatternMatch } from "./match/sim-event-pattern-match.js";
import {
  eventPatternStringOperators,
  type SimEventPatternOperatorReader,
} from "./match/sim-event-string-operators.js";
import { eventPatternRefusal } from "./sim-event-pattern-refusals.js";

/**
 * Every operator a condition can be written with.
 */
const operators: ReadonlyMap<string, SimEventPatternOperatorReader> = new Map<
  string,
  SimEventPatternOperatorReader
>([
  ...eventPatternStringOperators,
  [
    eventPatternAnythingButOperator,
    (operand): SimEventPatternMatch => SimEventAnythingButMatch.of(operand),
  ],
  [
    eventPatternNumericOperator,
    (operand): SimEventPatternMatch => SimEventNumericMatch.of(operand),
  ],
  [
    eventPatternExistsOperator,
    (operand): SimEventPatternMatch => SimEventExistsMatch.of(operand),
  ],
  [
    eventPatternCidrOperator,
    (operand): SimEventPatternMatch => SimEventCidrMatch.of(operand),
  ],
]);

/**
 * Read the one operator a condition object is written with.
 *
 * A condition is a single-key object, such as `{"prefix": "us-"}`. Two keys is
 * not a condition real EventBridge has, so it is refused rather than one of
 * them being picked.
 */
export function readPatternCondition(
  condition: Record<string, JSONValue>,
): SimEventPatternMatch {
  const written = Object.entries(condition);
  const [only] = written;

  if (only === undefined || written.length !== 1) {
    throw eventPatternRefusal(
      `a match condition is written with one operator, and this one is ` +
        `written with ${String(written.length)}`,
    );
  }

  const [name, operand] = only;

  const read = operators.get(name);

  if (read === undefined) {
    throw eventPatternRefusal(
      `${name} is not an operator EventBridge event patterns have`,
    );
  }

  return read(operand);
}
