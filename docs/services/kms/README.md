# Simulated KMS

Yulin simulates AWS Key Management Service (KMS) in memory. Symmetric keys use AES-256 key material,
HMAC keys hold a random secret, and asymmetric keys use real key pairs. Cryptographic operations run through Node.js `crypto`, so
the wrong key or encryption context cannot decrypt a ciphertext.

KMS-specific types are imported from the `@kensio/yulin/kms` subpath.

## Encrypting and decrypting

Create a key, encrypt a value, then decrypt it. `Decrypt` does not need a `KeyId` for symmetric
ciphertext because the ciphertext identifies its key.

```typescript sim-kms-encrypt-decrypt
/**
 * Encrypting and decrypting with a simulated KMS key.
 */

import {
  CreateKeyCommand,
  DecryptCommand,
  EncryptCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({ Description: "Application key" }),
);

const encrypted = await kms.encrypt(
  new EncryptCommand({
    KeyId: created.KeyMetadata?.Arn,
    Plaintext: Buffer.from("hunter2", "utf8"),
  }),
);

const decrypted = await kms.decrypt(
  new DecryptCommand({ CiphertextBlob: encrypted.CiphertextBlob }),
);

console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
```

The ciphertext blob is opaque. Only the `SimAws` instance that produced it can read it. Real AWS and
any second `SimAws` instance both reject it.

## Encryption context

An encryption context binds non-secret key/value data to a ciphertext. Decryption requires the same
context.

```typescript sim-kms-encryption-context
/**
 * Binding an encryption context to a simulated KMS ciphertext.
 */

import {
  CreateKeyCommand,
  DecryptCommand,
  EncryptCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsInvalidCiphertextException } from "@kensio/yulin/kms";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(new CreateKeyCommand({}));

const encrypted = await kms.encrypt(
  new EncryptCommand({
    KeyId: created.KeyMetadata?.Arn,
    Plaintext: Buffer.from("hunter2", "utf8"),
    EncryptionContext: { tenant: "acme" },
  }),
);

try {
  await kms.decrypt(
    new DecryptCommand({
      CiphertextBlob: encrypted.CiphertextBlob,
      EncryptionContext: { tenant: "other" },
    }),
  );
} catch (error) {
  // The wrong context fails the cipher's own authentication, exactly as it
  // does on real KMS.
  console.log(error instanceof SimKmsInvalidCiphertextException); // true
}
```

The context is an unordered map. The same pairs written in a different order still decrypt.

## Re-encrypting

`ReEncrypt` moves a ciphertext to another key, or to another encryption context, and returns the new
ciphertext without the plaintext. The caller needs `kms:ReEncryptFrom` on the source key and
`kms:ReEncryptTo` on the destination.

```typescript sim-kms-re-encrypt
/**
 * Moving a simulated KMS ciphertext to another key.
 */

import {
  CreateKeyCommand,
  DecryptCommand,
  EncryptCommand,
  ReEncryptCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const oldKey = await kms.createKey(new CreateKeyCommand({}));
const newKey = await kms.createKey(new CreateKeyCommand({}));

const encrypted = await kms.encrypt(
  new EncryptCommand({
    KeyId: oldKey.KeyMetadata?.Arn,
    Plaintext: Buffer.from("hunter2", "utf8"),
  }),
);

const moved = await kms.reEncrypt(
  new ReEncryptCommand({
    CiphertextBlob: encrypted.CiphertextBlob,
    DestinationKeyId: newKey.KeyMetadata?.Arn,
  }),
);

const decrypted = await kms.decrypt(
  new DecryptCommand({ CiphertextBlob: moved.CiphertextBlob }),
);

console.log(decrypted.KeyId === newKey.KeyMetadata?.Arn); // true
console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
```

## Envelope encryption

`Encrypt` accepts at most 4,096 bytes. For larger values, use `GenerateDataKey`. It returns a
plaintext data key for encryption and an encrypted copy to store with the data.

```typescript sim-kms-generate-data-key
/**
 * Envelope encryption with a simulated KMS data key.
 */

import {
  CreateKeyCommand,
  DecryptCommand,
  GenerateDataKeyCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(new CreateKeyCommand({}));

const dataKey = await kms.generateDataKey(
  new GenerateDataKeyCommand({
    KeyId: created.KeyMetadata?.Arn,
    KeySpec: "AES_256",
  }),
);

console.log(dataKey.Plaintext?.length); // 32

// Store dataKey.CiphertextBlob with the data; discard the plaintext copy.
const recovered = await kms.decrypt(
  new DecryptCommand({ CiphertextBlob: dataKey.CiphertextBlob }),
);

console.log(recovered.Plaintext?.length); // 32
```

