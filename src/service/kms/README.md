# Simulated KMS implementation

This directory contains the simulated KMS service implementation.

The guiding decision here is that the cryptography is real. A simulated key holds real AES-256 key
material, or a real key pair, and every operation goes through Node.js's `crypto`, rather than a
stand-in that records what it was asked to encrypt. That costs almost nothing in a test suite and it
buys behaviour that would otherwise have to be hand-modelled: a ciphertext that cannot be read
without its key, an authentication tag that fails on tampering, an encryption context that has to
match, and a signature that verifies against the public key `GetPublicKey` hands out.

## Entry points

- `sim-kms.ts` is the main in-memory service object for one account/region scope.
- `index.ts` exports the public KMS simulator API for `@kensio/yulin/kms`.

A `SimKms` instance owns a `SimKmsKeyStore` holding its keys and aliases. The simulator is scoped to
an account and region, because real KMS keys are: a key ARN names its region, and a ciphertext
produced in one region cannot be decrypted in another.

## Key model

Key state lives under `key/`.

`SimKmsKey` is the stored resource: identifier, ARN, description, key manager, its policy, its key
material and its lifecycle. `SimKmsKeyLifecycle` holds the state and the rules about which
transitions are legal, so no command handler has to remember that a key pending deletion cannot be
enabled, or which of the two failures an unusable key produces.

`SimKmsKeyMaterial` is what a key holds and operates through. It declares every operation and
refuses each one by default, because that is how AWS answers one: an `Encrypt` against a signing key
is not an unknown operation, it is `InvalidKeyUsageException` on a key that cannot do it. Four
subclasses override what their usage allows.

`SimKmsSymmetricKeyMaterial` holds the AES-256 bytes and performs the cipher operations.
`SimKmsHmacKeyMaterial` holds a secret and makes MACs. `SimKmsSigningKeyMaterial` and
`SimKmsRsaEncryptionKeyMaterial` share a base holding a key pair. None of them exposes its private
material, mirroring the fact that real key material never leaves KMS. That is a modelling
choice, not a security boundary: this all runs in one process.

`key/spec/` is the third answer that used to be a constant. `SimKmsKeySpec` says what a key of one
spec can do: which usage it has, which algorithms it offers, and which Node key pair it needs.
`sim-kms-key-specs.ts` is the catalogue, and a spec absent from it is a spec `CreateKey` refuses.
An RSA name has two specs, one for signing and one for encryption, and `simKmsKeySpecFor` tells them
apart by usage. `SimKmsKeyType` resolves a requested spec and usage pair against that catalogue, and reports which
of the ways it can fail applies.

`key/rotation/` is what makes a symmetric key rotate. `SimKmsRotatingKeyMaterial` wraps one
`SimKmsSymmetricKeyMaterial` per version, encrypts with the newest and tries each of them to decrypt.
`SimKmsKeyRotation` holds the schedule and the limits on rotating by hand, and
`SimKmsKeyRotationTimer` waits for the next date on the background scheduler. A timer turn acts only
when the schedule it was started for is still the key's own. Disabling rotation or changing its
period needs no cancellation for that reason. `SimKmsKeyExpiry` deletes a key at the end of its
recovery window, with the same check on the deletion date.

`key/digest/` signs a digest the caller already computed. Node has no call for that. `crypto.sign`
hashes whatever it is given, even with no algorithm named. Each `SimKmsDigestScheme` builds the
signature from a lower-level operation:

- PKCS#1 v1.5 puts the digest in a DER `DigestInfo` and applies the private key with
  `privateEncrypt`.
- PSS does the RFC 8017 encoding itself, then applies the private key with no padding.
- ECDSA computes the signature with `BigInt` arithmetic. `ECDH` supplies the one curve
  multiplication signing needs. That multiplication gives only an x coordinate for a base point
  multiple, and verification needs the sum of two points. Verifying uses the private key KMS holds
  to turn the sum into a single multiple.

`sim-kms-digest-signing.iso.test.ts` checks every algorithm against Node's own verifier, which is
given the whole message. The arithmetic runs in variable time and is unfit for keys that matter
outside a test.

`SimKmsCiphertextBlob` encodes the opaque blob KMS hands back. Real blobs are opaque to the caller
but not to KMS, which is why `Decrypt` needs no `KeyId` for a symmetric key. The layout keeps that
property by carrying the key ARN alongside the initialisation vector, authentication tag and
ciphertext, behind a marker and a version byte so that arbitrary bytes are rejected rather than
misread.

`SimKmsEncryptionContextAad` serialises an encryption context into AES-GCM additional authenticated
data. This is the neatest correspondence in the service: the encryption context is non-secret, is
not stored in the ciphertext, and must match on decryption, which is precisely what AAD does. The
serialisation sorts by key, because the context is an unordered map on real KMS.

`SimKmsKeyStore` owns `KeyId` resolution. Every operation takes its target as a key ID, key ARN,
alias name or alias ARN, so resolving those four forms belongs in one place. It also materialises an
AWS managed key on first reference to a reserved `alias/aws/` name, which is how such a key comes
into existence on real AWS.

## Command handling

AWS SDK-style operations are implemented under `command/`, grouped by the collaborators they share
rather than one class per command, so the `SimKms` facade stays a delegation:

- `command/key/` — `CreateKey` and `DescribeKey`; `ListKeys`; the lifecycle commands; the key policy
  commands; `UpdateKeyDescription`
- `command/rotation/` — the commands that change a key's rotation, and the two that report it
- `command/crypto/` — `Encrypt`, `Decrypt` and `ReEncrypt`; the data key commands and
  `GenerateRandom`
