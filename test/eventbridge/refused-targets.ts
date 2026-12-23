import {
  PutRuleCommand,
  PutTargetsCommand,
  type Target,
} from "@aws-sdk/client-eventbridge";
import { assertThrowsErrorAsync } from "@kensio/smartass";

import { SimAws } from "../../src/service/aws/sim-aws.js";

const orderPattern = JSON.stringify({ source: ["orders.service"] });

/**
 * Try to add targets to a rule, and answer with what it was refused with.
 */
export async function refusedTargets(
  targets: readonly Target[],
): Promise<Error> {
  const simAws = new SimAws();

  await simAws
    .eventBridge()
    .putRule(
      new PutRuleCommand({ Name: "orders", EventPattern: orderPattern }),
    );

  return await assertThrowsErrorAsync(async () => {
    await simAws
      .eventBridge()
      .putTargets(
        new PutTargetsCommand({ Rule: "orders", Targets: [...targets] }),
      );
  });
}