`GenerateDataKeyWithoutPlaintext` returns the encrypted copy alone, and IAM authorizes it as an
action of its own. `GenerateRandom` returns up to 1,024 random bytes and involves no key.

## Encrypting with an RSA key

An RSA key with `KeyUsage: ENCRYPT_DECRYPT` encrypts with `RSAES_OAEP_SHA_1` or
`RSAES_OAEP_SHA_256`. The ciphertext is plain RSA. Code that never calls KMS can encrypt with the
public key from `GetPublicKey`, and `Decrypt` reads the result.

```typescript sim-kms-rsa-encryption
/**
 * Decrypting in simulated KMS what was encrypted outside it.
 */

import { constants, createPublicKey, publicEncrypt } from "node:crypto";

import {
  CreateKeyCommand,
  DecryptCommand,
  GetPublicKeyCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({ KeySpec: "RSA_2048", KeyUsage: "ENCRYPT_DECRYPT" }),
);
const KeyId = created.KeyMetadata?.KeyId;

const fetched = await kms.getPublicKey(new GetPublicKeyCommand({ KeyId }));

const publicKey = createPublicKey({
  key: Buffer.from(fetched.PublicKey ?? new Uint8Array()),
  format: "der",
  type: "spki",
});

// Only the public key is needed from here, so this can run anywhere.
const CiphertextBlob = publicEncrypt(
  {
    key: publicKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: "sha256",
  },
  Buffer.from("hunter2", "utf8"),
);

const decrypted = await kms.decrypt(
  new DecryptCommand({
    KeyId,
    CiphertextBlob,
    EncryptionAlgorithm: "RSAES_OAEP_SHA_256",
  }),
);

console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
```

An RSA ciphertext does not name its key. `Decrypt` needs both the `KeyId` and the
`EncryptionAlgorithm`, and `ReEncrypt` needs `SourceKeyId` and `SourceEncryptionAlgorithm`. The
plaintext limit depends on the key and the algorithm (190 bytes for `RSA_2048` with
`RSAES_OAEP_SHA_256`). An encryption context is refused with `ValidationException`.

## Signing and verifying

A key with `KeyUsage: SIGN_VERIFY` holds a real key pair. Set a signing key spec because the default
`SYMMETRIC_DEFAULT` key cannot sign.

```typescript sim-kms-sign-verify
/**
 * Signing and verifying with a simulated asymmetric KMS key.
 */

import {
  CreateKeyCommand,
  SignCommand,
  VerifyCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({
    KeySpec: "ECC_NIST_P256",
    KeyUsage: "SIGN_VERIFY",
  }),
);

const message = Buffer.from("order-1234", "utf8");

const signed = await kms.sign(
  new SignCommand({
    KeyId: created.KeyMetadata?.Arn,
    Message: message,
    SigningAlgorithm: "ECDSA_SHA_256",
  }),
);

const verified = await kms.verify(
  new VerifyCommand({
    KeyId: created.KeyMetadata?.Arn,
    Message: message,
    Signature: signed.Signature,
    SigningAlgorithm: "ECDSA_SHA_256",
  }),
);

console.log(verified.SignatureValid); // true
```

`Verify` raises `KMSInvalidSignatureException` for a signature that fails to check out. Real KMS
does the same, in place of answering `SignatureValid: false`.

The key specs simulated are `ECC_NIST_P256`, `ECC_NIST_P384`, `ECC_NIST_P521`, `ECC_SECG_P256K1`,
`RSA_2048`, `RSA_3072` and `RSA_4096`. Each ECC spec offers the one ECDSA algorithm paired with its
curve. Each RSA spec offers all six RSASSA algorithms. A signing algorithm the key spec leaves out
is refused. So is `Sign` against an encryption key, and `Encrypt` against a signing key.

`DescribeKey` reports the key's own spec, usage and algorithms. Code that branches on them branches
the same way it would on AWS.

### Signing a digest

`Sign` takes a message of up to 4,096 bytes. For anything larger, hash it yourself and pass the
digest with `MessageType: "DIGEST"`. The signature is the same kind of signature `RAW` gives, and it
verifies against the whole message.

```typescript sim-kms-sign-digest
/**
 * Signing the digest of a message too large for simulated KMS to take whole.
 */

import { createHash, createPublicKey, verify } from "node:crypto";

import {
  CreateKeyCommand,
  GetPublicKeyCommand,
  SignCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({ KeySpec: "ECC_NIST_P256", KeyUsage: "SIGN_VERIFY" }),
);
const KeyId = created.KeyMetadata?.KeyId;

const document = Buffer.alloc(1_000_000, "order-1234");

const signed = await kms.sign(
  new SignCommand({
    KeyId,
    Message: createHash("sha256").update(document).digest(),
    MessageType: "DIGEST",
    SigningAlgorithm: "ECDSA_SHA_256",
  }),
);

const fetched = await kms.getPublicKey(new GetPublicKeyCommand({ KeyId }));
const publicKey = createPublicKey({
  key: Buffer.from(fetched.PublicKey ?? new Uint8Array()),
  format: "der",
  type: "spki",
});

console.log(
  verify("sha256", document, publicKey, signed.Signature ?? new Uint8Array()),
); // true
```

