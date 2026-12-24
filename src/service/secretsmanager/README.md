# Simulated Secrets Manager implementation

This directory contains the simulated Secrets Manager service implementation.

The guiding decision here is that the ARN suffix is real. Real Secrets Manager appends a hyphen and
six random characters to the secret name in its ARN, and that single detail is what breaks more IAM
policies than anything else in the service. Generating it means a policy that works against this
simulation is one that would work on real AWS, and a policy naming the bare ARN fails here rather
than in a deployment.

## Entry points

- `sim-secrets-manager.ts` is the main in-memory service object for one account/region scope.
- `index.ts` exports the public Secrets Manager simulator API for `@kensio/yulin/secretsmanager`.

A `SimSecretsManager` instance owns a `SimSecretsManagerSecretStore` holding its secrets. The
simulator is scoped to an account and region because real secrets are: a secret ARN names its
region, and a secret name is unique within one account and region rather than globally.

## Secret model

Secret state lives under `secret/`.

`SimSecretsManagerSecret` is the stored resource: its ARN, its metadata, its versions and its
deletion state. Deletion state belongs to the secret rather than to the store because it is the
secret that behaves differently once it is scheduled — still describable, still restorable, still
holding its name, but refusing to be read or written.

`SimSecretsManagerSecretArn` builds the ARN and owns the random suffix. It also answers whether a
resource part from a full or partial ARN names this secret, which is what makes both forms
interchangeable without each caller knowing the difference.

`SimSecretsManagerSecretName` validates a name. AWS advises against a name ending in a hyphen and six
characters, because its partial ARN looks like a full one. The store reads such an ARN as a full ARN
and finds no secret. The friendly name and the full ARN both resolve.

`SimSecretsManagerSecretVersions` owns the staging label rules, which are the interesting part of
the data model: a label names exactly one version at a time, and making a version current demotes
the one that was to `AWSPREVIOUS` while whatever held `AWSPREVIOUS` loses it.

`SimSecretsManagerSecretValue` holds one content field rather than two optional ones, so the
invariant that a version is either text or binary and never both is true by construction. It is the
plaintext form: a request carries one in, and a read hands one back, but nothing stores one.

`SimSecretsManagerEncryptedValue` is what a version does store. Encryption is envelope encryption,
as it is on real Secrets Manager: `SimSecretsManagerValueEncryption` asks KMS for a data key per
version, `SimSecretsManagerValueCipher` encrypts the value with the plaintext copy, and the
encrypted copy is kept beside the ciphertext. That is why a write needs `kms:GenerateDataKey` and a
read needs `kms:Decrypt`, rather than the `kms:Encrypt` a direct encryption would ask for. The
encrypted data key names the KMS key that made it, so a version stays readable after the secret is
pointed at a different key.

The encryption context is `SecretARN` and `SecretVersionId`, which real Secrets Manager binds too.
KMS binds it to the data key, so a data key lifted out of one version cannot be recovered as
another, and the cipher out here needs no binding of its own.

An encrypted value also keeps a digest of its plaintext. A repeated `ClientRequestToken` is a no-op
when it carries the same value and a failure when it does not, and the two have to be told apart
without the stored one being readable: decrypting it would need a `kms:Decrypt` that real AWS does
not ask a writer for. The digest is a modelling shortcut rather than a security boundary, which is
the same footing as key material living in process memory.

`SimSecretsManagerSecretStore` owns `SecretId` resolution and name availability.
`SimSecretsManagerSecretIdParser` is the part that turns the three forms a `SecretId` can take into
the resource part it names, refusing an ARN belonging to another account or region rather than
reading a name out of it.

`SimSecretsManagerSecretExpiry` schedules the removal that ends a recovery window, on the
simulation's clock rather than the host's. This is what makes advancing simulated time free the
name up again, which is the behaviour a redeployed stack actually depends on.

`SimSecretsManagerVersionWriter` is shared by every write. `CreateSecret`, `PutSecretValue` and
`UpdateSecret` all end in the same place — a new version carrying the encrypted value, labelled
`AWSCURRENT` unless told otherwise — so keeping it in one collaborator is what stops the three
commands drifting apart on staging labels, on request-token idempotency or on which key the value is
encrypted under. The key comes in with the write rather than being read off the secret, because
`UpdateSecret` can change the key and the value in one request and the new version belongs to the
new key.

