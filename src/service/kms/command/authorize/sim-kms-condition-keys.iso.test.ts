import { createHash } from "node:crypto";
import {
  CreateAliasCommand,
  CreateKeyCommand,
  DecryptCommand,
  EncryptCommand,
  GenerateDataKeyCommand,
  GenerateMacCommand,
  SignCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimIamPolicyDocumentCondition } from "../../../iam/policy/sim-iam-policy.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimKmsAccessDeniedException } from "../../error/sim-kms.error.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";

describe("KMS condition keys", () => {
  async function keyArn(
    simAws: SimAws,
    input: CreateKeyCommand["input"] = {},
  ): Promise<string> {
    const created = await simAws.kms().createKey(new CreateKeyCommand(input));
    assertNonNullable(created.KeyMetadata?.Arn);

    return created.KeyMetadata.Arn;
  }

  /**
   * A Role allowed every KMS action, under one condition.
   */
  async function conditioned(
    simAws: SimAws,
    condition: SimIamPolicyDocumentCondition,
  ): Promise<SimKmsRequestOptions> {
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["kms:*"], condition },
      simAws,
    );

    return { caller: { kind: "arn", arn: role.Arn } };
  }

  async function assertDenied(request: () => Promise<unknown>): Promise<void> {
    assertInstanceOf(
      await assertThrowsErrorAsync(request),
      SimKmsAccessDeniedException,
    );
  }

  it("limits encryption and decryption to an encryption context", async () => {
    // Given a Role allowed to use a key for one tenant.
    const simAws = new SimAws();
    const KeyId = await keyArn(simAws);
    const tenant = faker.string.uuid();
    const options = await conditioned(simAws, {
      StringEquals: { "kms:EncryptionContext:tenant": tenant },
    });
    const Plaintext = Buffer.from(faker.lorem.word());

    // When it encrypts and decrypts for that tenant, then both are allowed.
    const { CiphertextBlob } = await simAws.kms().encrypt(
      new EncryptCommand({
        KeyId,
        Plaintext,
        EncryptionContext: { tenant },
      }),
      options,
    );
    await simAws
      .kms()
      .decrypt(
        new DecryptCommand({ CiphertextBlob, EncryptionContext: { tenant } }),
        options,
      );

    // And another tenant, or none, is refused.
    await assertDenied(async () =>
      simAws.kms().encrypt(
        new EncryptCommand({
          KeyId,
          Plaintext,
          EncryptionContext: { tenant: faker.string.uuid() },
        }),
        options,
      ),
    );
    await assertDenied(async () =>
      simAws.kms().encrypt(new EncryptCommand({ KeyId, Plaintext }), options),
    );
    await assertDenied(async () =>
      simAws.kms().decrypt(new DecryptCommand({ CiphertextBlob }), options),
    );
  });

  it("applies an encryption context condition in a key policy", async () => {
    // Given a key whose own policy admits a Role for one context only.
    const simAws = new SimAws();
    const role = await simIamRoleWithPolicyFactory.make({}, simAws);
    const stage = faker.lorem.word();
    const KeyId = await keyArn(simAws, {
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Principal: { AWS: role.Arn },
          Action: "kms:GenerateDataKey",
          Resource: "*",
          Condition: { StringEquals: { "kms:EncryptionContext:stage": stage } },
        },
      }),
    });
    const options: SimKmsRequestOptions = {
      caller: { kind: "arn", arn: role.Arn },
    };

    // When a data key is made with the context, then it is allowed.
    await simAws.kms().generateDataKey(
      new GenerateDataKeyCommand({
        KeyId,
        KeySpec: "AES_256",
        EncryptionContext: { stage },
      }),
      options,
    );

    // And without it, refused.
    await assertDenied(async () =>
      simAws
        .kms()
        .generateDataKey(
          new GenerateDataKeyCommand({ KeyId, KeySpec: "AES_256" }),
          options,
        ),
    );
  });

  it("supplies the encryption context keys as a list", async () => {
    // Given a Role that has to say which application it encrypts for.
    const simAws = new SimAws();
    const KeyId = await keyArn(simAws);
    const options = await conditioned(simAws, {
      "ForAnyValue:StringEquals": { "kms:EncryptionContextKeys": "AppName" },
    });
    const Plaintext = Buffer.from(faker.lorem.word());

    // When the context has that key among others, then it is allowed.
    await simAws.kms().encrypt(
      new EncryptCommand({
        KeyId,
        Plaintext,
        EncryptionContext: { stage: "test", AppName: faker.lorem.word() },
      }),
      options,
    );

    // And a context without it is refused.
    await assertDenied(async () =>
      simAws.kms().encrypt(
        new EncryptCommand({
          KeyId,
          Plaintext,
          EncryptionContext: { stage: "test" },
        }),
        options,
      ),
    );
  });

  it("supplies the signing algorithm and message type", async () => {
    // Given a Role allowed to sign digests with one algorithm.
    const simAws = new SimAws();
    const KeyId = await keyArn(simAws, {
      KeySpec: "RSA_2048",
      KeyUsage: "SIGN_VERIFY",
    });
    const options = await conditioned(simAws, {
      StringEquals: {
        "kms:SigningAlgorithm": "RSASSA_PSS_SHA_256",
        "kms:MessageType": "DIGEST",
      },
    });
    const Message = createHash("sha256").update(faker.lorem.word()).digest();

    // When it does, then it is allowed.
    await simAws.kms().sign(
      new SignCommand({
        KeyId,
        Message,
        MessageType: "DIGEST",
        SigningAlgorithm: "RSASSA_PSS_SHA_256",
      }),
      options,
    );

    // And another algorithm, or a raw message, is refused.
    await assertDenied(async () =>
      simAws.kms().sign(
        new SignCommand({
          KeyId,
          Message,
          MessageType: "DIGEST",
          SigningAlgorithm: "RSASSA_PKCS1_V1_5_SHA_256",
        }),
        options,
      ),
    );
    await assertDenied(async () =>
      simAws.kms().sign(
        new SignCommand({
          KeyId,
          Message,
          SigningAlgorithm: "RSASSA_PSS_SHA_256",
        }),
        options,
      ),
    );
  });

  it.each([
    ["kms:EncryptionAlgorithm", "SYMMETRIC_DEFAULT", "RSAES_OAEP_SHA_256"],
    ["kms:KeySpec", "SYMMETRIC_DEFAULT", "RSA_2048"],
    ["kms:KeyUsage", "ENCRYPT_DECRYPT", "SIGN_VERIFY"],
    ["kms:KeyOrigin", "AWS_KMS", "EXTERNAL"],
    ["kms:RequestAlias", "alias/orders", "alias/invoices"],
  ])("supplies %s for an encryption", async (name, matching, other) => {
    // Given a key with an alias, and two Roles conditioned on one value each.
    const simAws = new SimAws();
    const TargetKeyId = await keyArn(simAws);
    await simAws
      .kms()
      .createAlias(
        new CreateAliasCommand({ AliasName: "alias/orders", TargetKeyId }),
      );
    const allowed = await simIamRoleWithPolicyFactory.make(
      {
        roleName: "Allowed",
        actions: ["kms:Encrypt"],
        condition: { StringEquals: { [name]: matching } },
      },
      simAws,
    );
    const refused = await simIamRoleWithPolicyFactory.make(
      {
        roleName: "Refused",
        actions: ["kms:Encrypt"],
        condition: { StringEquals: { [name]: other } },
      },
      simAws,
    );
    const command = new EncryptCommand({
      KeyId: "alias/orders",
      Plaintext: Buffer.from(faker.lorem.word()),
    });

    // When each encrypts, then only the matching condition allows it.
    await simAws
      .kms()
      .encrypt(command, { caller: { kind: "arn", arn: allowed.Arn } });
    await assertDenied(async () =>
      simAws
        .kms()
        .encrypt(command, { caller: { kind: "arn", arn: refused.Arn } }),
    );
  });

  it("leaves kms:RequestAlias out where the key is named another way", async () => {
    // Given a Role that has to use a key by its alias.
    const simAws = new SimAws();
    const TargetKeyId = await keyArn(simAws);
    const AliasName = `alias/${faker.string.alpha(12)}`;
    await simAws
      .kms()
      .createAlias(new CreateAliasCommand({ AliasName, TargetKeyId }));
    const options = await conditioned(simAws, {
      StringEquals: { "kms:RequestAlias": AliasName },
    });
    const Plaintext = Buffer.from(faker.lorem.word());

    // When it names the same key by ARN, then it is refused.
    await assertDenied(async () =>
      simAws.kms().encrypt(
        new EncryptCommand({
          KeyId: TargetKeyId,
          Plaintext,
        }),
        options,
      ),
    );
  });

  it("supplies the MAC algorithm", async () => {
    // Given a Role allowed one MAC algorithm, and keys of two sizes.
    const simAws = new SimAws();
    const allowedKey = await keyArn(simAws, {
      KeySpec: "HMAC_256",
      KeyUsage: "GENERATE_VERIFY_MAC",
    });
    const otherKey = await keyArn(simAws, {
      KeySpec: "HMAC_512",
      KeyUsage: "GENERATE_VERIFY_MAC",
    });
    const options = await conditioned(simAws, {
      StringEquals: { "kms:MacAlgorithm": "HMAC_SHA_256" },
    });
    const Message = Buffer.from(faker.lorem.word());

    // When it generates a MAC with each, then only that algorithm is allowed.
    await simAws.kms().generateMac(
      new GenerateMacCommand({
        KeyId: allowedKey,
        Message,
        MacAlgorithm: "HMAC_SHA_256",
      }),
      options,
    );
    await assertDenied(async () =>
      simAws.kms().generateMac(
        new GenerateMacCommand({
          KeyId: otherKey,
          Message,
          MacAlgorithm: "HMAC_SHA_512",
        }),
        options,
      ),
    );
  });

  it("limits the type of key a Role can create", async () => {
    // Given a Role allowed to create symmetric encryption keys only.
    const simAws = new SimAws();
    const options = await conditioned(simAws, {
      StringEquals: { "kms:KeySpec": "SYMMETRIC_DEFAULT" },
    });

    // When it creates one, tagged, then it is allowed.
    await simAws.kms().createKey(
      new CreateKeyCommand({
        Tags: [{ TagKey: "team", TagValue: faker.lorem.word() }],
      }),
      options,
    );

    // And a signing key is refused.
    await assertDenied(async () =>
      simAws.kms().createKey(
        new CreateKeyCommand({
          KeySpec: "ECC_NIST_P256",
          KeyUsage: "SIGN_VERIFY",
        }),
        options,
      ),
    );
  });
});