A digest of the wrong length for the signing algorithm is refused with `ValidationException`.

### Verifying outside KMS

`GetPublicKey` returns the public key as DER `SubjectPublicKeyInfo`, the encoding real KMS returns.
A verifier that never sees the simulator accepts a signature made in it.

```typescript sim-kms-public-key
/**
 * Verifying a simulated KMS signature outside KMS, with its public key.
 */

import { createPublicKey, verify } from "node:crypto";

import {
  CreateKeyCommand,
  GetPublicKeyCommand,
  SignCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({
    KeySpec: "ECC_NIST_P256",
    KeyUsage: "SIGN_VERIFY",
  }),
);

const message = Buffer.from("order-1234", "utf8");

const signed = await kms.sign(
  new SignCommand({
    KeyId: created.KeyMetadata?.Arn,
    Message: message,
    SigningAlgorithm: "ECDSA_SHA_256",
  }),
);

const fetched = await kms.getPublicKey(
  new GetPublicKeyCommand({ KeyId: created.KeyMetadata?.Arn }),
);

const publicKey = createPublicKey({
  key: Buffer.from(fetched.PublicKey ?? new Uint8Array()),
  format: "der",
  type: "spki",
});

console.log(
  verify("sha256", message, publicKey, signed.Signature ?? new Uint8Array()),
); // true
```

ECDSA signatures are DER encoded, and RSASSA-PSS signatures use a salt the length of the digest,
both matching what KMS produces. `GetPublicKey` against a symmetric key is
`UnsupportedOperationException`, since there is no public key to hand out.

## Message authentication codes

A key with `KeyUsage: GENERATE_VERIFY_MAC` holds an HMAC secret. Its spec is `HMAC_224`, `HMAC_256`,
`HMAC_384` or `HMAC_512`, and each has the one algorithm its size names.

```typescript sim-kms-mac
/**
 * Generating and verifying a MAC with a simulated HMAC KMS key.
 */

import {
  CreateKeyCommand,
  GenerateMacCommand,
  VerifyMacCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsInvalidMacException } from "@kensio/yulin/kms";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({
    KeySpec: "HMAC_256",
    KeyUsage: "GENERATE_VERIFY_MAC",
  }),
);
const KeyId = created.KeyMetadata?.KeyId;

const generated = await kms.generateMac(
  new GenerateMacCommand({
    KeyId,
    Message: Buffer.from("order-1234", "utf8"),
    MacAlgorithm: "HMAC_SHA_256",
  }),
);

try {
  await kms.verifyMac(
    new VerifyMacCommand({
      KeyId,
      Message: Buffer.from("order-9999", "utf8"),
      Mac: generated.Mac,
      MacAlgorithm: "HMAC_SHA_256",
    }),
  );
} catch (error) {
  // A MAC over another message fails the request.
  console.log(error instanceof SimKmsInvalidMacException); // true
}
```

## Key policies and IAM

Every key has a key policy. An identity policy granting `kms:Decrypt` works only when the key policy
also permits the caller:

- A statement naming the caller grants access outright. A role with no permissions of its own can
  still use the key.
- A statement naming the account root only delegates to that account's IAM. The caller still needs
  an identity policy allowing the action. The default key policy is of this kind.

A refused request throws `SimKmsAccessDeniedException`, named `AccessDeniedException` as on real
KMS rather than IAM's `AccessDenied`. Parameter Store and Secrets Manager pass it on unchanged when
KMS refuses a request they make for the caller.

```typescript sim-kms-key-policy
/**
 * A simulated KMS key policy deciding who can use the key.
 */

import { CreateRoleCommand } from "@aws-sdk/client-iam";
import { CreateKeyCommand, EncryptCommand } from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsAccessDeniedException } from "@kensio/yulin/kms";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "Encrypter",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${accountId}:root` },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

// A key policy naming the Role directly, with no delegation to the Account.
const created = await simAws.kms().createKey(
  new CreateKeyCommand({
    Policy: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { AWS: role.Role.Arn },
          Action: "kms:Encrypt",
          Resource: "*",
        },
      ],
    }),
  }),
);

// The Role can encrypt, with no identity policy of its own.
await simAws.kms().encrypt(
  new EncryptCommand({
    KeyId: created.KeyMetadata?.Arn,
    Plaintext: Buffer.from("hunter2", "utf8"),
  }),
  { caller: { kind: "arn", arn: role.Role.Arn } },
);