- `command/mac/` — `GenerateMac` and `VerifyMac`
- `command/sign/` — `Sign`, `Verify` and `GetPublicKey`
- `command/alias/` — `CreateAlias`, `UpdateAlias` and `DeleteAlias`; `ListAliases`
- `command/authorize/` — the shared IAM authorizer, the condition values a request supplies, and
  `SimKmsKeyAccess`, which resolves a `KeyId` and authorizes the caller on it in one step
- `command/sim-kms-command.types.ts` — the command types gathered for the facade

Input validation that is a rule in its own right lives beside the commands that apply it, rather
than inside them: `SimKmsKeyType` for the key types this simulation models, `SimKmsPendingWindow`
for the deletion recovery window, `SimKmsDataKeySpec` for data key lengths, `SimKmsPolicyDocument`
for the JSON policy both `CreateKey` and `PutKeyPolicy` take, `SimKmsCiphertextKey` for finding the
key behind a ciphertext, `SimKmsSignedMessage` for the message `Sign` and `Verify` take, and
`simKmsRefuseUnsimulated` for parameters such as `GrantTokens` that would change the answer.

`simKmsKeyById` finds the key for the commands that take a key ID or ARN and refuse an alias.
`SimKmsPage` pages every listing.

`SimKmsRegistry` indexes the KMS facade of each account and region for one simulation, so a service
holding only a key ARN can reach the key it names. Simulated Route53 uses it to check the customer
managed key behind a DNSSEC key-signing key.

As elsewhere, implementation code under `src/` does not import real AWS SDK packages. The structural
command types in `*.command.ts` match the SDK shapes closely enough for callers to pass real SDK
command instances.

## CloudFormation

`cfn/` creates keys and aliases from `AWS::KMS::Key` and `AWS::KMS::Alias`. Both creators go
through the ordinary `CreateKey` and `CreateAlias` commands rather than building the stored objects
directly, so a template gets the same key material, the same policy handling and the same key-type
and alias-name refusals an SDK caller gets. `CreateKey` has no input for rotation or for
`Enabled: false`. `SimCfnKmsKeySettings` applies each one with its own command after creation, as real
CloudFormation does.

`SimCfnKmsUnsimulatedKeyProperties` is the counterweight to that reuse. Passing a property through
to `CreateKey` only fails closed for the properties `CreateKey` knows about. `MultiRegion` changes
what the key is, and it is recorded against the Resource. `Tags` goes through to `CreateKey`.

`Ref` and `Fn::GetAtt` behaviour lives with the other CloudFormation value adapters, in
`cloudformation/resource/cfn/kms/`. A key's `Ref` is its key ID rather than its ARN, and an alias
has no `Fn::GetAtt` attributes at all, which is refused rather than answered with the alias ARN.

## Key policies and IAM

KMS is the first service here whose resource policy is mandatory, and that needed a small addition
to simulated IAM.

Ordinarily a resource with no policy simply leaves the decision to the caller's identity policies.
A KMS key is not like that: it always has a policy, and an identity policy cannot reach the key
unless that policy admits the caller. `SimKmsAuthorizer` therefore passes the key policy as the
resource side and sets `requiresResourcePolicyAllow`, which selects
`SimIamMandatoryResourcePolicyRequirement` in the IAM authorization context.

That rule also has to tell apart the two ways a policy can admit a caller, because AWS does:

- a statement naming the caller grants access outright, which is why a key policy can make a key
  usable by a role with no permissions of its own;
- a statement naming the account root only delegates to that account's IAM, so an identity policy
  still has to allow the action.

`SimIamPrincipalMatch` carries that distinction out of the principal matcher, and
`SimIamAuthZAllowRequirement` combines the resulting rule with the one the caller's account implies.
Getting the second case wrong would be worse than not simulating key policies at all, since the
default key policy is exactly a root delegation: every key in the simulation would be usable by
every principal in its account.

The distinction is currently applied only where this rule is asked for. Other services' resource
policies still treat a root-principal match as an outright grant, which is looser than AWS. That is
a pre-existing divergence in shared IAM rather than something this service introduced, and fixing it
generally would change S3 bucket policy, Lambda function policy and role trust policy behaviour, so
it wants its own change.

Two KMS condition keys are supplied with every request on a key, and they are what makes an AWS managed key
behave like one. `SimKmsCallerAccountCondition` supplies `kms:CallerAccount`, which can only be
worked out once IAM has resolved the caller, so it reaches IAM through the `callerConditions` input
rather than the ordinary condition context. `SimKmsViaService` supplies `kms:ViaService` from the
`viaService` request option, set by a service calling KMS on a caller's behalf. It holds a service
name rather than an endpoint, and builds the endpoint with the key's own region, since a key is only
usable in its own region.

`SimKmsKeyPolicy.awsManaged` is the policy those two exist for. It is the policy real AWS gives an
AWS managed key: use of the key allowed to `*` conditioned on both keys, and a second statement
delegating only the key's metadata to the account. Nothing about using the key is delegated, so an
identity policy granting `kms:Decrypt` on such a key reaches nothing by itself, and a caller reaches
the key through the owning service. The first statement admits whoever the request came from and
allows the request outright, which is why a caller holding `ssm:GetParameter` and nothing on KMS
reads a `SecureString` under `aws/ssm`. `withCallerPermissions` is the option for a service passing
the caller's own permissions on instead, which then needs IAM to allow that caller too. No simulated
service sets it. The key factory builds the policy whenever a key is made for a service, which the
key store does on first reference to a reserved `alias/aws/` name.

Operations with no key to speak of, `CreateKey`, `ListKeys` and `ListAliases`, authorize against the
region's keys with identity policies alone, because real KMS gives those actions no resource-level
permissions.

`Decrypt` and `ReEncrypt` can authorize against a key the caller never named. The key comes out of
the ciphertext, and resolution has to happen before authorization can.
