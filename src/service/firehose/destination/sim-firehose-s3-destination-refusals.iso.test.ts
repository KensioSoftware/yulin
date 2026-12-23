import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { makeFirehoseDelivery } from "../../../../test/firehose/firehose-delivery-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimFirehoseS3DestinationInput } from "./sim-firehose-s3-destination.js";

const functionArn = `arn:aws:lambda:us-east-1:${new SimAws().defaultAccountId}:function:f`;

describe("What a Firehose S3 destination refuses", () => {
  /**
   * A destination running the processors given.
   */
  function processing(
    ...Processors: readonly {
      Type: string;
      Parameters?: { ParameterName: string; ParameterValue: string }[];
    }[]
  ): SimFirehoseS3DestinationInput {
    return { ProcessingConfiguration: { Enabled: true, Processors } };
  }

  /**
   * A destination running a function with one parameter beside its ARN.
   */
  function lambda(
    ParameterName: string,
    ParameterValue: string,
  ): SimFirehoseS3DestinationInput {
    return processing({
      Type: "Lambda",
      Parameters: [
        { ParameterName: "LambdaArn", ParameterValue: functionArn },
        { ParameterName, ParameterValue },
      ],
    });
  }

  it.each<[string, SimFirehoseS3DestinationInput]>([
    ["Snappy", { CompressionFormat: "Snappy" }],
    ["Parquet", { DataFormatConversionConfiguration: { Enabled: true } }],
    ["MetadataExtraction", processing({ Type: "MetadataExtraction" })],
  ])("refuses %s, which it does not simulate", async (name, destination) => {
    // Given a setting that would change what an Object holds
    // When a delivery stream asks for it
    const refusal = await assertThrowsErrorAsync(async () =>
      makeFirehoseDelivery(new SimAws(), { destination }),
    );

    // Then it is refused by name
    assertIdentical(refusal.name, "SimFirehoseUnsimulatedFeature");
    assertStringIncludes(refusal.message, name);
  });

  it.each<[string, SimFirehoseS3DestinationInput]>([
    ["LZ4", { CompressionFormat: "LZ4" }],
    ["FileExtension", { FileExtension: "json" }],
    ["S3BackupConfiguration", { S3BackupMode: "Enabled" }],
    ["LambdaArn", processing({ Type: "Lambda" })],
    ["NumberOfRetries", lambda("NumberOfRetries", "301")],
    ["BufferSizeInMBs", lambda("BufferSizeInMBs", "")],
    ["more than one", processing({ Type: "Lambda" }, { Type: "Lambda" })],
    ["Shout", processing({ Type: "Shout" })],
  ])("refuses what real Firehose refuses, %s", async (reason, destination) => {
    // Given a setting outside what Firehose takes
    // When a delivery stream asks for it
    const refusal = await assertThrowsErrorAsync(async () =>
      makeFirehoseDelivery(new SimAws(), { destination }),
    );

    // Then it is refused for what it is
    assertIdentical(refusal.name, "InvalidArgumentException");
    assertStringIncludes(refusal.message, reason);
  });
});
