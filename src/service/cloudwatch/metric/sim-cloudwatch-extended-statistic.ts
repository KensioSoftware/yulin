import { SimCloudWatchInvalidParameterValueException } from "../error/sim-cloudwatch.error.js";
import { simCloudWatchSampleReaders } from "./sim-cloudwatch-sample-readers.js";
import {
  type SimCloudWatchSampleBounds,
  type SimCloudWatchSampleEdge,
  resolveSimCloudWatchBounds,
} from "./sim-cloudwatch-sample-bounds.js";
import type { SimCloudWatchSample } from "./sim-cloudwatch-samples.js";

/** A single percentage, as in `p99` and `tm90`. */
// Each repetition consumes characters no other can, so matching is linear.
// oxlint-disable-next-line security/detect-unsafe-regex
const singlePattern = /^(p|tm|tc|ts|wm)(\d{1,3}(?:\.\d{1,10})?)$/;

/** A pair of bounds, either of which may be left open, as in `TM(10%:90%)`. */
const rangePattern = /^(TM|TC|TS|WM|PR)\(([\d.]*)(%?):([\d.]*)(%?)\)$/;

/** The interquartile mean, which is `TM(25%:75%)` under another name. */
const interquartileMean = "IQM";

/**
 * An extended statistic, as something that reads a period's individual values.
 */
export interface SimCloudWatchExtendedStatistic {
  readonly name: string;

  /**
   * The statistic over some values, or undefined when no value is in range.
   */
  readonly read: (
    samples: readonly SimCloudWatchSample[],
  ) => number | undefined;
}

/**
 * Read an extended statistic by name, refusing one CloudWatch does not offer.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Statistics-definitions.html
 */
export function requiredSimCloudWatchExtendedStatistic(
  name: string,
): SimCloudWatchExtendedStatistic {
  const parsed = parse(name === interquartileMean ? "TM(25%:75%)" : name);

  if (parsed === undefined) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The value ${name} is not an extended statistic. It must be a ` +
        `percentile such as p99, IQM, or one of TM, TC, TS, WM and PR.`,
    );
  }

  const { form, bounds } = parsed;
  // oxlint-disable-next-line security/detect-object-injection
  const reader = simCloudWatchSampleReaders[form];

  return {
    name,
    read: (samples) =>
      reader(samples, resolveSimCloudWatchBounds(samples, bounds)),
  };
}

interface ParsedStatistic {
  readonly form: keyof typeof simCloudWatchSampleReaders;
  readonly bounds: SimCloudWatchSampleBounds;
}

function parse(name: string): ParsedStatistic | undefined {
  const [, single, percentage] = singlePattern.exec(name) ?? [];

  if (single !== undefined && percentage !== undefined) {
    const upper = edge(percentage, "%");

    return upper === undefined
      ? undefined
      : { form: formFor(single), bounds: { lower: undefined, upper } };
  }

  return parseRange(name);
}

function parseRange(name: string): ParsedStatistic | undefined {
  const [, form, from = "", fromUnit = "", to = "", toUnit = ""] =
    rangePattern.exec(name) ?? [];
  const lower = edge(from, fromUnit);
  const upper = edge(to, toUnit);
  const isUnread =
    (from !== "" && lower === undefined) || (to !== "" && upper === undefined);
  const isOpen = lower === undefined && upper === undefined;
  const mixesUnits = from !== "" && to !== "" && fromUnit !== toUnit;

  // A percentile rank counts values against fixed thresholds only.
  const ranksPercentages = form === "PR" && `${fromUnit}${toUnit}` !== "";

  return form === undefined ||
    isUnread ||
    isOpen ||
    mixesUnits ||
    ranksPercentages
    ? undefined
    : { form: formFor(form), bounds: { lower, upper } };
}

function formFor(prefix: string): keyof typeof simCloudWatchSampleReaders {
  return prefix.toLowerCase() as keyof typeof simCloudWatchSampleReaders;
}

/**
 * One edge of a range, or undefined where it was left open or is no number.
 */
function edge(text: string, unit: string): SimCloudWatchSampleEdge | undefined {
  const value = text === "" ? NaN : Number(text);
  const isPercentage = unit === "%";

  return Number.isNaN(value) || (isPercentage && value > 100)
    ? undefined
    : { value, isPercentage };
}
