import {
  CreateAliasCommand,
  CreateKeyCommand,
  UpdateAliasCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import { SimKmsAccessDeniedException } from "../../error/sim-kms.error.js";

describe("KMS UpdateAlias permissions", () => {
  // A key policy letting any caller in. A key without one admits its Account.
  const Policy = simIamPolicyDocumentFactory.make({
    Statement: { Principal: "*", Action: "kms:*", Resource: "*" },
  });

  it.each([
    ["current", {}, { Policy }],
    ["target", { Policy }, {}],
  ])("needs permission on the %s key", async (_refusing, current, target) => {
    // Given an alias of one key, and another key to move it to.
    const simKms = new SimAws().kms();
    const AliasName = `alias/${faker.string.uuid()}`;
    const from = await simKms.createKey(new CreateKeyCommand(current));
    const to = await simKms.createKey(new CreateKeyCommand(target));
    const keyId = from.KeyMetadata?.KeyId;
    await simKms.createAlias(
      new CreateAliasCommand({ AliasName, TargetKeyId: keyId }),
    );

    // When a caller only one of them lets in moves it.
    const command = new UpdateAliasCommand({
      AliasName,
      TargetKeyId: to.KeyMetadata?.KeyId,
    });
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.updateAlias(command, { caller: { kind: "anonymous" } }),
    );

    // Then the other refuses, and the alias stays where it was.
    assertInstanceOf(error, SimKmsAccessDeniedException);
    assertIdentical(simKms.findKey(AliasName)?.keyId, keyId);
  });
});
