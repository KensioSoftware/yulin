import type {
  SimSesCloudWatchDimension,
  SimSesDimensionValueSource,
} from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import type { SimSesCloudWatchDestination } from "./event-destination.command.js";

/**
 * What a dimension can be called. The colon is for the tags SES adds itself,
 * such as `ses:configuration-set`.
 */
const namePattern = /^[\w:-]{1,255}$/u;
const defaultValuePattern = /^[\w@.-]{1,255}$/u;
const valueSources: ReadonlySet<string> = new Set<SimSesDimensionValueSource>([
  "MESSAGE_TAG",
  "EMAIL_HEADER",
  "LINK_TAG",
]);

/**
 * Read the dimensions a CloudWatch destination publishes its metrics under.
 *
 * https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_CloudWatchDimensionConfiguration.html
 */
export function readSimSesCloudWatchDimensions(
  destination: SimSesCloudWatchDestination,
): readonly SimSesCloudWatchDimension[] {
  const configurations = destination.DimensionConfigurations ?? [];

  if (configurations.length === 0) {
    throw new SimSesBadRequestException(
      "A CloudWatch destination needs at least one dimension configuration.",
    );
  }

  return configurations.map((configuration) => {
    const name = configuration.DimensionName ?? "";

    if (!namePattern.test(name)) {
      throw invalid("dimension name", name);
    }

    const valueSource = configuration.DimensionValueSource ?? "";

    if (!isValueSource(valueSource)) {
      throw invalid("dimension value source", valueSource);
    }

    const defaultValue = configuration.DefaultDimensionValue ?? "";

    if (!defaultValuePattern.test(defaultValue)) {
      throw invalid("default dimension value", defaultValue);
    }

    return { name, valueSource, defaultValue };
  });
}

function isValueSource(value: string): value is SimSesDimensionValueSource {
  return valueSources.has(value);
}

function invalid(part: string, value: string): SimSesBadRequestException {
  return new SimSesBadRequestException(`Invalid ${part} <${value}>.`);
}