// The Account root cannot, because this key policy does not admit it.
try {
  await simAws.kms().encrypt(
    new EncryptCommand({
      KeyId: created.KeyMetadata?.Arn,
      Plaintext: Buffer.from("hunter2", "utf8"),
    }),
  );
} catch (error) {
  console.log(error instanceof SimKmsAccessDeniedException); // true
}
```

Replacing a key policy with `PutKeyPolicyCommand` can lock an account out of its own key, as it can
on real KMS.

### Condition keys

Key policies and IAM policies can both use these KMS condition keys:

- `kms:EncryptionContext:<key>` and `kms:EncryptionContextKeys`, for a request with an encryption
  context. On `ReEncrypt` each half of the request supplies its own.
- `kms:EncryptionAlgorithm`, `kms:SigningAlgorithm`, `kms:MessageType` and `kms:MacAlgorithm`, for the
  operations taking them
- `kms:RequestAlias`, for a cryptographic operation, `DescribeKey` or `GetPublicKey` naming the key by
  an alias
- `kms:KeySpec`, `kms:KeyUsage`, `kms:KeyOrigin` and `kms:MultiRegion`, for `CreateKey` and any request
  on a key
- `kms:RotationPeriodInDays`, for `EnableKeyRotation`. A request without a period supplies 365.
- `kms:CallerAccount` and `kms:ViaService`, for any request on a key

```typescript sim-kms-encryption-context-condition
/**
 * Limiting a Role to one tenant's ciphertexts by encryption context.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateKeyCommand, EncryptCommand } from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsAccessDeniedException } from "@kensio/yulin/kms";

const simAws = new SimAws();

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "AcmeEncrypter",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${simAws.defaultAccountId}:root` },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "AcmeEncrypter",
    PolicyName: "EncryptForAcme",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "kms:Encrypt",
        Resource: "*",
        Condition: {
          StringEquals: { "kms:EncryptionContext:tenant": "acme" },
        },
      },
    }),
  }),
);

const created = await simAws.kms().createKey(new CreateKeyCommand({}));

try {
  await simAws.kms().encrypt(
    new EncryptCommand({
      KeyId: created.KeyMetadata?.Arn,
      Plaintext: Buffer.from("hunter2", "utf8"),
      EncryptionContext: { tenant: "other" },
    }),
    { caller: { kind: "arn", arn: Role.Arn } },
  );
} catch (error) {
  console.log(error instanceof SimKmsAccessDeniedException); // true
}
```

## AWS managed keys and `kms:ViaService`

An alias beginning with `alias/aws/` names an AWS managed key. Yulin creates that key when it is
first referenced and applies AWS-managed-key policy behavior:

- Use of the key is allowed to any principal in the owning account, but only when `kms:ViaService`
  names the service that owns the key, such as `ssm.us-east-1.amazonaws.com` for `aws/ssm`.
- The account root can read the key's metadata.

A role cannot use an AWS managed key by calling KMS directly, even when its identity policy grants
`kms:Decrypt`.

`kms:ViaService` is set by the service making the call on the caller's behalf. Sim SSM does this for
`SecureString` parameters. Code calling simulated KMS directly sets it with the `viaService` request
option, naming the service on its own (`ssm`), since the region is the key's.

The first statement above allows the request outright, so nothing further is asked of the caller. A
role holding `ssm:GetParameter` and nothing on KMS reads a decrypted `SecureString` under `aws/ssm`,
because Parameter Store supplies the `kms:ViaService` value the policy wants (see
[Sim SSM](../ssm/README.md#the-awsssm-managed-key-allows-the-read-itself)).

A service that passes the caller's own KMS permissions on rather than its own sets
`withCallerPermissions` alongside `viaService`. A request carrying that option is allowed only where
IAM allows the caller the KMS action too, and a key policy naming the caller still allows it on its
own. No simulated service sets it.

```typescript sim-kms-aws-managed-key
/**
 * An AWS managed key, usable only through the service that owns it.
 */

import { EncryptCommand, GetKeyPolicyCommand } from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsAccessDeniedException } from "@kensio/yulin/kms";

const simAws = new SimAws();

// A request reaching the key through Systems Manager, as Parameter Store makes
// it. No KMS permission is involved.
const encrypted = await simAws.kms().encrypt(
  new EncryptCommand({
    KeyId: "alias/aws/ssm",
    Plaintext: Buffer.from("hunter2", "utf8"),
  }),
  { viaService: "ssm" },
);

console.log(encrypted.KeyId); // the ARN of the aws/ssm key

