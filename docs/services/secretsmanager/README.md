# Simulated Secrets Manager

Yulin simulates AWS Secrets Manager in memory. Secrets have encrypted versions and staging labels,
and simulated IAM authorizes every operation.

Secrets Manager-specific types are imported from the `@kensio/yulin/secretsmanager` subpath.

## Creating and reading a secret

```typescript sim-secrets-manager-create-and-read
/**
 * Creating a simulated secret and reading it back.
 */

import {
  CreateSecretCommand,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const secretsManager = simAws.secretsManager();

await secretsManager.createSecret(
  new CreateSecretCommand({
    Name: "db-creds",
    SecretString: JSON.stringify({ username: "app", password: "hunter2" }),
  }),
);

const read = await secretsManager.getSecretValue(
  new GetSecretValueCommand({ SecretId: "db-creds" }),
);

const credentials = JSON.parse(read.SecretString ?? "{}") as {
  password?: string;
};

console.log(credentials.password); // "hunter2"
```

`SecretString` and `SecretBinary` are mutually exclusive on write, and exactly one of them comes back
on read.

A `CreateSecret` request can leave both out. The secret then has no versions, and reading it fails
with `ResourceNotFoundException` until `PutSecretValue` writes a value.

`BatchGetSecretValue` reads up to 20 secrets, named by `SecretIdList` or found by `Filters`. The
caller needs `secretsmanager:BatchGetSecretValue` for the batch and `secretsmanager:GetSecretValue`
for each secret in it (and `secretsmanager:ListSecrets` when it uses filters). A secret that cannot
be read is reported in `Errors`, and the rest are still returned.

## Encryption and KMS permissions

Every secret version is encrypted through simulated KMS. `GetSecretValue` decrypts the version and
either returns its plaintext or fails.

A secret without `KmsKeyId` uses the `aws/secretsmanager` AWS managed key. Its policy permits use
through Secrets Manager, so callers do not need a separate KMS permission.

Pass `KmsKeyId` to use a customer managed key. Writing a version requires `kms:GenerateDataKey`, and
reading it requires `kms:Decrypt`, in addition to the relevant Secrets Manager permission.

```typescript sim-secrets-manager-customer-key
/**
 * A Role allowed to read a simulated secret but not to decrypt it.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateKeyCommand } from "@aws-sdk/client-kms";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;

const key = await simAws
  .kms()
  .createKey(new CreateKeyCommand({ Description: "Secret key" }));

await simAws.secretsManager().createSecret(
  new CreateSecretCommand({
    Name: "db-credentials",
    SecretString: "hunter2",
    KmsKeyId: key.KeyMetadata?.Arn,
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "SecretReader",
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

// The secret is allowed, the key is not.
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "SecretReader",
    PolicyName: "ReadDbCredentials",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "secretsmanager:GetSecretValue",
        Resource: "*",
      },
    }),
  }),
);

const caller = { kind: "arn", arn: role.Role.Arn } as const;

try {
  await simAws
    .secretsManager()
    .getSecretValue(new GetSecretValueCommand({ SecretId: "db-credentials" }), {
      caller,
    });
} catch (error) {
  console.log((error as Error).name); // "AccessDeniedException"
}
```

Each version is bound to its own secret ARN and version id as the KMS encryption context, as real
Secrets Manager binds them. A `KmsKeyId` naming a key that is absent, disabled, or pending deletion
fails with `EncryptionFailure` when a value is written under it, and a version whose key has since
become unusable fails with `DecryptionFailure` when it is read.

Changing `KmsKeyId` applies to versions written afterwards. The versions already written keep the key
they were made with and stay readable, as they do on real AWS.

## Secret ARNs and IAM policies

Secret ARNs end with a hyphen and six random characters. A secret named `db-creds`, for example,
gets an ARN ending in `:secret:db-creds-AbCdEf`. An IAM resource pattern for the secret must include
that suffix, such as `-??????` or `-*`.

```typescript sim-secrets-manager-iam-policy
/**
 * A simulated IAM policy allowing for the random suffix on a secret ARN.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;
const regionName = simAws.defaultRegionName;

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "SecretReader",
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

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "SecretReader",
    PolicyName: "ReadDbCreds",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "secretsmanager:GetSecretValue",
        // Without the six wildcard characters this policy would match nothing.
        Resource: `arn:aws:secretsmanager:${regionName}:${accountId}:secret:db-creds-??????`,
      },
    }),
  }),
);

await simAws
  .secretsManager()
  .createSecret(
    new CreateSecretCommand({ Name: "db-creds", SecretString: "hunter2" }),
  );

const read = await simAws
  .secretsManager()
  .getSecretValue(new GetSecretValueCommand({ SecretId: "db-creds" }), {
    caller: { kind: "arn", arn: role.Role.Arn },
  });

console.log(read.SecretString); // "hunter2"
```

