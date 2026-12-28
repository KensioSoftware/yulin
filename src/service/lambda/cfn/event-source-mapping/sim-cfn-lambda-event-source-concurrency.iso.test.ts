import { GetEventSourceMappingCommand } from "@aws-sdk/client-lambda";
import {
  assertArrayEmpty,
  assertIdentical,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  type UnmappedEventSource,
  unmappedQueue,
  unmappedStream,
} from "../../../../../test/lambda/unmapped-event-source.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

describe("event source mapping concurrency in a template", () => {
  async function deployed(
    { simAws, input }: UnmappedEventSource,
    settings: Record<string, SimCfnTemplateValue>,
  ) {
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "mapping",
      template: {
        Parameters: { Ceiling: { Type: "Number", Default: "5" } },
        Resources: {
          Mapping: {
            Type: "AWS::Lambda::EventSourceMapping",
            Properties: { ...input, ...settings },
          },
        },
        Outputs: { Uuid: { Value: { Ref: "Mapping" } } },
      },
    });
    await stack.waitForDeployComplete();
    const read = new GetEventSourceMappingCommand({
      UUID: stack.output("Uuid"),
    });

    return {
      mapping: await simAws.lambda().getEventSourceMapping(read),
      ignored: stack.ignoredProperties.map(({ path }) => path),
    };
  }

  it("deploys the setting a template gives its source", async () => {
    // Given templates mapping a queue and a stream.
    // When they are deployed.
    const queue = await deployed(await unmappedQueue(), {
      ScalingConfig: { MaximumConcurrency: 7 },
    });
    const stream = await deployed(await unmappedStream(), {
      ParallelizationFactor: 3,
    });

    // Then each mapping has its setting, and nothing was left out.
    assertObjectEquals(queue.mapping.ScalingConfig, { MaximumConcurrency: 7 });
    assertIdentical(stream.mapping.ParallelizationFactor, 3);
    assertArrayEmpty([...queue.ignored, ...stream.ignored]);
  });

  it("deploys without a setting its source does not take", async () => {
    // Given a template giving a queue a stream's setting.
    // When it is deployed.
    const { mapping, ignored } = await deployed(await unmappedQueue(), {
      ParallelizationFactor: 3,
    });

    // Then the mapping is there without it, and the property is recorded.
    assertUndefined(mapping.ParallelizationFactor);
    assertObjectEquals(ignored, ["ParallelizationFactor"]);
  });

  it("reads a setting taken from a Number parameter", async () => {
    // Given templates taking each setting from a parameter.
    const ceiling = { Ref: "Ceiling" };

    // When they are deployed.
    const queue = await deployed(await unmappedQueue(), {
      ScalingConfig: { MaximumConcurrency: ceiling },
    });
    const stream = await deployed(await unmappedStream(), {
      ParallelizationFactor: ceiling,
    });

    // Then each mapping has the parameter's value as a number.
    assertObjectEquals(queue.mapping.ScalingConfig, { MaximumConcurrency: 5 });
    assertIdentical(stream.mapping.ParallelizationFactor, 5);
    assertArrayEmpty([...queue.ignored, ...stream.ignored]);
  });

  it("deploys without a scaling config of the wrong shape", async () => {
    // Given a template writing the ceiling where the object belongs.
    // When it is deployed.
    const { mapping, ignored } = await deployed(await unmappedQueue(), {
      ScalingConfig: 5,
    });

    // Then the mapping has no ceiling, and the property is recorded.
    assertUndefined(mapping.ScalingConfig);
    assertObjectEquals(ignored, ["ScalingConfig"]);
  });
});
