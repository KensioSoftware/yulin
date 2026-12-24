import { SimFirehoseUnsimulatedFeature } from "../error/sim-firehose.error.js";
import type { SimFirehoseS3DestinationInput } from "./sim-firehose-s3-destination.types.js";

/**
 * Refuse a destination that would write Parquet or ORC.
 */
export function assertNoSimFirehoseFormatConversion(
  input: SimFirehoseS3DestinationInput,
): void {
  const conversion = input.DataFormatConversionConfiguration;

  if (conversion !== undefined && conversion.Enabled !== false) {
    throw new SimFirehoseUnsimulatedFeature(
      "Simulated Kinesis Data Firehose does not convert records to Parquet " +
        "or ORC, which DataFormatConversionConfiguration asks for",
    );
  }
}