`ListSecrets`, `BatchGetSecretValue` and `GetRandomPassword` have no resource-level permissions. A
policy allowing one of them has to use a resource of `*`.

### Condition keys

Requests on a secret carry these condition keys, where the request has a value for them:

| Condition key                                    | Requests                                           |
| ------------------------------------------------ | -------------------------------------------------- |
| `secretsmanager:SecretId`                        | Every request on an existing secret                |
| `secretsmanager:ResourceTag/<key>`               | Every request on an existing secret                |
| `secretsmanager:resource/AllowRotationLambdaArn` | Every request on a secret with a rotation function |
| `secretsmanager:VersionId`                       | `GetSecretValue`                                   |
| `secretsmanager:VersionStage`                    | `GetSecretValue`, `UpdateSecretVersionStage`       |
| `secretsmanager:Name`                            | `CreateSecret`                                     |
| `secretsmanager:Description`                     | `CreateSecret`, `UpdateSecret`                     |
| `secretsmanager:KmsKeyId`                        | `CreateSecret`, `UpdateSecret`                     |
| `secretsmanager:KmsKeyArn`                       | `CreateSecret`, `UpdateSecret`                     |
| `secretsmanager:RecoveryWindowInDays`            | `DeleteSecret`                                     |
| `secretsmanager:ForceDeleteWithoutRecovery`      | `DeleteSecret`                                     |
| `secretsmanager:RotationLambdaARN`               | `RotateSecret`                                     |
| `secretsmanager:RotateImmediately`               | `RotateSecret`                                     |
| `secretsmanager:ModifyRotationRules`             | `RotateSecret`                                     |
| `secretsmanager:BlockPublicPolicy`               | `PutResourcePolicy`                                |

`aws:RequestTag/<key>` and `aws:TagKeys` are supplied when a request sets tags, and `aws:TagKeys`
when it removes them.

## Sharing a secret with another account

`PutResourcePolicy` attaches a resource policy to a secret, and simulated IAM evaluates the policy on
every request for that secret. An SDK client reaches a secret in another account by its full ARN.
The secret's policy and the caller's own account both have to allow the request.

A secret under the `aws/secretsmanager` key cannot be read from another account. Put the secret under
a customer managed key whose policy admits the other account.

```typescript sim-secrets-manager-cross-account
/**
 * Reading a simulated secret that belongs to another account.
 */

import { CreateKeyCommand } from "@aws-sdk/client-kms";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutResourcePolicyCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { SimSdk } from "@kensio/yulin/sdk";

const simAws = new SimAws({
  defaultAccountId: "111111111111",
  defaultRegionName: "eu-west-2",
});
const owner = simAws.account("222222222222").region("eu-west-2");

const key = await owner.kms().createKey(
  new CreateKeyCommand({
    Policy: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: ["222222222222", "111111111111"] },
        Action: "kms:*",
        Resource: "*",
      },
    }),
  }),
);

const secret = await owner.secretsManager().createSecret(
  new CreateSecretCommand({
    Name: "shared/api-key",
    SecretString: "hunter2",
    KmsKeyId: key.KeyMetadata?.Arn,
  }),
);

await owner.secretsManager().putResourcePolicy(
  new PutResourcePolicyCommand({
    SecretId: secret.ARN,
    ResourcePolicy: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: "111111111111" },
        Action: "secretsmanager:GetSecretValue",
        Resource: "*",
      },
    }),
  }),
);

// The client belongs to the simulation's default account.
const client = new SecretsManagerClient({ region: "eu-west-2" });
using simSdk = new SimSdk({ simAws });
simSdk.intercept(client);

const read = await client.send(
  new GetSecretValueCommand({ SecretId: secret.ARN }),
);

console.log(read.SecretString); // "hunter2"
```

`PutResourcePolicy` with `BlockPublicPolicy` refuses a policy that allows everyone with no condition.
`ValidateResourcePolicy` reports the same finding without attaching the policy. Given a `SecretId`, it
also reports a policy that would stop the caller from replacing it.

## Naming a secret

`SecretId` accepts the friendly name, the full ARN with its random suffix, or the partial ARN without
the suffix.

An SDK client given an ARN in another account sends the request to that account's simulated Secrets
Manager. An ARN naming another region fails with `ResourceNotFoundException`. A `SimSecretsManager`
called directly holds one account and region, and finds no secret for any other ARN.

Avoid a name ending in a hyphen and six characters, such as `app-secret`. Its partial ARN looks like
a full ARN, and the lookup finds no secret. The friendly name and the full ARN both work.

## Listing secrets

