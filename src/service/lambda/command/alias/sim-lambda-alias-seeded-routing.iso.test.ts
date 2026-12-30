import { CreateAliasCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import { assertObjectEquals } from "@kensio/smartass";
import { describe, it } from "vitest";

import { twoVersionFunctionFactory } from "../../../../../test/lambda/two-version-function.factory.js";
import { SimSeededRandom } from "../../../../util/random/sim-random.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("a sim Lambda alias drawing from a seeded source", () => {
  it("repeats its choices for a simulation built with the same seed", async () => {
    // Given a seed, and an evenly weighted alias in each of two simulations.
    const seed = faker.number.int();
    const runs = [new SimSeededRandom(seed), new SimSeededRandom(seed)].map(
      async (random) => {
        const simAws = new SimAws({ random });
        const { functionName } = await twoVersionFunctionFactory.make(
          {},
          { simAws },
        );
        await simAws.lambda().createAlias(
          new CreateAliasCommand({
            FunctionName: functionName,
            Name: "live",
            FunctionVersion: "1",
            RoutingConfig: { AdditionalVersionWeights: { "2": 0.5 } },
          }),
        );
        const chosen: (string | undefined)[] = [];

        // When each alias is invoked in turn.
        for (let count = 0; count < 24; count += 1) {
          // eslint-disable-next-line no-await-in-loop
          const { ExecutedVersion } = await simAws.lambda().invoke(
            new InvokeCommand({
              FunctionName: functionName,
              Qualifier: "live",
            }),
          );
          chosen.push(ExecutedVersion);
        }

        return chosen;
      },
    );

    // Then both run the same versions in the same order.
    const [first, second] = await Promise.all(runs);
    assertObjectEquals({ chosen: first }, { chosen: second });
  });
});