// The same request made directly is denied, whatever IAM allows.
try {
  await simAws.kms().encrypt(
    new EncryptCommand({
      KeyId: "alias/aws/ssm",
      Plaintext: Buffer.from("hunter2", "utf8"),
    }),
  );
} catch (error) {
  console.log(error instanceof SimKmsAccessDeniedException); // true
}

// Reading the key's metadata is allowed, because that much is delegated.
const policy = await simAws
  .kms()
  .getKeyPolicy(new GetKeyPolicyCommand({ KeyId: "alias/aws/ssm" }));

console.log(policy.Policy); // the via-service-scoped policy
```

A key policy of your own can use `kms:ViaService` too, with the ordinary condition operators, and it
matches for requests carrying the option. A request that names no service has no value for the key,
and a condition on it stays unmatched.

## Naming a key

`KeyId` accepts a key ID, key ARN, alias name such as `alias/app-key`, or alias ARN.

A key ARN or alias ARN naming another account or region resolves to no key at all. Its identifier is
never read out and looked up locally. A foreign ARN cannot reach a key that happens to share an
identifier.

Aliases beginning `alias/aws/` are reserved for AWS managed keys. `CreateAlias` refuses to create
one, but referencing one brings the key into existence, the way an AWS managed key appears on real
AWS when a service first needs it.

```typescript sim-kms-aliases
/**
 * Naming a simulated KMS key by alias.
 */

import {
  CreateAliasCommand,
  CreateKeyCommand,
  DescribeKeyCommand,
  EncryptCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(new CreateKeyCommand({}));
await kms.createAlias(
  new CreateAliasCommand({
    AliasName: "alias/app-key",
    TargetKeyId: created.KeyMetadata?.KeyId,
  }),
);

// The alias reaches the same key as its ID or ARN would.
await kms.encrypt(
  new EncryptCommand({
    KeyId: "alias/app-key",
    Plaintext: Buffer.from("hunter2", "utf8"),
  }),
);

// An AWS managed key appears the first time its alias is referenced.
const managed = await kms.describeKey(
  new DescribeKeyCommand({ KeyId: "alias/aws/s3" }),
);

console.log(managed.KeyMetadata?.KeyManager); // "AWS"
```

`UpdateAlias` points an existing alias at another key. The two keys must have the same key usage, and
both must be symmetric or both asymmetric. Yulin refuses any other pair with
`KMSInvalidStateException`. The caller needs `kms:UpdateAlias` on both keys. A key pending deletion
cannot take an alias. `TargetKeyId` is a key ID or ARN, and another alias is refused as
`NotFoundException`.

## Tagging a key

`CreateKey` takes `Tags`, and `TagResource`, `UntagResource` and `ListResourceTags` change and read
them afterwards. A KMS tag is a `TagKey` and a `TagValue`. The tag commands name the key by its ID or
ARN, and an alias is refused as `NotFoundException`. A key pending deletion keeps its tags and still
lists them, and tagging or untagging it is `KMSInvalidStateException`. An AWS managed key's policy
grants nobody tagging, so tagging one is refused as access denied.

A tag key runs from 1 to 128 characters and a value to 256. A key under the reserved `aws:` prefix
is `TagException`. A key holds at most 50 tags, and a request that would leave it holding more is
`LimitExceededException`. A refused request leaves the tags as they were.

A request on a key carries its tags to IAM as `aws:ResourceTag/<key>`. `CreateKey` and
`TagResource` carry the tags they set as `aws:RequestTag/<key>` and their keys as `aws:TagKeys`, and
`UntagResource` carries the keys it removes as `aws:TagKeys`. Creating a key with tags needs
`kms:TagResource` as well as `kms:CreateKey`.

```typescript sim-kms-tags
/**
 * Tagging a key and deciding an encryption on its tags.
 */

import {
  CreateKeyCommand,
  EncryptCommand,
  ListResourceTagsCommand,
  TagResourceCommand,
} from "@aws-sdk/client-kms";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultAccountId: "123456789012" });

const created = await simAws
  .kms()
  .createKey(
    new CreateKeyCommand({ Tags: [{ TagKey: "team", TagValue: "orders" }] }),
  );
const KeyId = created.KeyMetadata?.KeyId;

await simAws.kms().tagResource(
  new TagResourceCommand({
    KeyId,
    Tags: [{ TagKey: "stage", TagValue: "test" }],
  }),
);

const listed = await simAws
  .kms()
  .listResourceTags(new ListResourceTagsCommand({ KeyId }));

console.log(listed.Tags);
// [ { TagKey: 'team', TagValue: 'orders' }, { TagKey: 'stage', TagValue: 'test' } ]

await simAws.iam().createRole({
  input: {
    RoleName: "OrdersEncrypter",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: "arn:aws:iam::123456789012:root" },
        Action: "sts:AssumeRole",
      },
    }),
  },
});