`ListSecrets` returns secrets in creation order. `Filters` accepts the keys `name`, `description`,
`tag-key`, `tag-value`, `primary-region`, `owning-service` and `all`. `SortBy` and `SortOrder` change
the order, and `MaxResults` and `NextToken` page through the results.

```typescript sim-secrets-manager-list-filters
/**
 * Finding simulated secrets by name and tag.
 */

import {
  CreateSecretCommand,
  ListSecretsCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const secretsManager = simAws.secretsManager();

for (const name of ["prod/db", "prod/api", "staging/db"]) {
  await secretsManager.createSecret(
    new CreateSecretCommand({
      Name: name,
      SecretString: "hunter2",
      Tags: [{ Key: "team", Value: "payments" }],
    }),
  );
}

const listed = await secretsManager.listSecrets(
  new ListSecretsCommand({
    Filters: [
      { Key: "name", Values: ["prod/"] },
      { Key: "tag-value", Values: ["payments"] },
    ],
    SortBy: "name",
    SortOrder: "asc",
  }),
);

console.log(listed.SecretList?.map((secret) => secret.Name)); // ["prod/api", "prod/db"]
```

`TagResource` and `UntagResource` change the tags of an existing secret.

## Versions and staging labels

Every write creates a version. `AWSCURRENT` marks the version returned by a plain read. Writing a new
current version moves `AWSPREVIOUS` to the former current version.

```typescript sim-secrets-manager-staging-labels
/**
 * Staging labels moving as a simulated secret is rotated by hand.
 */

import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const secretsManager = simAws.secretsManager();

await secretsManager.createSecret(
  new CreateSecretCommand({ Name: "api-key", SecretString: "old-key" }),
);

await secretsManager.putSecretValue(
  new PutSecretValueCommand({ SecretId: "api-key", SecretString: "new-key" }),
);

const current = await secretsManager.getSecretValue(
  new GetSecretValueCommand({ SecretId: "api-key" }),
);
const previous = await secretsManager.getSecretValue(
  new GetSecretValueCommand({
    SecretId: "api-key",
    VersionStage: "AWSPREVIOUS",
  }),
);

console.log(current.SecretString); // "new-key"
console.log(previous.SecretString); // "old-key"
```

A `ClientRequestToken` becomes the version id, as it does on real AWS. Repeating a write with the
same token and the same value is ignored, so a retry is safe. The same token with a different
value is refused, because a version's value never changes once written.

`DescribeSecret` reports `VersionIdsToStages`. That lists only the versions still carrying a staging
label. `ListSecretVersionIds` lists the versions themselves, and includes those with no label when
`IncludeDeprecated` is set.

`UpdateSecretVersionStage` moves a label from one version to another. Moving `AWSCURRENT` puts
`AWSPREVIOUS` on the version it came from.

## Rotating a secret

`RotateSecret` runs a simulated Lambda function through the four rotation steps. They are
`createSecret`, `setSecret`, `testSecret` and `finishSecret`. The function receives the same event
as on AWS, and its execution role needs permission for the Secrets Manager calls it makes. The
function's policy has to allow `secretsmanager.amazonaws.com` to invoke it.

`RotateSecret` returns before the function runs. Await `backgroundTasksComplete()` to see the result.

```typescript sim-secrets-manager-rotation
/**
 * Rotating a simulated secret with a Lambda function, then again on a
 * schedule.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  RotateSecretCommand,
  UpdateSecretVersionStageCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import type { SimSecretsManagerRotationEvent } from "@kensio/yulin/secretsmanager";

const simAws = new SimAws();
const secretsManager = simAws.secretsManager();

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "RotatorRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "RotatorRole",
    PolicyName: "RotateSecrets",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "secretsmanager:*",
        Resource: "*",
      },
    }),
  }),
);

const passwords = ["password-1", "password-2"];

async function rotate(event: SimSecretsManagerRotationEvent): Promise<void> {
  const { SecretId, ClientRequestToken, Step } = event;

  switch (Step) {
    case "createSecret": {
      await secretsManager.putSecretValue(
        new PutSecretValueCommand({
          SecretId,
          ClientRequestToken,
          SecretString: passwords.shift(),
          VersionStages: ["AWSPENDING"],
        }),
      );
      break;
    }
    case "setSecret":
    case "testSecret": {
      // Change the password on the database here, then try it.
      break;
    }
    case "finishSecret": {
      const current = await secretsManager.getSecretValue(
        new GetSecretValueCommand({ SecretId }),
      );
      await secretsManager.updateSecretVersionStage(
        new UpdateSecretVersionStageCommand({
          SecretId,
          VersionStage: "AWSCURRENT",
          MoveToVersionId: ClientRequestToken,
          RemoveFromVersionId: current.VersionId,
        }),
      );
      break;
    }
  }
}

const rotator = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "rotator",
    Role: role.Role.Arn,
    Code: { ZipFile: makeLambdaZipFileInput(rotate) },
  }),
);
await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "rotator",
    StatementId: "AllowSecretsManager",
    Action: "lambda:InvokeFunction",
    Principal: "secretsmanager.amazonaws.com",
  }),
);

await secretsManager.createSecret(
  new CreateSecretCommand({ Name: "db-password", SecretString: "password-0" }),
);
await secretsManager.rotateSecret(
  new RotateSecretCommand({
    SecretId: "db-password",
    RotationLambdaARN: rotator.FunctionArn,
    RotationRules: { ScheduleExpression: "rate(10 days)" },
  }),
);
await simAws.backgroundTasksComplete();

const rotated = await secretsManager.getSecretValue(
  new GetSecretValueCommand({ SecretId: "db-password" }),
);
console.log(rotated.SecretString); // "password-1"

// The schedule runs on simulated time.
await simAws.clock().advanceBy({ days: 10 });

const scheduled = await secretsManager.getSecretValue(
  new GetSecretValueCommand({ SecretId: "db-password" }),
);
console.log(scheduled.SecretString); // "password-2"
```

