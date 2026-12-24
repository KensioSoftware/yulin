import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import {
  SimFirehoseInvalidArgumentException,
  SimFirehoseUnsimulatedFeature,
} from "../error/sim-firehose.error.js";
import { SimFirehoseLambdaTransform } from "./sim-firehose-lambda-transform.js";
import type {
  SimFirehoseProcessingConfiguration,
  SimFirehoseProcessor,
} from "./sim-firehose-processing.command.js";
import { SimFirehoseProcessorParameters } from "./sim-firehose-processor-parameters.js";

/**
 * Processors real Firehose runs and this simulation does not, and why.
 *
 * Each changes the records or where they are delivered, so a request naming
 * one is refused. A template naming one deploys without it.
 */
export const simFirehoseUnsimulatedProcessors: ReadonlyMap<string, string> =
  new Map([
    [
      "MetadataExtraction",
      "partition keys are not read out of a record with jq",
    ],
    ["RecordDeAggregation", "aggregated records are not taken apart"],
    ["Decompression", "records are not decompressed"],
    [
      "CloudWatchLogProcessing",
      "messages are not extracted from CloudWatch Logs records",
    ],
  ]);

/**
 * What a destination does to its records before it delivers them.
 *
 * A Lambda function transforms them, and a delimiter goes on the end of each.
 * A configuration that is not enabled does neither.
 */
export class SimFirehoseProcessing {
  public readonly transform: SimFirehoseLambdaTransform | undefined;

  /**
   * What goes on the end of every record, which is nothing without an
   * `AppendDelimiterToRecord` processor.
   */
  public readonly delimiter: string;

  constructor(
    configuration: SimFirehoseProcessingConfiguration | undefined,
    scope: SimAwsAccountRegionScope,
  ) {
    const processors =
      configuration?.Enabled === true ? (configuration.Processors ?? []) : [];

    for (const processor of processors) {
      assertSimulated(processor);
    }

    const [lambda, ...others] = processors.filter(
      ({ Type }) => Type === "Lambda",
    );

    if (others.length > 0) {
      throw new SimFirehoseInvalidArgumentException(
        "ProcessingConfiguration declares more than one Lambda processor",
      );
    }

    this.transform =
      lambda === undefined
        ? undefined
        : new SimFirehoseLambdaTransform(
            new SimFirehoseProcessorParameters(lambda),
            scope,
          );
    this.delimiter = processors
      .filter(({ Type }) => Type === "AppendDelimiterToRecord")
      .map((processor) => delimiterOf(processor))
      .join("");
  }
}

function assertSimulated(processor: SimFirehoseProcessor): void {
  const type = processor.Type ?? "";

  if (type === "Lambda" || type === "AppendDelimiterToRecord") {
    return;
  }

  const reason = simFirehoseUnsimulatedProcessors.get(type);

  if (reason === undefined) {
    throw new SimFirehoseInvalidArgumentException(
      `ProcessingConfiguration declares a processor of type '${type}', which ` +
        "is not a type Firehose has",
    );
  }

  throw new SimFirehoseUnsimulatedFeature(
    `Simulated Kinesis Data Firehose does not run the ${type} processor: ${
      reason
    }`,
  );
}

/**
 * The delimiter a processor puts after each record.
 *
 * Firehose takes it with its escapes written out, as the CDK
 * `AppendDelimiterToRecordProcessor` sends `\n`, and a newline is what it uses
 * without one.
 */
function delimiterOf(processor: SimFirehoseProcessor): string {
  const declared = new SimFirehoseProcessorParameters(processor).text(
    "Delimiter",
  );

  return (declared ?? "\n")
    .replaceAll(String.raw`\n`, "\n")
    .replaceAll(String.raw`\t`, "\t")
    .replaceAll(String.raw`\r`, "\r");
}