// The key's default policy delegates to IAM, so this identity policy is
// what decides.
await simAws.iam().putRolePolicy({
  input: {
    RoleName: "OrdersEncrypter",
    PolicyName: "EncryptWithOwnTeam",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "kms:Encrypt",
        Resource: "*",
        Condition: { StringEquals: { "aws:ResourceTag/team": "orders" } },
      },
    }),
  },
});

const encrypted = await simAws
  .kms()
  .encrypt(
    new EncryptCommand({ KeyId, Plaintext: new TextEncoder().encode("hi") }),
    {
      caller: {
        kind: "arn",
        arn: "arn:aws:iam::123456789012:role/OrdersEncrypter",
      },
    },
  );

console.log(encrypted.KeyId === created.KeyMetadata?.Arn); // true
```

## Key state and deletion

A key can be disabled and re-enabled later. A disabled key stays present, and refuses to be used.

`ScheduleKeyDeletion` sets a recovery window from 7 to 30 days, defaulting to 30. During that window
the key cannot be used but can be recovered with
`CancelKeyDeletion`. Cancelling leaves the key disabled. Re-enabling it is a separate step.

A disabled key fails cryptographic operations with `DisabledException`. A key pending deletion fails
with `KMSInvalidStateException`. The two are distinct. One means the key can be enabled again, the
other that it is on its way out.

When simulated time reaches the end of the window, the key and its aliases are deleted. A ciphertext
made under the key can never be decrypted after that.

```typescript sim-kms-key-deletion
/**
 * Watching a scheduled key deletion complete.
 */

import {
  CreateKeyCommand,
  DescribeKeyCommand,
  ScheduleKeyDeletionCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsNotFoundException } from "@kensio/yulin/kms";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(new CreateKeyCommand({}));
const KeyId = created.KeyMetadata?.KeyId;

await kms.scheduleKeyDeletion(
  new ScheduleKeyDeletionCommand({ KeyId, PendingWindowInDays: 7 }),
);

const pending = await kms.describeKey(new DescribeKeyCommand({ KeyId }));
console.log(pending.KeyMetadata?.KeyState); // "PendingDeletion"

await simAws.clock().advanceBy({ days: 7 });

try {
  await kms.describeKey(new DescribeKeyCommand({ KeyId }));
} catch (error) {
  console.log(error instanceof SimKmsNotFoundException); // true
}
```

## Rotating a key

`EnableKeyRotation` rotates a symmetric key every 365 days, or on a `RotationPeriodInDays` from 90 to
2,560. The period counts from the call. Rotation happens when simulated time reaches the date
`GetKeyRotationStatus` reports as `NextRotationDate`.

A rotated key encrypts with new material and keeps the old. Its key ID, ARN, policy and aliases stay
the same, and ciphertexts made before the rotation still decrypt.

```typescript sim-kms-key-rotation
/**
 * Rotating a key, then decrypting a value encrypted before the rotation.
 */

import {
  CreateKeyCommand,
  DecryptCommand,
  EnableKeyRotationCommand,
  EncryptCommand,
  ListKeyRotationsCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(new CreateKeyCommand({}));
const KeyId = created.KeyMetadata?.KeyId;

await kms.enableKeyRotation(
  new EnableKeyRotationCommand({ KeyId, RotationPeriodInDays: 90 }),
);

const encrypted = await kms.encrypt(
  new EncryptCommand({ KeyId, Plaintext: Buffer.from("hunter2", "utf8") }),
);

await simAws.clock().advanceBy({ days: 90 });

const listed = await kms.listKeyRotations(
  new ListKeyRotationsCommand({ KeyId }),
);
console.log(listed.Rotations.length); // 1
console.log(listed.Rotations[0]?.RotationType); // "AUTOMATIC"

const decrypted = await kms.decrypt(
  new DecryptCommand({ CiphertextBlob: encrypted.CiphertextBlob }),
);
console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
```

`RotateKeyOnDemand` rotates a key at once and leaves the automatic schedule alone. A key takes 25 of
these, and the next is `LimitExceededException`. One asked for within 20 minutes of an automatic
rotation is `ConflictException`.

A disabled key keeps its schedule and does not rotate. If a rotation came due in the meantime,
`EnableKey` rotates the key straight away. A key pending deletion does not rotate, and reports
`KeyRotationEnabled` as `false` until the deletion is cancelled.

An AWS managed key rotates every 365 days, and its rotation cannot be changed. The rotation commands
refuse an asymmetric or HMAC key with `UnsupportedOperationException`. They take a key ID or key ARN, and
refuse an alias as `NotFoundException`.

## Scoping

KMS keys belong to an account and a region, as they do on real AWS. A key created in one region
cannot be found or used from another, and a ciphertext produced under it cannot be decrypted
elsewhere.

```typescript sim-kms-scoping
/**
 * Simulated KMS keys are scoped to an account and region.
 */

import { CreateKeyCommand, DescribeKeyCommand } from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsNotFoundException } from "@kensio/yulin/kms";