`RotationRules` takes `AutomaticallyAfterDays` or a `ScheduleExpression` in UTC. A
`ScheduleExpression` is a rate between 4 hours and 999 days, or a cron expression that opens on the
hour. A rate counts from midnight on the day the secret is put on it. `DescribeSecret` reports the end
of the next rotation window as `NextRotationDate`.

`RotateSecret` refuses a `Duration` that runs past the next window. It also refuses one that runs past
the end of the UTC day, except on a rate in hours.

With `RotateImmediately` set to `false`, only the `testSecret` step runs. The secret keeps its value
until the next rotation window. `CancelRotateSecret` turns rotation off and stops a rotation in
progress.

A step that throws ends the rotation and leaves `AWSPENDING` on the unfinished version. The error is
on the simulated secret, at `secretsManager.findSecret("db-password")?.rotation?.lastFailure`. A
second `RotateSecret` request is refused while a rotation is unfinished. The next scheduled window
goes back to the unfinished version.

## Deletion and the recovery window

`DeleteSecret` schedules deletion after a recovery window of 7 to 30 days, defaulting to 30. During
that window the secret can be described or restored, but it cannot be read or changed. Its name also
remains reserved. Advance simulated time past the window to complete deletion.

```typescript sim-secrets-manager-deletion
/**
 * A simulated secret holding its name until the recovery window elapses.
 */

import {
  CreateSecretCommand,
  DeleteSecretCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { SimSecretsManagerInvalidRequestException } from "@kensio/yulin/secretsmanager";

const simAws = new SimAws();
const secretsManager = simAws.secretsManager();

await secretsManager.createSecret(
  new CreateSecretCommand({ Name: "db-creds", SecretString: "hunter2" }),
);

await secretsManager.deleteSecret(
  new DeleteSecretCommand({ SecretId: "db-creds", RecoveryWindowInDays: 7 }),
);

try {
  await secretsManager.createSecret(
    new CreateSecretCommand({ Name: "db-creds", SecretString: "hunter2" }),
  );
} catch (error) {
  // The name is still taken by the secret waiting out its window.
  console.log(error instanceof SimSecretsManagerInvalidRequestException); // true
}

await simAws.clock().advanceBy({ days: 8 });

// Now the secret is gone and the name is free again.
const recreated = await secretsManager.createSecret(
  new CreateSecretCommand({ Name: "db-creds", SecretString: "hunter2" }),
);

console.log(recreated.Name); // "db-creds"
```

`ForceDeleteWithoutRecovery` deletes at once and frees the name straight away. Asking for it
alongside `RecoveryWindowInDays` is a contradiction, and is refused.

