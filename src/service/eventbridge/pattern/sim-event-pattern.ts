import { isRecord } from "../../../util/type-guard/record.js";
import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimEventBridgeEnvelope } from "../event/sim-event-bridge-event.js";
import { eventPathsLeadingTo, SimEventFields } from "./sim-event-fields.js";
import type { SimEventPatternCombination } from "./sim-event-pattern-combination.js";
import type { SimEventPatternExpansion } from "./sim-event-pattern-expansion.js";
import { SimEventPatternNode } from "./sim-event-pattern-node.js";
import { eventPatternRefusal } from "./sim-event-pattern-refusals.js";

/**
 * The longest event pattern real EventBridge takes.
 */
const maximumPatternLength = 4096;

/**
 * The most combinations real EventBridge lets a pattern's `$or` lists make.
 */
const maximumCombinations = 1000;

/**
 * One rule's event pattern.
 *
 * A pattern has the same shape as the events it matches: a key in the pattern
 * names a field of the event, and a nested object in the pattern is a pattern
 * for the nested object in the event. Every key has to match, so a pattern
 * with more keys matches fewer events.
 *
 * The string it was written as is kept, because DescribeRule reports the
 * pattern back and a caller comparing it against what they sent should see
 * what they sent rather than a re-serialised version of it.
 */
export class SimEventPattern {
  public readonly source: string;

  private readonly combinations: readonly SimEventPatternCombination[];
  private readonly wantedPaths: ReadonlySet<string>;

  private constructor(source: string, expansion: SimEventPatternExpansion) {
    this.source = source;
    this.combinations = expansion.combinations();
    this.wantedPaths = eventPathsLeadingTo(
      this.combinations.flatMap(({ fieldPaths }) => fieldPaths),
    );
  }

  /**
   * Read a pattern from the JSON a request carries.
   */
  static of(source: string): SimEventPattern {
    if (source.length > maximumPatternLength) {
      throw eventPatternRefusal(
        `an event pattern is at most ${String(maximumPatternLength)} ` +
          `characters, and this one is ${String(source.length)}`,
      );
    }

    const expansion = SimEventPatternNode.of(this.parse(source)).expansion();

    if (expansion.count > maximumCombinations) {
      throw eventPatternRefusal(
        `the $or lists of an event pattern make at most ${String(maximumCombinations)} combinations, and these make ${String(expansion.count)}`,
      );
    }

    return new this(source, expansion);
  }

  /**
   * Read the pattern JSON, refusing anything that is not a JSON object.
   */
  private static parse(source: string): Record<string, JSONValue> {
    let parsed: unknown;

    try {
      parsed = JSON.parse(source);
    } catch {
      throw eventPatternRefusal("the event pattern is not valid JSON");
    }

    if (!isRecord(parsed)) {
      throw eventPatternRefusal(
        "an event pattern is a JSON object, shaped like the events it matches",
      );
    }

    return parsed as Record<string, JSONValue>;
  }

  /**
   * Whether an event matches this pattern.
   *
   * An event a bus received arrives as its envelope, and one a caller handed
   * to TestEventPattern arrives as the object their JSON parsed to. Both are
   * read the same way.
   */
  matches(event: SimEventBridgeEnvelope | Record<string, unknown>): boolean {
    const fields = new SimEventFields(event, this.wantedPaths);

    return this.combinations.some((combination) => combination.matches(fields));
  }
}
