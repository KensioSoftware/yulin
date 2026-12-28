import {
  CreateEventSourceMappingCommand,
  type CreateEventSourceMappingCommandInput,
} from "@aws-sdk/client-lambda";
import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  type UnmappedEventSource,
  unmappedQueue,
  unmappedStream,
} from "../../../../test/lambda/unmapped-event-source.js";

describe("event source mapping concurrency real Lambda does not take", () => {
  async function refusal(
    { simAws, input }: UnmappedEventSource,
    settings: Partial<CreateEventSourceMappingCommandInput>,
  ): Promise<Error> {
    return await assertThrowsErrorAsync(async () =>
      simAws
        .lambda()
        .createEventSourceMapping(
          new CreateEventSourceMappingCommand({ ...input, ...settings }),
        ),
    );
  }

  it.each([1, 1001, 2.5])(
    "refuses a maximum concurrency of %d",
    async (maximum) => {
      // Given a queue and a function.
      // When a mapping asks for a ceiling outside 2 to 1000.
      const error = await refusal(await unmappedQueue(), {
        ScalingConfig: { MaximumConcurrency: maximum },
      });

      // Then it is refused, naming the setting.
      assertIdentical(error.name, "ValidationException");
      assertStringIncludes(error.message, "maximumConcurrency");
    },
  );

  it.each([0, 11])("refuses a parallelization factor of %d", async (factor) => {
    // Given a stream and a function.
    // When a mapping asks for a factor outside 1 to 10.
    const error = await refusal(await unmappedStream(), {
      ParallelizationFactor: factor,
    });

    // Then it is refused, naming the setting.
    assertIdentical(error.name, "ValidationException");
    assertStringIncludes(error.message, "parallelizationFactor");
  });

  it("refuses each setting on the kind of source that has no use for it", async () => {
    // Given a queue and a stream.
    // When each is mapped with the other's setting.
    const queue = await refusal(await unmappedQueue(), {
      ParallelizationFactor: 2,
    });
    const stream = await refusal(await unmappedStream(), {
      ScalingConfig: { MaximumConcurrency: 2 },
    });

    // Then both are refused.
    assertIdentical(queue.name, "InvalidParameterValueException");
    assertStringIncludes(queue.message, "ParallelizationFactor");
    assertIdentical(stream.name, "InvalidParameterValueException");
    assertStringIncludes(stream.message, "ScalingConfig");
  });
});