See [simulated time](https://yulinsim.dev/time/ "Simulated time docs") for what else the clock can do.

## Scoping

Secrets belong to an account and a region, as they do on real AWS. A secret name is unique within one
account and region and nowhere wider. The same name can be used in two regions for two different
secrets.

```typescript sim-secrets-manager-scoping
/**
 * Simulated secrets are scoped to an account and region.
 */

import {
  CreateSecretCommand,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { SimSecretsManagerResourceNotFoundException } from "@kensio/yulin/secretsmanager";

const simAws = new SimAws();

await simAws
  .account("222222222222")
  .region("eu-west-2")
  .secretsManager()
  .createSecret(
    new CreateSecretCommand({ Name: "db-creds", SecretString: "hunter2" }),
  );

try {
  await simAws
    .account("222222222222")
    .region("us-east-1")
    .secretsManager()
    .getSecretValue(new GetSecretValueCommand({ SecretId: "db-creds" }));
} catch (error) {
  console.log(error instanceof SimSecretsManagerResourceNotFoundException); // true
}
```

## Deploying a secret from CloudFormation

Simulated CloudFormation creates a secret from an `AWS::SecretsManager::Secret` resource, in the
stack's account and region. A template either supplies the value with `SecretString` or asks Secrets
Manager to generate one with `GenerateSecretString`, as on real AWS. Declaring both is refused, as
CloudFormation refuses it.

`Ref` on the resource gives the full secret ARN, random suffix and all, and `Fn::GetAtt … Id` gives
the same. A `Ref` is therefore usable directly as a `SecretId`, whether it goes into a Lambda's
environment or into an IAM policy resource.

```typescript sim-secrets-manager-cloudformation-secret
/**
 * Deploying a secret from a CloudFormation template and reading back the
 * password the deployment generated.
 */

import { GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "database-stack",
  template: {
    Resources: {
      DbSecret: {
        Type: "AWS::SecretsManager::Secret",
        Properties: {
          Name: "db-credentials",
          Description: "Credentials for the application database",
          GenerateSecretString: {
            SecretStringTemplate: JSON.stringify({ username: "app" }),
            GenerateStringKey: "password",
            PasswordLength: 24,
            ExcludePunctuation: true,
          },
        },
      },
    },
    Outputs: {
      DbSecretArn: {
        Value: { Ref: "DbSecret" },
      },
    },
  },
});

await stack.waitForDeployComplete();

// Ref resolves to the ARN including its suffix, so it works as a SecretId.
const secretArn = stack.output("DbSecretArn");

const read = await simAws
  .secretsManager()
  .getSecretValue(new GetSecretValueCommand({ SecretId: secretArn }));

const credentials = JSON.parse(read.SecretString ?? "{}") as {
  username?: string;
  password?: string;
};

console.log(credentials.username); // "app"
console.log(credentials.password?.length); // 24
```

Generated passwords are random. Read the deployed value through Secrets Manager instead of asserting
on an exact password.

`SecretStringTemplate` and `GenerateStringKey` go together. The generated password is added to the
template's JSON object under that key. Without them, the whole secret value is the generated
password. That is what an empty `GenerateSecretString: {}` produces, and it is the property CDK
synthesises for a `secretsmanager.Secret` with no options.

The other generation options behave as they do on real AWS, being `PasswordLength` (32 by default),
`ExcludeCharacters`, `ExcludeUppercase`, `ExcludeLowercase`, `ExcludeNumbers`, `ExcludePunctuation`,
`IncludeSpace`, and `RequireEachIncludedType`. The last is on unless turned off, and a generated
password carries one of every character type it was not told to exclude.

A secret with no `Name` is named from the stack name, the logical ID and a tail derived from both.
An `ApiSecret` in `db-stack` becomes `db-stack-ApiSecret-` and twelve more characters, where real
CloudFormation ends the name in twelve random ones. Simulated Secrets Manager then appends its own
six characters to the ARN, as it does for a secret named by hand. The name is trimmed to the 512
characters a secret name allows, and [the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
cover how the stack name and the logical ID share what is left.

### Rotation schedules and resource policies

A stack can declare three more resources, each naming its secret in `SecretId`:

- `AWS::SecretsManager::RotationSchedule` turns rotation on with `RotationLambdaARN` and
  `RotationRules`. The secret rotates as the stack deploys unless `RotateImmediatelyOnUpdate` is
  `false`.
- `AWS::SecretsManager::ResourcePolicy` attaches its `ResourcePolicy` to the secret.
- `AWS::SecretsManager::SecretTargetAttachment` resolves `Ref` to the secret's ARN. CDK emits one for
  a secret attached to a database, and points the rotation schedule at it.

```typescript sim-secrets-manager-cloudformation-policy
/**
 * Deploying a secret with a resource policy from a CloudFormation template.
 */

import { GetResourcePolicyCommand } from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "shared-secret-stack",
  template: {
    Resources: {
      ApiKey: {
        Type: "AWS::SecretsManager::Secret",
        Properties: { Name: "api-key", GenerateSecretString: {} },
      },
      ApiKeyPolicy: {
        Type: "AWS::SecretsManager::ResourcePolicy",
        Properties: {
          SecretId: { Ref: "ApiKey" },
          BlockPublicPolicy: true,
          ResourcePolicy: {
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { AWS: "arn:aws:iam::222222222222:root" },
                Action: "secretsmanager:GetSecretValue",
                Resource: "*",
              },
            ],
          },
        },
      },
    },
  },
});

await stack.waitForDeployComplete();

const attached = await simAws
  .secretsManager()
  .getResourcePolicy(new GetResourcePolicyCommand({ SecretId: "api-key" }));

console.log(attached.ResourcePolicy?.includes("222222222222")); // true
```

A rotation schedule is skipped and recorded on `stack.skippedResources` when the simulation has no
function to run for it. That covers `HostedRotationLambda` and a function that was itself skipped.

## Updating a deployed secret

`Name` is the only property real CloudFormation replaces a secret for. A stack update that changes
anything else applies it to the deployed secret, which keeps its ARN and its versions.

A change to the description, the tags or the KMS key leaves the value alone. That is what carries a
generated password across an update, and it keeps a resource that read the secret as the stack
deployed, such as a CloudFront origin custom header, holding the value the secret still has.

A new version is written when the template asks for a different value, which is a changed
`SecretString` or a changed `GenerateSecretString`. A changed `GenerateSecretString` generates a new
password, as real CloudFormation writes a new version for one. **A resource that resolved the old
value keeps it.** Its own template entry is unchanged, so the update leaves it alone, and it goes on
holding what it read at deploy time. A consumer that has to follow the value must read the secret
when it runs, the way a Lambda function given the secret's ARN does, rather than take a copy through
a `{{resolve:secretsmanager:...}}` reference.

The template is the desired state. A property the new template leaves out is cleared. A dropped
`Description` is emptied, and a dropped `KmsKeyId` puts the secret back on the `aws/secretsmanager`
key. Versions already written keep the key they were made with and stay
readable.

Changing the `Name` replaces the secret. The new one is created under the new name and the old one
is scheduled for deletion, waiting out its recovery window.

A secret is also replaced when a resource it names is replaced, because the update deletes and
recreates that resource and the secret would otherwise be applied against the one on its way out.
That replacement then fails, since the name is held for the recovery window. Real CloudFormation
updates the secret in place and hands it the new physical name. Nothing is applied to the deployed
secret before the failure.

## Reading a secret with a dynamic reference

A `{{resolve:secretsmanager:...}}` dynamic reference reads an existing secret while CloudFormation
creates the resource containing the reference. CDK emits this form for
`SecretValue.secretsManager`.

The whole form is
`{{resolve:secretsmanager:secret-id:secret-string:json-key:version-stage:version-id}}`. Only the
secret id is required, and it takes a friendly name, a full ARN or a partial ARN. Every segment
after it can be left empty, so `{{resolve:secretsmanager:db-credentials::::}}` reads what
`{{resolve:secretsmanager:db-credentials}}` reads.

- `secret-string` accepts `SecretString` and refuses anything else. (AWS documents the segment as
  the field to read, and `SecretString` is the only field a dynamic reference has ever read.)
- `json-key` names one key of a secret holding a JSON object. Omitting it reads the whole secret
  string.
- `version-stage` and `version-id` select a version, defaulting to `AWSCURRENT`. A reference carries
  one or the other, and giving both is refused.

```typescript sim-secrets-manager-dynamic-reference
/**
 * A CloudFormation template reading a secret into a Lambda function's
 * environment.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateSecretCommand } from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.secretsManager().createSecret(
  new CreateSecretCommand({
    Name: "db-credentials",
    SecretString: JSON.stringify({ username: "app", password: "hunter2" }),
  }),
);

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "api-stack",
  template: {
    Resources: {
      ApiRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          RoleName: "ApiRole",
          AssumeRolePolicyDocument: {
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { Service: "lambda.amazonaws.com" },
                Action: "sts:AssumeRole",
              },
            ],
          },
        },
      },
      ApiFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "api",
          Role: { "Fn::GetAtt": ["ApiRole", "Arn"] },
          Handler: "index.handler",
          Runtime: "nodejs20.x",
          Environment: {
            Variables: {
              DB_USERNAME:
                "{{resolve:secretsmanager:db-credentials:SecretString:username}}",
              DB_PASSWORD:
                "{{resolve:secretsmanager:db-credentials:SecretString:password}}",
            },
          },
          Code: {
            ZipFile: "exports.handler = async () => process.env.DB_USERNAME;",
          },
        },
      },
    },
  },
});

await stack.waitForDeployComplete();

// The function was created holding the values the references resolved to.
const output = await simAws
  .lambda()
  .invoke(new InvokeCommand({ FunctionName: "api" }));

const username = JSON.parse(
  Buffer.from(output.Payload ?? []).toString(),
) as string;

console.log(username); // "app"

await simAws.backgroundTasksComplete();
```

A reference can sit inside a longer string, where only the reference itself is replaced. One written
inside `Fn::Sub` is read after the variables around it are substituted.

A full ARN naming another account is read from that account's simulated Secrets Manager, as real
CloudFormation reads it. A friendly name and a partial ARN both name a secret in the stack's own
account and region.

The value is decrypted through simulated KMS on the way out, the same as `GetSecretValue` decrypts
it. A secret under a customer managed key that the simulation cannot decrypt resolves to a stand-in
value.

Real CloudFormation makes no dependency out of a dynamic reference, and neither does this. A secret
another resource of the same stack creates is only there in time when the template says `DependsOn`.

Resource properties are reported as they resolved, including this one. Real CloudFormation keeps a
resolved secret out of its own logs and events, and sim CloudFormation has no such protection.

### Unresolved references

If Yulin cannot resolve a reference, it substitutes `dummy-value-for-<secret-id>` and continues the
deployment.

The substitution is recorded on
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without),
naming the property that held the reference and why the value is a stand-in. A `json-key` the secret
has no value for, a version stage no version carries, a `secret-string` segment other than
`SecretString`, and a reference naming both a version stage and a version id are all recorded the
same way.

## Inside a simulated Lambda handler

Function code requiring `@aws-sdk/client-secrets-manager` is routed into the same simulated AWS
environment, with the function's execution role as the caller. A handler fetching a secret therefore
has to be allowed to, by that role's policy, the same as on real AWS. See
[simulated Lambda](https://yulinsim.dev/services/lambda/ "Simulated Lambda docs") for how function code and execution roles
work.

The same applies to `SimSdk` interception. Intercepting `SecretsManagerClient` routes ordinary SDK
code into the simulation, served in process. See
[AWS SDK interception](https://yulinsim.dev/sdk/ "Simulated AWS SDK docs").

## Reading a secret through the Parameters and Secrets extension

A function with the
[AWS Parameters and Secrets Lambda extension](https://docs.aws.amazon.com/secretsmanager/latest/userguide/retrieving-secrets_lambda.html)
can read secrets over HTTP. Give the function the extension's layer ARN in `Layers`. Its handler can
then call `http://localhost:2773/secretsmanager/get`, with the function's `AWS_SESSION_TOKEN` in the
`X-Aws-Parameters-Secrets-Token` header.

```typescript sim-secretsmanager-lambda-extension
/**
 * A simulated Lambda handler reading a secret from the AWS Parameters and
 * Secrets Lambda extension.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateSecretCommand } from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultRegionName: "us-east-1" });

const secret = await simAws.secretsManager().createSecret(
  new CreateSecretCommand({
    Name: "orders/api-key",
    SecretString: "example-key",
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "SecretReaderRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "SecretReaderRole",
    PolicyName: "ReadSecret",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "secretsmanager:GetSecretValue",
        Resource: secret.ARN,
      },
    }),
  }),
);

const handlerCode = `
  exports.handler = async () => {
    const response = await fetch(
      "http://localhost:2773/secretsmanager/get?secretId=orders/api-key",
      {
        headers: {
          "X-Aws-Parameters-Secrets-Token": process.env.AWS_SESSION_TOKEN,
        },
      },
    );
    const { SecretString } = await response.json();
    return SecretString;
  };
`;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "secret-reader",
    Role: role.Role.Arn,
    Handler: "index.handler",
    Runtime: "nodejs22.x",
    // The ARN AWS publishes the extension's layer under in us-east-1.
    Layers: [
      "arn:aws:lambda:us-east-1:177933569100:layer:AWS-Parameters-and-Secrets-Lambda-Extension:171",
    ],
    Code: { ZipFile: makeLambdaCodeZip(handlerCode) },
  }),
);

await simAws.backgroundTasksComplete();

const invoked = await simAws
  .lambda()
  .invoke(new InvokeCommand({ FunctionName: "secret-reader" }));

console.log(Buffer.from(invoked.Payload ?? []).toString("utf8")); // "example-key"
```

The query takes `secretId` (a name or an ARN) and `versionStage`. The read is a `GetSecretValue`
authorized as the function's execution role. The answer has the fields of a `GetSecretValue`
response, with `SecretBinary` in base64.

The extension caches each secret for 300 seconds of simulated time. `SECRETS_MANAGER_TTL` on the
function changes that, and 0 turns the cache off for secrets. A test of a rotated secret has to
advance the clock past the time to live before the handler sees the new value.

The port, the other variables and the layer ARN work as they do
[for a parameter](https://yulinsim.dev/services/ssm/#reading-a-parameter-through-the-parameters-and-secrets-extension).

## Supported operations

- `CreateSecretCommand`, holding a string, binary or no value
- `GetSecretValueCommand`, by staging label or by version id
- `BatchGetSecretValueCommand`, by secret id or by filter
- `PutSecretValueCommand` and `UpdateSecretCommand`, each writing a new version
- `DescribeSecretCommand`, and `ListSecretsCommand` with filters, sorting and paging
- `ListSecretVersionIdsCommand` and `UpdateSecretVersionStageCommand`
- `RotateSecretCommand` and `CancelRotateSecretCommand`, with rotation schedules on simulated time
- `PutResourcePolicyCommand`, `GetResourcePolicyCommand`, `DeleteResourcePolicyCommand` and
  `ValidateResourcePolicyCommand`
- `TagResourceCommand` and `UntagResourceCommand`
- `GetRandomPasswordCommand`
- `DeleteSecretCommand`, with a recovery window, and `RestoreSecretCommand`
- `AWSCURRENT`, `AWSPREVIOUS` and `AWSPENDING` staging labels, and custom labels
- Secret ARNs carrying the six random characters real Secrets Manager appends
- Friendly names, full ARNs and partial ARNs as interchangeable ways to name a secret
- Authorization of every operation by simulated IAM, against the real IAM action
- Encryption of every version through simulated KMS, under `KmsKeyId` or the `aws/secretsmanager`
  managed key
- Calls made from inside a simulated Lambda handler, authorized as the function's execution role
- The AWS Parameters and Secrets Lambda extension's HTTP endpoint, on a function with its layer, with
  its cache on simulated time
- The `AWS::SecretsManager::Secret` CloudFormation resource, including `GenerateSecretString`
- The `AWS::SecretsManager::RotationSchedule`, `AWS::SecretsManager::ResourcePolicy` and
  `AWS::SecretsManager::SecretTargetAttachment` CloudFormation resources
- `{{resolve:secretsmanager:...}}` dynamic references in CloudFormation resource properties, by
  JSON key, by staging label and by version id
- A dynamic reference carrying a full ARN reading the account that ARN names

## Limitations

- A `KmsKeyId` is checked when a version is written under it, not when it is set on its own. An
  `UpdateSecret` changing only the key accepts a key that is absent, and the next write of a value
  fails.
- A rotation runs as its window opens. Real Secrets Manager rotates at some point during the window.
- A failed rotation waits for the next scheduled window. Real Secrets Manager retries it sooner.
- `RotationToken` is checked for its length and characters only.
- A cron schedule whose windows open less than 4 hours apart is refused when both windows are on the
  same day. A shorter gap across midnight is accepted.
- The window of a rate in hours may run past midnight UTC when its `Duration` fits within the rate.
  The AWS user guide allows this and the API reference rules it out.
- `RotateSecret` refuses a `ClientRequestToken` that already names a version of the secret.
- A rotation schedule using the cron characters `L`, `W` or `#` is refused by `RotateSecret` and
  skipped in a template.
- `HostedRotationLambda` and managed external secrets are left out. `RotateSecret` refuses
  `ExternalSecretRotationMetadata` and `ExternalSecretRotationRoleArn`, and `CreateSecret` refuses
  `Type`. A template's `Type` is ignored and recorded.
- `SecretTargetAttachment` does not write the database's connection details into the secret. Real
  CloudFormation adds the host, port and engine.
- `BlockPublicPolicy` and `ValidateResourcePolicy` treat a policy as public when a statement allows
  every principal and has no condition. Real Secrets Manager analyses the policy in more depth.
- `BatchGetSecretValue` finds secrets in the caller's own account only.
- `secretsmanager:KmsKeyArn` is supplied when the request names the key by ARN. A key id or an alias
  leaves it absent.
- `ExcludeCharacters` that removes every character of an included type is refused. Generating a
  password missing a type it was told to include would be worse.
- A `{{resolve:secretsmanager:...}}` dynamic reference resolves to a marker while the rest of the
  resource's properties resolve around it, and the value replaces the marker once Secrets Manager
  has answered. An intrinsic function reading the string in between, such as an `Fn::Split` over a
  reference, sees the marker.
- Replication to other regions is left out. `AddReplicaRegions`, `ReplicateSecretToRegions` and
  `RemoveRegionsFromReplication` are refused, and `ReplicationStatus` goes unreported. A template's
  `ReplicaRegions` is ignored and recorded.
- The Parameters and Secrets extension refuses a query parameter AWS does not document, including
  `versionId`. It answers 401 where the token is missing or wrong and 400 for any other failure. AWS
  documents no error responses. The
  [Parameter Store limitations](https://yulinsim.dev/services/ssm/#limitations) list the rest of what
  differs.
- `TagResource` and `UntagResource` skip the check that a tag change would lock the caller out.
- A stack update authorizes the whole change as `secretsmanager:UpdateSecret`. Real CloudFormation
  needs `secretsmanager:TagResource` as well for a change to the tags.
- A version that loses every staging label is kept indefinitely and stays readable by version id,
  where real Secrets Manager removes it after about a day. It is left out of `VersionIdsToStages`
  either way.
- `OwningService` and `PrimaryRegion` go unreported.
- Secret values live in process memory for the lifetime of the `SimAws` instance. Anything sharing
  the process can reach them.
- Secrets Manager is not served as an HTTP API by `serveSimAws`.