const simAws = new SimAws();

const created = await simAws
  .account("222222222222")
  .region("eu-west-2")
  .kms()
  .createKey(new CreateKeyCommand({}));

try {
  await simAws
    .account("222222222222")
    .region("us-east-1")
    .kms()
    .describeKey(new DescribeKeyCommand({ KeyId: created.KeyMetadata?.Arn }));
} catch (error) {
  console.log(error instanceof SimKmsNotFoundException); // true
}
```

## Deploying a key from CloudFormation

Simulated CloudFormation creates a key from an `AWS::KMS::Key` resource and points an
`AWS::KMS::Alias` at it, in the stack's account and region. The key comes out of the same `CreateKey`
path an SDK caller uses, with real key material. A `KeyPolicy` the template declares becomes the key
policy. Omitting `KeyPolicy` gets the default root-delegation policy, as `CreateKey` with no
`Policy` does.

`Ref` on the key gives its key ID, as on real AWS, and `Fn::GetAtt` gives `Arn` or `KeyId`. `Ref` on
the alias gives the alias name, such as `alias/app-key`, and an alias name is itself usable as a
`KeyId`. So a property wanting a key ID takes the `Ref`, while an IAM policy resource wanting the
key needs `Fn::GetAtt … Arn`.

```typescript sim-kms-cloudformation-key
/**
 * Deploying a KMS key and alias from a CloudFormation template, then
 * encrypting through the alias the template created.
 */

import { DecryptCommand, EncryptCommand } from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "app-stack",
  template: {
    Resources: {
      AppKey: {
        Type: "AWS::KMS::Key",
        Properties: { Description: "Application data key" },
      },
      AppKeyAlias: {
        Type: "AWS::KMS::Alias",
        Properties: {
          AliasName: "alias/app-key",
          TargetKeyId: { Ref: "AppKey" },
        },
      },
    },
    Outputs: {
      KeyArn: { Value: { "Fn::GetAtt": ["AppKey", "Arn"] } },
    },
  },
});
await stack.waitForDeployComplete();

const kms = simAws.kms();

const encrypted = await kms.encrypt(
  new EncryptCommand({
    KeyId: "alias/app-key",
    Plaintext: Buffer.from("hunter2", "utf8"),
  }),
);

const decrypted = await kms.decrypt(
  new DecryptCommand({ CiphertextBlob: encrypted.CiphertextBlob }),
);

