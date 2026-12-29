import {
  CreateEventSourceMappingCommand,
  GetEventSourceMappingCommand,
  UpdateEventSourceMappingCommand,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  unmappedQueue,
  unmappedStream,
} from "../../../../test/lambda/unmapped-event-source.js";

describe("the concurrency settings of an event source mapping", () => {
  it("holds a queue mapping's maximum concurrency until it is emptied", async () => {
    // Given a queue mapping with a ceiling on its concurrency.
    const { simAws, input } = await unmappedQueue();
    const maximum = faker.number.int({ min: 2, max: 1000 });
    const created = await simAws.lambda().createEventSourceMapping(
      new CreateEventSourceMappingCommand({
        ...input,
        ScalingConfig: { MaximumConcurrency: maximum },
      }),
    );
    await simAws.backgroundTasksComplete();

    // When its batch size changes, and then the ceiling is emptied.
    const resized = await simAws.lambda().updateEventSourceMapping(
      new UpdateEventSourceMappingCommand({
        UUID: created.UUID,
        BatchSize: 5,
      }),
    );
    await simAws.backgroundTasksComplete();
    await simAws.lambda().updateEventSourceMapping(
      new UpdateEventSourceMappingCommand({
        UUID: created.UUID,
        ScalingConfig: {},
      }),
    );
    await simAws.backgroundTasksComplete();
    const emptied = await simAws
      .lambda()
      .getEventSourceMapping(
        new GetEventSourceMappingCommand({ UUID: created.UUID }),
      );

    // Then only the second update removed it.
    assertObjectEquals(created.ScalingConfig, { MaximumConcurrency: maximum });
    assertObjectEquals(resized.ScalingConfig, { MaximumConcurrency: maximum });
    assertUndefined(emptied.ScalingConfig);
  });

  it("reports a stream mapping's parallelization factor, 1 by default", async () => {
    // Given a stream mapping that names no factor.
    const { simAws, input } = await unmappedStream();
    const created = await simAws
      .lambda()
      .createEventSourceMapping(new CreateEventSourceMappingCommand(input));
    await simAws.backgroundTasksComplete();

    // When it is given one.
    const factor = faker.number.int({ min: 2, max: 10 });
    const updated = await simAws.lambda().updateEventSourceMapping(
      new UpdateEventSourceMappingCommand({
        UUID: created.UUID,
        ParallelizationFactor: factor,
      }),
    );

    // Then each answer reports the factor in force.
    assertIdentical(created.ParallelizationFactor, 1);
    assertIdentical(updated.ParallelizationFactor, factor);
  });
});
