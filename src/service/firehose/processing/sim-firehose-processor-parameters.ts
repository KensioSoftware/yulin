import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";
import type { SimFirehoseProcessor } from "./sim-firehose-processing.command.js";

/**
 * The range Firehose takes a numeric processor parameter in, and what it uses
 * when a request leaves the parameter out.
 */
interface SimFirehoseParameterBounds {
  readonly fallback: number;
  readonly minimum: number;
  readonly maximum: number;
}

/**
 * The parameters of one processor, by name.
 *
 * Every value is a string on the wire, including the numbers.
 */
export class SimFirehoseProcessorParameters {
  readonly #type: string;
  readonly #values: ReadonlyMap<string, string>;

  constructor(processor: SimFirehoseProcessor) {
    this.#type = processor.Type ?? "";
    this.#values = new Map(
      (processor.Parameters ?? []).map((parameter) => [
        parameter.ParameterName ?? "",
        parameter.ParameterValue ?? "",
      ]),
    );
  }

  /**
   * A parameter's value, where the processor carries it.
   */
  text(name: string): string | undefined {
    return this.#values.get(name);
  }

  /**
   * A parameter read as a number, refusing one outside what Firehose takes.
   */
  number(name: string, bounds: SimFirehoseParameterBounds): number {
    const text = this.text(name);

    if (text === undefined) {
      return bounds.fallback;
    }

    const value = text.trim() === "" ? NaN : Number(text);

    if (!(value >= bounds.minimum && value <= bounds.maximum)) {
      throw new SimFirehoseInvalidArgumentException(
        `The ${this.#type} processor's ${name} must be between ${String(bounds.minimum)} and ${String(bounds.maximum)}, and is ${text}`,
      );
    }

    return value;
  }
}