## Command handling

AWS SDK-style operations are implemented under `command/`, grouped by the collaborators they share
rather than one class per command, so the `SimSecretsManager` facade stays a delegation:

- `command/secret/` — `CreateSecret`, `DescribeSecret` and `UpdateSecret`; the deletion lifecycle
  commands; `ListSecrets` with its filters; the shared metadata view both describe and list report
- `command/value/` — `GetSecretValue`, `BatchGetSecretValue` and `PutSecretValue`
- `command/version/` — `ListSecretVersionIds` and `UpdateSecretVersionStage`
- `command/rotation/` — `RotateSecret` and `CancelRotateSecret`
- `command/policy/` — the four resource policy commands
- `command/tag/` — `TagResource` and `UntagResource`
- `command/random/` — `GetRandomPassword`
- `command/authorize/` — the shared IAM authorizer, and the condition keys it supplies
- `command/sim-secrets-manager-command.types.ts` — the command types gathered for the facade

Input validation that is a rule in its own right lives beside the model it belongs to rather than
inside a handler: `SimSecretsManagerDeletionSchedule` for the recovery window and its contradiction
with `ForceDeleteWithoutRecovery`, and `SimSecretsManagerSecretName` for the name.

As elsewhere, implementation code under `src/` does not import real AWS SDK packages. The structural
command types in `*.command.ts` match the SDK shapes closely enough for callers to pass real SDK
command instances.

## Authorization

`SimSecretsManagerAuthorizer` splits requests two ways, as real Secrets Manager does:

- operations on a secret authorize the real IAM action against that secret's full ARN, suffix and
  all;
- `ListSecrets`, `BatchGetSecretValue` and `GetRandomPassword` authorize against `*`. Real Secrets
  Manager gives those actions no resource-level permissions.

The KMS call a value makes is authorized separately, by KMS, as the same caller. A secret under a
customer managed key therefore needs `kms:GenerateDataKey` to write and `kms:Decrypt` to read, on top
of the Secrets Manager permission. A secret under the `aws/secretsmanager` managed key needs neither,
because the calls carry `kms:ViaService` and that key's policy admits the account's principals
reaching it through this service. Both are what real AWS asks for, and the second is why the common
case stays as convenient as it was before anything was encrypted.

A secret's resource policy goes into the IAM decision for every request on it. Simulated IAM then
applies its cross-account rule, and both accounts have to allow the request.

`sdk/` owns the routing of SDK commands. A command whose `SecretId` is an ARN in another account of
the same region goes to that account's `SimSecretsManager`. The router sends the caller along
explicitly, because the owner would otherwise take a request with no caller as its own account's.
A request with no caller goes as the simulation's default caller, or as the requesting account's
root. Methods called directly on a `SimSecretsManager` stay in their own scope.

## Rotation

Rotation lives under `rotation/`.

- `SimSecretsManagerRotation` is a secret's rotation configuration and state. `lastFailure` is there
  for tests, because `RotateSecret` answers before the function runs.
- `SimSecretsManagerRotator` starts rotations, and `SimSecretsManagerRotationRunner` works through
  the steps on the background scheduler.
- `SimSecretsManagerRotationTimer` waits for rotation windows on simulated time. It also re-arms a
  schedule in `AutomaticallyAfterDays` when the current value is written.
- `SimSecretsManagerRotationRules` and the schedule modules read `RotationRules` and work out when
  windows open and close.
- `SimSecretsManagerRotationFunctions` is the interface the rotator invokes functions through. The
  service factory supplies the simulated Lambda implementation.

`AWSPENDING` on a version without `AWSCURRENT` marks an unfinished rotation. `RotateSecret` refuses to
start another one, and the next scheduled window resumes that version with the same token.

## CloudFormation

