import {
  assertIdentical,
  assertStringMatches,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimFirehoseObjectPrefixes } from "./sim-firehose-object-prefixes.js";

describe("Firehose S3 prefixes", () => {
  const arrivedAt = new Date("2026-03-09T23:05:07.042Z");

  /**
   * The prefixes of a destination declaring the fields given.
   */
  function prefixes(input: {
    readonly prefix?: string;
    readonly errorOutputPrefix?: string;
    readonly customTimeZone?: string;
    readonly dynamicPartitioning?: boolean;
  }): SimFirehoseObjectPrefixes {
    return new SimFirehoseObjectPrefixes({
      prefix: input.prefix,
      errorOutputPrefix: input.errorOutputPrefix,
      customTimeZone: input.customTimeZone,
      dynamicPartitioning: input.dynamicPartitioning ?? false,
    });
  }

  /**
   * A prefix holding one timestamp pattern, written for the arrival above.
   */
  function timestamp(pattern: string, customTimeZone?: string): string {
    return prefixes({
      prefix: `!{timestamp:${pattern}}`,
      errorOutputPrefix: "errors/!{firehose:error-output-type}/",
      ...(customTimeZone !== undefined && { customTimeZone }),
    }).forRecords(arrivedAt, {});
  }

  /**
   * The message a destination's prefixes are refused with.
   */
  function refusal(input: Parameters<typeof prefixes>[0]): string {
    return assertThrowsError(() => prefixes(input)).message;
  }

  it("adds the date path to a prefix with no timestamp of its own", () => {
    assertIdentical(
      prefixes({ prefix: "orders/" }).forRecords(arrivedAt, {}),
      "orders/2026/03/09/23/",
    );
    assertIdentical(prefixes({}).forRecords(arrivedAt, {}), "2026/03/09/23/");
  });

  it("writes timestamps the way a Java DateTimeFormatter does", () => {
    // Hive partitions, with quoted text among the letters.
    assertIdentical(
      timestamp("'year='yyyy'/month='MM'/day='dd/"),
      "year=2026/month=03/day=09/",
    );

    // Names, short years, twelve hour clocks and fractions.
    assertIdentical(timestamp("EEE d MMM yy"), "Mon 9 Mar 26");
    assertIdentical(timestamp("EEEE dd MMMM uuuu"), "Monday 09 March 2026");
    assertIdentical(timestamp("hh:mm:ss.SSS a"), "11:05:07.042 PM");
    assertIdentical(timestamp("K k D LL"), "11 23 68 03");
    assertIdentical(timestamp("h 'o''clock'"), "11 o'clock");
  });

  it("writes timestamps in the destination's time zone", () => {
    // An hour before midnight UTC is already the next day in Tokyo.
    assertIdentical(timestamp("yyyy/MM/dd/HH", "Asia/Tokyo"), "2026/03/10/08");
    assertIdentical(
      prefixes({
        prefix: "orders/",
        customTimeZone: "America/New_York",
      }).forRecords(arrivedAt, {}),
      "orders/2026/03/09/19/",
    );

    // An empty one is what a request sends for the default.
    assertIdentical(timestamp("HH", ""), "23");
  });

  it("writes partition keys and random strings", () => {
    const written = prefixes({
      prefix:
        "customer=!{partitionKeyFromLambda:customer}/!{firehose:random-string}/",
      errorOutputPrefix: "errors/!{firehose:error-output-type}/",
      dynamicPartitioning: true,
    }).forRecords(arrivedAt, { customer: "acme" });

    assertStringMatches(
      written,
      /^customer=acme\/[0-9a-z]{11}\/2026\/03\/09\/23\/$/v,
    );
  });

  it("puts failed records under the error prefix", () => {
    // With expressions, it is written as declared.
    assertIdentical(
      prefixes({
        errorOutputPrefix:
          "errors/!{firehose:error-output-type}/!{timestamp:yyyy}/",
      }).forErrors(arrivedAt, "processing-failed"),
      "errors/processing-failed/2026/",
    );

    // Without any, the type and the date path follow it.
    assertIdentical(
      prefixes({ errorOutputPrefix: "errors/" }).forErrors(
        arrivedAt,
        "processing-failed",
      ),
      "errors/processing-failed/2026/03/09/23/",
    );
  });

  it("refuses prefixes real Firehose refuses", () => {
    assertStringIncludes(
      refusal({ prefix: "!{timestamp:yyyy}/" }),
      "ErrorOutputPrefix is required",
    );
    assertStringIncludes(
      refusal({ errorOutputPrefix: "errors/!{timestamp:yyyy}/" }),
      "!{firehose:error-output-type}",
    );
    assertStringIncludes(
      refusal({ prefix: "!{firehose:error-output-type}/" }),
      "belongs in ErrorOutputPrefix",
    );
    assertStringIncludes(
      refusal({ prefix: "!{partitionKeyFromLambda:customer}/" }),
      "without dynamic partitioning",
    );
    assertStringIncludes(
      refusal({ prefix: "orders/", dynamicPartitioning: true }),
      "takes no partition key",
    );
    assertStringIncludes(
      refusal({
        errorOutputPrefix:
          "!{firehose:error-output-type}/!{partitionKeyFromLambda:customer}/",
      }),
      "cannot take a partition key",
    );
    assertStringIncludes(refusal({ prefix: "!{lambda:x}/" }), "!{lambda:x}");
    assertStringIncludes(
      refusal({ prefix: "!{timestamp:yyyy/" }),
      "no closing brace",
    );
    assertStringIncludes(
      refusal({ prefix: "!{timestamp:'yyyy}/" }),
      "single quote",
    );
    assertStringIncludes(refusal({ customTimeZone: "Mars/Olympus" }), "Mars");
  });

  it("refuses a pattern letter it does not write, by name", () => {
    const error = assertThrowsError(() =>
      prefixes({ prefix: "!{timestamp:YYYY-ww}/" }),
    );

    assertIdentical(error.name, "SimFirehoseUnsimulatedFeature");
    assertStringIncludes(error.message, "Y");
  });
});