console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
console.log(stack.output("KeyArn")); // "arn:aws:kms:...:key/..."
```

A property asking for behaviour Yulin leaves out still deploys. The key is created without it, and
the property is recorded in
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without).
The template deploys, and the record says what the key leaves out. `MultiRegion` is recorded that
way, and the key exists in one region. A key declaring `Tags` is created with them.

`EnableKeyRotation` and `RotationPeriodInDays` go through the `EnableKeyRotation` command, and the key
rotates as one enabled through the SDK does. Deleting the stack schedules the key for deletion after
the `PendingWindowInDays` in the template, or 30 days without one. A key whose rotation or disabling
is refused fails the stack, and is scheduled for deletion where the deployer is allowed to.

A `KeySpec` or `KeyUsage` pair simulated KMS has no model for, or an `Origin` other than `AWS_KMS`,
is refused by `CreateKey` in the same terms it refuses an SDK caller, since there is no key to
create at all. `Enabled: false` is supported, and deploys a key that is disabled from the moment it
exists.

## Inside a simulated Lambda handler

Function code requiring `@aws-sdk/client-kms` is routed into the same simulated AWS environment, with
the function's execution role as the caller. A handler that decrypts a value therefore has to be
allowed to, by both the key policy and the role's identity policy, the same as on real AWS. See
[simulated Lambda](https://yulinsim.dev/services/lambda/) for how function code and execution roles work.

## Supported operations

- `CreateKeyCommand`, for symmetric encryption keys, RSA encryption keys, RSA and ECC signing keys,
  and HMAC keys
- `DescribeKeyCommand`, `UpdateKeyDescriptionCommand` and `ListKeysCommand`
- `GetKeyPolicyCommand` and `PutKeyPolicyCommand`
- `EncryptCommand`, `DecryptCommand` and `ReEncryptCommand`, including encryption context
- `GenerateDataKeyCommand` and `GenerateDataKeyWithoutPlaintextCommand`, by `KeySpec` or
  `NumberOfBytes`
- `GenerateRandomCommand`
- `SignCommand` and `VerifyCommand`, with `RAW` and `DIGEST` messages
- `GenerateMacCommand` and `VerifyMacCommand`
- `GetPublicKeyCommand`, for any key pair
- `EnableKeyRotationCommand`, `DisableKeyRotationCommand`, `GetKeyRotationStatusCommand`,
  `RotateKeyOnDemandCommand` and `ListKeyRotationsCommand`
- `CreateAliasCommand`, `UpdateAliasCommand`, `DeleteAliasCommand` and `ListAliasesCommand`, including
  AWS managed key aliases
- `Limit`, `Marker` and `NextMarker` on every list command, and the SDK paginators that use them
- `EnableKeyCommand`, `DisableKeyCommand`, `ScheduleKeyDeletionCommand`, `CancelKeyDeletionCommand`
- `TagResourceCommand`, `UntagResourceCommand` and `ListResourceTagsCommand`, with tags reaching IAM
  as `aws:ResourceTag/<key>`
- Key policy evaluation by simulated IAM
- Key ARNs, key IDs, alias names and alias ARNs as interchangeable ways to name a key
- The `AWS::KMS::Key` and `AWS::KMS::Alias` CloudFormation resources
- Calls made from inside a simulated Lambda handler, authorized as the function's execution role
- All of these operations over HTTP, through [`serveSimAws`](https://yulinsim.dev/serve/)

## Limitations

- Key agreement and `DeriveSharedSecret` are left out, along with `GenerateDataKeyPair`. So are the
  SM2, Edwards curve, ML-DSA and ML-KEM key specs. `CreateKey` refuses a spec or usage it has no key
  for.
- `Sign` and `Verify` refuse the `EXTERNAL_MU` and `PRE_HASH` message types. They belong to key specs
  that are left out.
- Cryptographic operations refuse `DryRun`, `GrantTokens` and `Recipient` by name. `CreateKey` refuses
  `MultiRegion`, `CustomKeyStoreId` and `XksKeyId`.
- Generating an RSA key pair is real key generation. An `RSA_4096` key costs a second or so of test
  time. The ECC specs are effectively free.
- Imported key material and custom key stores are left out. `Origin` other than `AWS_KMS` is
  refused.
- Grants (`CreateGrant` and friends) are left out.
- A rotation has finished by the time `RotateKeyOnDemand` answers. Real KMS rotates the key in the
  background shortly afterwards.
- `Encrypt`, `Decrypt`, `ReEncrypt` and the data key commands leave out the key material IDs that real
  KMS adds to some of their responses.
  `DescribeKey` reports `CurrentKeyMaterialId`, and `ListKeyRotations` reports the ID behind each
  rotation.
- A Multi-Region key comes out as an ordinary key in one region. An `AWS::KMS::Key` declaring
  `MultiRegion: true` deploys that way, and the property is recorded.
- `AWS::KMS::Key` accepts but ignores `BypassPolicyLockoutSafetyCheck`. Simulated KMS applies no
  policy lockout safety check to bypass.
- An `AWS::KMS::Alias` retargeted by a stack update is deleted and created again pointing at the new
  key, because a stack update replaces a changed resource. Real CloudFormation updates the alias in
  place.
- An alias command is authorized against the keys it involves. Real KMS also checks the action against
  the alias ARN.
- An `AWS::KMS::ReplicaKey` in a template is skipped, and the rest of the stack deploys.
- A key's tags reach a key policy as well as an IAM policy. Real KMS supports `aws:ResourceTag` in
  IAM policies only, so a key policy statement conditioned on one matches here and fails to match
  on AWS. A tag change also takes effect at once, where AWS documents up to five minutes before it
  affects authorization.
- `kms:ReEncryptOnSameKey`, `kms:ResourceAliases` and the grant condition keys are left out, as is any
  other KMS condition key missing from [Condition keys](#condition-keys). A request carries no value for
  one. `StringEquals` on it never matches, while `StringNotEquals`, `ForAllValues` and the `IfExists`
  operators always do.
- The service an AWS managed key belongs to is taken from its alias. `alias/aws/ebs` is scoped to
  `ebs.<region>.amazonaws.com`. Real AWS scopes that one to EC2. The two agree for every service
  Yulin simulates.
- Key material lives in process memory for the lifetime of the `SimAws` instance. Anything sharing
  the process can reach it.
- Sim SSM encrypts `SecureString` parameters with simulated keys, checking `kms:Encrypt` and
  `kms:Decrypt`, and sim Secrets Manager encrypts every secret version, checking
  `kms:GenerateDataKey` and `kms:Decrypt`. No other simulated service uses simulated keys. Sim S3,
  sim DynamoDB and sim Lambda environment variables leave them alone, and skip the `kms:Decrypt`
  check.