`cfn/` owns `AWS::SecretsManager::*`, resolved into the CloudFormation engine by
`sim-cfn-service-resolver.ts`. `cfn/secret/` deploys `Secret`. `cfn/attachment/` deploys
`RotationSchedule`, `ResourcePolicy` and `SecretTargetAttachment`, each of which sets something on an
existing secret. A changed attachment is replaced. Deleting the old one takes its setting off the
secret, and creating the new one puts the changed setting on.

A rotation schedule with no simulated function to run is reported as unsupported, and the engine
skips it.

`SimCfnSecretsManagerSecretResource` goes through the ordinary `CreateSecret` command rather than
building a secret directly, so a secret a template deployed is the same thing an SDK caller would
have got, name validation and ARN suffix included. Property reading lives in
`SimCfnSecretsManagerSecretProperties`, which owns the one rule worth stating in a single place: a
template supplies a value or asks for one to be generated, and declaring both is refused. A template
declaring neither creates a secret with no versions. A secret with no `Name` gets one from the stack name and the logical ID, through the shared
`SimCfnGeneratedResourceName`, trimmed to the same 512 characters `SimSecretsManagerSecretName`
enforces.

Password generation lives in `secret/generate/` rather than in `cfn/`, because it is Secrets Manager
behaviour rather than CloudFormation behaviour — `GetRandomPassword` uses the same rules under
the same option names. `SimSecretsManagerPasswordSpec` validates a request when it is described, so
a contradiction such as four required character types in a three-character password is refused
before anything is generated. The randomness is real rather than seedable: a test that wants the
generated value reads it back out of the simulation, as a deployed application does.

`SimCfnSecretsManagerSecretUpdater` is the update half, and is why a stack update leaves a secret
where it is. `Name` is the only property real CloudFormation replaces a secret for, and the only one
the updater reports as a replacement. Everything else goes through `UpdateSecret` against the
deployed secret. A new version is written only where the template asks for a different value.

Replacing a secret would also fail outright. `DeleteSecret` schedules the deletion and leaves the
name held for the recovery window. The secret taking its place would then ask for a name the deleted
one still has. A secret downstream of a replaced Resource still meets this, because the replacement
spread takes the claim back rather than applying the update against a Resource on its way out.

Tags and a dropped `KmsKeyId` are applied to the secret directly. CloudFormation applies a template
as the desired state, and `UpdateSecret` has no way to express that. It treats an omitted field as
unchanged, and it takes no tags.

`Ref` and `Fn::GetAtt … Id` both give the full ARN, through `SimSecretsManagerSecretCfn`. That
carries the random suffix, which is what makes a `Ref` into an IAM policy resource behave here the
way it does on real AWS.

`cfn/dynamic/` answers `{{resolve:secretsmanager:...}}` references. The resolver reads through the
ordinary `GetSecretValue` command. The version is decrypted through KMS as any other read decrypts
it, and the answer comes back as a promise. That promise is why a CloudFormation dynamic reference
resolver may return one at all. A reference resolves to a marker while a resource's properties
resolve around it, and the value replaces the marker afterwards.

`sim-cfn-secrets-manager-reference-body.ts` reads a reference body by shape, because splitting on
every colon over-splits it. A secret ARN carries six colons of its own and the four segments after
the secret id carry none. An ARN is therefore taken as seven parts, and whatever is left is the
segments.

## Divergences worth knowing

- A `KmsKeyId` is checked when a version is written under it, not when it is set on its own. An
  `UpdateSecret` that changes only the key accepts a key that does not exist; the next write of a
  value fails.
- A rotation runs as its window opens, and a failed one waits for the next scheduled window.
- `SecretTargetAttachment` leaves the database's connection details out of the secret.
- A version that has lost every staging label is kept rather than removed, so it stays readable by
  version id. It is left out of `VersionIdsToStages` either way.
- `ExcludeCharacters` that empties an included character type is refused rather than generating a
  password quietly missing a type it was told to include.
- A `{{resolve:secretsmanager:...}}` reference is a marker in the resolved string until Secrets
  Manager answers. An `Fn::Split` over one splits the marker.

The full list is in [docs/services/secretsmanager](../../../docs/services/secretsmanager/).
