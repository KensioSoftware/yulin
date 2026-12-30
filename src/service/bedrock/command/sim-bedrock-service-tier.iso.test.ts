import {
  ConverseCommand,
  ConverseStreamCommand,
  InvokeModelCommand,
  InvokeModelWithResponseStreamCommand,
  type ServiceTierType,
} from "@aws-sdk/client-bedrock-runtime";
import {
  assertArrayEmpty,
  assertIdentical,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimBedrock } from "../sim-bedrock.js";

const kimi = "global.moonshotai.kimi-k3.1";

const conversation = {
  modelId: kimi,
  messages: [
    { role: "user" as const, content: [{ text: "Summarise entry 1042" }] },
  ],
};

const invocation = { modelId: kimi, body: "{}" };

function givenABedrock(): SimBedrock {
  const bedrock = new SimAws().bedrock();

  bedrock.responses().onModel(kimi, {
    text: "Tone sandhi.",
    body: { outputText: "Tone sandhi." },
  });

  return bedrock;
}

/**
 * Each operation, asked for one tier and answering with the tier it reports.
 */
const operations: readonly (readonly [
  string,
  (bedrock: SimBedrock, tier: ServiceTierType) => Promise<string | undefined>,
])[] = [
  [
    "Converse",
    async (bedrock, type) => {
      const answered = await bedrock.converse(
        new ConverseCommand({ ...conversation, serviceTier: { type } }),
      );

      return answered.serviceTier?.type;
    },
  ],
  [
    "ConverseStream",
    async (bedrock, type) => {
      const answered = await bedrock.converseStream(
        new ConverseStreamCommand({ ...conversation, serviceTier: { type } }),
      );
      let reported: string | undefined;

      for await (const event of answered.stream) {
        reported = event.metadata?.serviceTier?.type ?? reported;
      }

      return reported;
    },
  ],
  [
    "InvokeModel",
    async (bedrock, serviceTier) => {
      const answered = await bedrock.invokeModel(
        new InvokeModelCommand({ ...invocation, serviceTier }),
      );

      return answered.serviceTier;
    },
  ],
  [
    "InvokeModelWithResponseStream",
    async (bedrock, serviceTier) => {
      const answered = await bedrock.invokeModelWithResponseStream(
        new InvokeModelWithResponseStreamCommand({
          ...invocation,
          serviceTier,
        }),
      );

      return answered.serviceTier;
    },
  ],
];

describe("Bedrock service tiers", () => {
  for (const [operation, ask] of operations) {
    for (const tier of ["priority", "default", "flex", "reserved"] as const) {
      it(`answers and records ${operation} asking for the ${tier} tier`, async () => {
        // Given a simulated Bedrock with a response declared.
        const bedrock = givenABedrock();

        // When a call asks for a tier.
        const reported = await ask(bedrock, tier);

        // Then the response reports it, and a test can read what was asked.
        assertIdentical(reported, tier);
        assertObjectEquals(bedrock.recordedInvocations(), [
          { operation, modelId: kimi, serviceTier: tier },
        ]);
      });
    }

    it(`refuses ${operation} naming an unknown tier`, async () => {
      // Given a simulated Bedrock with a response declared.
      const bedrock = givenABedrock();

      // When a call names the Standard tier by the wrong value.
      const error = await assertThrowsErrorAsync(
        async () => await ask(bedrock, "standard" as ServiceTierType),
      );

      // Then it is refused, and no invocation is recorded.
      assertIdentical(error.name, "ValidationException");
      assertStringIncludes(error.message, "Value 'standard' at 'serviceTier");
      assertStringIncludes(
        error.message,
        "enum value set: [priority, default, flex, reserved]",
      );
      assertArrayEmpty(bedrock.recordedInvocations());
    });
  }

  it("refuses a conversation whose service tier has no type", async () => {
    // Given a simulated Bedrock with a response declared.
    const bedrock = givenABedrock();

    // When a conversation carries an empty service tier.
    const error = await assertThrowsErrorAsync(
      async () =>
        await bedrock.converse(
          new ConverseCommand({
            ...conversation,
            serviceTier: { type: undefined },
          }),
        ),
    );

    // Then it names the missing member.
    assertIdentical(error.name, "ValidationException");
    assertStringIncludes(error.message, "'serviceTier.type'");
    assertStringIncludes(error.message, "must not be null");
  });

  it("records calls naming no tier, in the order they arrived", async () => {
    // Given a simulated Bedrock with a response declared.
    const bedrock = givenABedrock();

    // When one call leaves the tier out and a later one asks for Flex.
    const answered = await bedrock.converse(new ConverseCommand(conversation));
    await bedrock.invokeModel(
      new InvokeModelCommand({ ...invocation, serviceTier: "flex" }),
    );

    // Then the first reports no tier, and both are recorded oldest first.
    assertUndefined(answered.serviceTier);
    assertObjectEquals(bedrock.recordedInvocations(), [
      { operation: "Converse", modelId: kimi, serviceTier: undefined },
      { operation: "InvokeModel", modelId: kimi, serviceTier: "flex" },
    ]);
  });
});
