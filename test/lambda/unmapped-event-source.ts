/**
 * An event source and a function that may read it, with no mapping between
 * them, for a test that makes the mapping itself.
 *
 * This lives under `test/` for the same reason as the other fixtures here.
 * A test file may not export helpers alongside its own `describe` calls.
 */

import { DeleteEventSourceMappingCommand } from "@aws-sdk/client-lambda";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import { simAwsWithSqsEventSource } from "./event-source-fixture.js";
import { simAwsWithKinesisEventSource } from "./kinesis-event-source-fixture.js";

/** What a mapping from the source to the function names, whoever makes it. */
export interface UnmappedEventSource {
  readonly simAws: SimAws;
  readonly input: {
    readonly EventSourceArn: string;
    readonly FunctionName: string;
    readonly StartingPosition?: "LATEST";
  };
}

/** A queue and a function that may poll it. */
export async function unmappedQueue(): Promise<UnmappedEventSource> {
  const { simAws, uuid, queueArn, functionName } =
    await simAwsWithSqsEventSource();
  await unmap(simAws, uuid);

  return {
    simAws,
    input: { EventSourceArn: queueArn, FunctionName: functionName },
  };
}

/** A Kinesis stream and a function that may read it. */
export async function unmappedStream(): Promise<UnmappedEventSource> {
  const { simAws, uuid, streamArn, functionName } =
    await simAwsWithKinesisEventSource();
  await unmap(simAws, uuid);

  return {
    simAws,
    input: {
      EventSourceArn: streamArn,
      FunctionName: functionName,
      StartingPosition: "LATEST",
    },
  };
}

async function unmap(simAws: SimAws, uuid: string): Promise<void> {
  await simAws.backgroundTasksComplete();
  await simAws
    .lambda()
    .deleteEventSourceMapping(
      new DeleteEventSourceMappingCommand({ UUID: uuid }),
    );
}
