import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { simIamRoleWithPolicyFactory } from "../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimKmsKey } from "../key/sim-kms-key.js";

describe("KMS CloudFormation key rotation and deletion window", () => {
  async function deployedKey(
    simAws: SimAws,
    Properties: SimCfnTemplateValueRecord,
  ): Promise<{ stack: SimCfnDeployedStack; key: SimKmsKey }> {
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: `keys-${faker.string.uuid()}`,
      template: { Resources: { Key: { Type: "AWS::KMS::Key", Properties } } },
    });
    await stack.waitForDeployComplete();
    const key = stack.getResource("Key")?.simResource;
    assertInstanceOf(key, SimKmsKey);

    return { stack, key };
  }

  it.each([
    [{ EnableKeyRotation: true }, 365],
    [{ EnableKeyRotation: true, RotationPeriodInDays: 180 }, 180],
    [{ EnableKeyRotation: "true", RotationPeriodInDays: "90" }, 90],
  ])("deploys a key rotating as %o says", async (properties, days) => {
    // Given a template asking for rotation.
    // When it is deployed.
    const { stack, key } = await deployedKey(new SimAws(), properties);

    // Then the key rotates on that period, and nothing is left out.
    assertIdentical(key.rotation.schedule?.period.days, days);
    assertArrayEmpty(stack.ignoredProperties);
  });

  it.each([{}, { EnableKeyRotation: false, RotationPeriodInDays: 180 }])(
    "deploys a key without rotation for %o",
    async (properties) => {
      // Given a template that leaves rotation off, when it is deployed.
      const { key } = await deployedKey(new SimAws(), properties);

      // Then the key has no schedule.
      assertUndefined(key.rotation.schedule);
    },
  );

  it("turns rotation on for a key deployed disabled", async () => {
    // Given a template asking for both, when it is deployed.
    const { key } = await deployedKey(new SimAws(), {
      Enabled: false,
      EnableKeyRotation: true,
    });

    // Then the key is disabled, with rotation waiting for it.
    assertIdentical(key.keyState, "Disabled");
    assertNonNullable(key.rotation.schedule);
  });

  it("deletes the key after the window the template gives", async () => {
    // Given a deployed key with a window of its own.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const PendingWindowInDays = faker.number.int({ min: 7, max: 29 });
    const { stack, key } = await deployedKey(simAws, { PendingWindowInDays });

    // When the Stack is torn down, then the key waits out that window.
    await stack.teardown();
    const days = PendingWindowInDays;
    await simAws.clock().advanceBy({ days: days - 1 });
    assertIdentical(simAws.kms().findKey(key.keyId), key);

    // When the window ends, then the key is gone.
    await simAws.clock().advanceBy({ days: 1 });
    assertUndefined(simAws.kms().findKey(key.keyId));
  });

  it.each([
    [["kms:ScheduleKeyDeletion"], "PendingDeletion"],
    [[], "Enabled"],
  ])(
    "leaves a key whose rotation is refused, with %j also allowed, %s",
    async (allowed, keyState) => {
      // Given a deployer allowed to create keys and not to rotate them.
      const simAws = new SimAws();
      const role = await simIamRoleWithPolicyFactory.make(
        { actions: ["kms:CreateKey", "cloudformation:*", ...allowed] },
        simAws,
      );

      // When it deploys a key that rotates.
      const error = await assertThrowsErrorAsync(
        async () =>
          await simAws.runAs({ kind: "arn", arn: role.Arn }, async () =>
            deployedKey(simAws, { EnableKeyRotation: true }),
          ),
      );

      // Then the rotation is what fails the Stack, and the key is discarded
      // where the deployer may do that.
      assertStringIncludes(error.message, "kms:EnableKeyRotation");
      const { Keys } = await simAws.kms().listKeys({ input: {} });
      const KeyId = Keys?.[0]?.KeyId;
      assertNonNullable(KeyId);
      assertIdentical(simAws.kms().findKey(KeyId)?.keyState, keyState);
    },
  );
});
