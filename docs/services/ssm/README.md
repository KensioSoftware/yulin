# Simulated SSM Parameter Store

Yulin simulates AWS Systems Manager Parameter Store for tests and local development. You can create,
read, update and delete parameters through the AWS SDK or a CloudFormation template. Parameters are
stored in memory, each write creates a version, and simulated IAM authorizes every operation.

Other Systems Manager features, such as Run Command and Session Manager, are not simulated. Import
SSM-specific types from `@kensio/yulin/ssm`.

## Writing and reading a parameter

`PutParameter` needs a `Type` when the parameter is new. `GetParameter` returns the current version.

```typescript sim-ssm-put-and-get
/**
 * Writing a simulated parameter and reading it back.
 */

import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const read = await ssm.getParameter(
  new GetParameterCommand({ Name: "/myapp/prod/db-host" }),
);

console.log(read.Parameter?.Value); // "db.internal"
console.log(read.Parameter?.Version); // 1
```

A parameter written without a leading slash and one read with it are the same parameter, because
both name the same ARN.

## Parameter ARNs and IAM policies

A parameter ARN drops the leading slash from the name. `/myapp/prod/db-host` becomes
`arn:aws:ssm:eu-west-2:111111111111:parameter/myapp/prod/db-host`, with one slash after `parameter`
rather than two. A policy written with the doubled slash matches nothing.

```typescript sim-ssm-iam-policy
/**
 * A simulated IAM policy allowing a Role to read one parameter.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;
const regionName = simAws.defaultRegionName;

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ConfigReader",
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
    RoleName: "ConfigReader",
    PolicyName: "ReadDbHost",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "ssm:GetParameter",
        // One slash after `parameter`, not two, whatever the name looks like.
        Resource: `arn:aws:ssm:${regionName}:${accountId}:parameter/myapp/prod/db-host`,
      },
    }),
  }),
);

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const read = await simAws
  .ssm()
  .getParameter(new GetParameterCommand({ Name: "/myapp/prod/db-host" }), {
    caller: { kind: "arn", arn: role.Role.Arn },
  });

console.log(read.Parameter?.Value); // "db.internal"
```

`DescribeParameters` is the exception. Real Parameter Store gives that action no resource-level
permissions. It authorizes against `*` here, and a policy naming individual parameter ARNs grants
nothing.

`GetParametersByPath` authorizes against the path rather than against each parameter it returns.
Access to a path is access to everything under it. A recursive listing of `/myapp` returns
`/myapp/prod/db-host` even where a policy explicitly denies that parameter.

A policy condition can read `ssm:Overwrite` and `ssm:Policies` on `PutParameter`, and `ssm:Recursive`
on `GetParametersByPath`. Each is `"true"` or `"false"`.

## Versions

Every write makes a new version. `PutParameter` refuses a name that is already taken unless the
request sets `Overwrite`, and an earlier version stays readable by number.

```typescript sim-ssm-parameter-versions
/**
 * Overwriting a simulated parameter and reading an earlier version.
 */

import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const overwritten = await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Value: "db2.internal",
    Overwrite: true,
  }),
);

console.log(overwritten.Version); // 2

const first = await ssm.getParameter(
  new GetParameterCommand({ Name: "/myapp/prod/db-host:1" }),
);

console.log(first.Parameter?.Value); // "db.internal"
console.log(first.Parameter?.Selector); // ":1"
```

A parameter's type cannot change. Overwriting a `String` parameter as a `StringList` fails with
`HierarchyTypeMismatchException`, as it does on real AWS. Delete the parameter and create a new one
instead.

A parameter keeps its latest hundred versions. The next write drops the oldest one, and fails with
`ParameterMaxVersionLimitExceeded` while the oldest one has a label.

## Labels and version history

`LabelParameterVersion` attaches a label to a version, or to the latest version when the request
names none. A read selects the version with `name:label`. A label belongs to one version, and
attaching it to another moves it.

`GetParameterHistory` lists every version with its value and labels, oldest first.

```typescript sim-ssm-labels-and-history
/**
 * Pinning a reader to a labelled version of a simulated parameter.
 */

import {
  GetParameterCommand,
  GetParameterHistoryCommand,
  LabelParameterVersionCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();
const name = "/myapp/prod/db-host";

await ssm.putParameter(
  new PutParameterCommand({
    Name: name,
    Type: "String",
    Value: "db.internal",
  }),
);
await ssm.labelParameterVersion(
  new LabelParameterVersionCommand({ Name: name, Labels: ["release"] }),
);
await ssm.putParameter(
  new PutParameterCommand({
    Name: name,
    Value: "db2.internal",
    Overwrite: true,
  }),
);

const released = await ssm.getParameter(
  new GetParameterCommand({ Name: `${name}:release` }),
);

console.log(released.Parameter?.Value); // "db.internal"

const history = await ssm.getParameterHistory(
  new GetParameterHistoryCommand({ Name: name }),
);

console.log(history.Parameters?.map((version) => version.Labels));
// [ [ "release" ], [] ]
```

A version holds ten labels. A label starting with a digit, `aws` or `ssm` comes back in
`InvalidLabels`, and the valid labels in the same request are still attached.
`UnlabelParameterVersion` takes a label off. Reading a label that no version has fails with
`ParameterVersionNotFound`.

`GetParameter`, `GetParameters` and `GetParameterHistory` also take a parameter ARN in place of its
name.

## Reading a hierarchy

`GetParametersByPath` reads a whole level of the hierarchy. Without `Recursive` it returns only the
level immediately below the path.

```typescript sim-ssm-parameters-by-path
/**
 * Reading a hierarchy of simulated parameters as application configuration.
 */

import {
  GetParametersByPathCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);
await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-port",
    Type: "String",
    Value: "5432",
  }),
);
await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/test/db-host",
    Type: "String",
    Value: "db.test.internal",
  }),
);

const listed = await ssm.getParametersByPath(
  new GetParametersByPathCommand({ Path: "/myapp/prod" }),
);

console.log(listed.Parameters?.map((parameter) => parameter.Name));
// [ "/myapp/prod/db-host", "/myapp/prod/db-port" ]
```

A page holds ten parameters, as it does on real AWS. Follow `NextToken` to read the rest.

## Filtering parameters

`DescribeParameters` and `GetParametersByPath` take `ParameterFilters`. A parameter has to match every
filter, and matches a filter on any one of its values.

```typescript sim-ssm-parameter-filters
/**
 * Finding simulated parameters by path and tag.
 */

import {
  DescribeParametersCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
    Tags: [{ Key: "team", Value: "orders" }],
  }),
);
await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/cache-host",
    Type: "String",
    Value: "cache.internal",
  }),
);

const described = await ssm.describeParameters(
  new DescribeParametersCommand({
    ParameterFilters: [
      { Key: "Path", Option: "Recursive", Values: ["/myapp"] },
      { Key: "tag:team", Values: ["orders"] },
    ],
  }),
);

console.log(described.Parameters?.map((parameter) => parameter.Name));
// [ "/myapp/prod/db-host" ]
```

`DescribeParameters` filters by `Name`, `Type`, `KeyId`, `Tier`, `DataType`, `Path` and `tag:<key>`.
`GetParametersByPath` filters by `Type`, `KeyId` and `Label`. A `Label` filter returns the version the
label is attached to. A key or an option the operation does not take fails with `InvalidFilterKey` or
`InvalidFilterOption`.

## Reading several parameters at once

`GetParameters` takes up to ten names. A name that resolves to nothing comes back in
`InvalidParameters`, and the request still succeeds. That is what makes a typo easy to miss.

```typescript sim-ssm-get-parameters-batch
/**
 * Reading several simulated parameters, including one name with a typo.
 */

import { GetParametersCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const read = await ssm.getParameters(
  new GetParametersCommand({
    Names: ["/myapp/prod/db-host", "/myapp/prod/db-hostt"],
  }),
);

console.log(read.Parameters?.map((parameter) => parameter.Name));
// [ "/myapp/prod/db-host" ]
console.log(read.InvalidParameters); // [ "/myapp/prod/db-hostt" ]
```

`GetParameters` still authorizes each name. One name the caller may not read fails the whole
request.

## String lists

A `StringList` value comes back as one comma-separated string, on read as well as on write, never
as an array.

```typescript sim-ssm-string-list
/**
 * Reading a simulated StringList parameter.
 */

import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/allowed-origins",
    Type: "StringList",
    Value: "https://one.example,https://two.example",
  }),
);

const read = await ssm.getParameter(
  new GetParameterCommand({ Name: "/myapp/prod/allowed-origins" }),
);

const origins = read.Parameter?.Value?.split(",") ?? [];

console.log(origins.length); // 2
```

## Tagging a parameter

`PutParameter` takes `Tags` when it creates a parameter, and `AddTagsToResource`,
`RemoveTagsFromResource` and `ListTagsForResource` change and read them afterwards. Each names the
parameter with `ResourceType: "Parameter"` and its name as `ResourceId` (with or without the leading
slash). Only parameters are simulated, so any other resource type is `InvalidResourceType`, and a
name no parameter answers to is `InvalidResourceId`.

A tag key runs from 1 to 128 characters and a value to 256 (Unicode letters, digits and spaces, and
`_ . : / = + - @`). A key under the reserved `aws:` prefix is refused as `ValidationException`. A
parameter holds at most 50 tags, and a request that would leave it holding more is
`TooManyTagsError`. A refused request leaves the tags as they were.

`PutParameter` refuses `Tags` together with `Overwrite`, as Parameter Store does. Tags on an
existing parameter change through `AddTagsToResource` and `RemoveTagsFromResource`.

A request on a parameter carries its tags to IAM as both `aws:ResourceTag/<key>` and
`ssm:ResourceTag/<key>`. `PutParameter` and `AddTagsToResource` carry the tags they set as
`aws:RequestTag/<key>` and their keys as `aws:TagKeys`, and `RemoveTagsFromResource` carries the keys
it removes as `aws:TagKeys`. Creating a parameter with tags needs `ssm:AddTagsToResource` as well as
`ssm:PutParameter`.

```typescript sim-ssm-tags
/**
 * Tagging a parameter and deciding a read on its tags.
 */

import {
  AddTagsToResourceCommand,
  GetParameterCommand,
  ListTagsForResourceCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultAccountId: "123456789012" });

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/orders/db-host",
    Type: "String",
    Value: "db.internal",
    Tags: [{ Key: "team", Value: "orders" }],
  }),
);

await simAws.ssm().addTagsToResource(
  new AddTagsToResourceCommand({
    ResourceType: "Parameter",
    ResourceId: "/orders/db-host",
    Tags: [{ Key: "stage", Value: "test" }],
  }),
);

const listed = await simAws.ssm().listTagsForResource(
  new ListTagsForResourceCommand({
    ResourceType: "Parameter",
    ResourceId: "/orders/db-host",
  }),
);

console.log(listed.TagList);
// [ { Key: 'team', Value: 'orders' }, { Key: 'stage', Value: 'test' } ]

await simAws.iam().createRole({
  input: {
    RoleName: "OrdersReader",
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

await simAws.iam().putRolePolicy({
  input: {
    RoleName: "OrdersReader",
    PolicyName: "ReadOwnTeam",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "ssm:GetParameter",
        Resource: "*",
        Condition: { StringEquals: { "ssm:ResourceTag/team": "orders" } },
      },
    }),
  },
});

const read = await simAws
  .ssm()
  .getParameter(new GetParameterCommand({ Name: "/orders/db-host" }), {
    caller: {
      kind: "arn",
      arn: "arn:aws:iam::123456789012:role/OrdersReader",
    },
  });

console.log(read.Parameter?.Value); // "db.internal"
```

## Parameter names

Parameter names use the same validation rules as AWS. A name:

- may contain letters, digits, `_`, `.`, `-` and `/`
- must start with `/` if it contains a hierarchy at all
- may not have more than fifteen hierarchy levels
- may not start with `aws` or `ssm` in any case, which Parameter Store reserves
- may not contain spaces between characters, though surrounding spaces are stripped
- may not make an ARN longer than 1011 characters, counting the ARN prefix for the account and region

## Validating a value

`AllowedPattern` is a regular expression the whole value has to match. The pattern stays with the
parameter, and later writes are held to it until one names another pattern. A value it does not match
fails with `ParameterPatternMismatchException`.

`DataType` validates the value as a named format. `integer`, `boolean`, `url`, `ipv4-address`,
`aws:region` and `json` are among the names Parameter Store takes. `url`, `json` and `jsonc` need the
advanced tier. A write naming no data type stores `text`.

```typescript sim-ssm-value-validation
/**
 * Refusing a value that breaks the pattern its simulated parameter has.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-port",
    Type: "String",
    DataType: "integer",
    AllowedPattern: "[0-9]{4,5}",
    Value: "5432",
  }),
);

try {
  await ssm.putParameter(
    new PutParameterCommand({
      Name: "/myapp/prod/db-port",
      Value: "80",
      Overwrite: true,
    }),
  );
} catch (error) {
  console.log((error as Error).name); // "ParameterPatternMismatchException"
}
```

## Tiers and value size

A standard parameter holds a value of up to 4 KB. `Tier: "Advanced"` raises that to 8 KB and allows
parameter policies. `Tier: "Intelligent-Tiering"` picks the advanced tier when the write needs it, and
the standard tier otherwise. `PutParameter` returns the tier it settled on.

An advanced parameter stays advanced. A write asking to put it back in the standard tier is refused.

## Expiring a parameter

`Policies` attaches parameter policies to an advanced parameter. `Expiration` deletes the parameter at
an instant. `ExpirationNotification` and `NoChangeNotification` put an event on the default event bus.
All three run on [the simulated clock](https://yulinsim.dev/time/ "Simulated time usage docs").

```typescript sim-ssm-parameter-expiration
/**
 * Expiring a simulated parameter by moving the clock.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
simAws.clock().freeze();
await simAws.clock().setTo(new Date("2027-03-01T09:00:00.000Z"));

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/trial-token",
    Type: "String",
    Tier: "Advanced",
    Value: "abc123",
    Policies: JSON.stringify([
      {
        Type: "Expiration",
        Version: "1.0",
        Attributes: { Timestamp: "2027-03-31T09:00:00.000Z" },
      },
    ]),
  }),
);

await simAws.clock().advanceBy({ days: 31 });

console.log(simAws.ssm().findParameter("/myapp/prod/trial-token")); // undefined
```

The policies stay with the parameter across later writes. `Policies: "[{}]"` takes them off. A
`NoChangeNotification` counts from the latest write.

## Reacting to a parameter change

Parameter Store puts a `Parameter Store Change` event on the default event bus of its account and
region when a parameter is created, updated, labelled or deleted. An EventBridge rule can send it to a
Lambda function that reloads its configuration.

```typescript sim-ssm-change-events
/**
 * Seeing the event a simulated parameter change puts on the default bus.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);
await simAws.backgroundTasksComplete();

const [event] = simAws.eventBridge().eventsOn("default");

console.log(event?.source); // "aws.ssm"
console.log(event?.detailType); // "Parameter Store Change"
console.log(event?.detail["operation"]); // "Create"
console.log(event?.detail["name"]); // "/myapp/prod/db-host"
```

A parameter policy taking its action puts a `Parameter Store Policy Action` event there, with
`parameter-name` and `policy-type` in its detail.

## Deploying a parameter from CloudFormation

Simulated CloudFormation creates a parameter from an `AWS::SSM::Parameter` resource, in the stack's
account and region. The parameter is written through `PutParameter`. A template-created parameter is
the same thing an SDK caller would get, with the same name validation, the same ARN, and version 1.

`Ref` on the resource gives the parameter name, as it does on real AWS, and it can be handed straight
to `GetParameter`. `Fn::GetAtt` gives `Arn`, `Type` and `Value`.

```typescript sim-ssm-cloudformation-parameter
/**
 * Deploying a parameter from a CloudFormation template and reading it back.
 */

import { GetParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "config-stack",
  template: {
    Resources: {
      DbHost: {
        Type: "AWS::SSM::Parameter",
        Properties: {
          Name: "/myapp/prod/db-host",
          Type: "String",
          Value: "db.internal",
          Description: "Where the application database lives",
        },
      },
    },
    Outputs: {
      DbHostParameter: {
        Value: { Ref: "DbHost" },
      },
    },
  },
});

await stack.waitForDeployComplete();

// Ref resolves to the parameter name, so it works as a GetParameter Name.
const parameterName = stack.output("DbHostParameter");

const read = await simAws
  .ssm()
  .getParameter(new GetParameterCommand({ Name: parameterName }));

console.log(read.Parameter?.Value); // "db.internal"
console.log(read.Parameter?.Version); // 1
```

A parameter with no `Name` is named from the stack name, the logical ID and a tail derived from
both. A `FeatureFlags` in `config-stack` becomes `config-stack-FeatureFlags-` and twelve more
characters, where real CloudFormation ends the name in twelve random ones. The name carries no
leading slash, putting the parameter at the top of the hierarchy where real CloudFormation puts one
it names itself. Parameter Store counts the ARN prefix towards the 1011 characters a name may use,
and [the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
cover how the stack name and the logical ID share what is left.

An IAM policy granting access to a template-created parameter needs the ARN. `Fn::GetAtt` gives it for
a parameter in the same template. A policy naming any other parameter builds the ARN with `Fn::Sub`,
and drops the name's leading slash:

```yaml
Resource: !Sub "arn:aws:ssm:${AWS::Region}:${AWS::AccountId}:parameter/myapp/prod/db-host"
```

CDK does this for you. `ssm.StringParameter` with `grantRead(fn)` synthesises a template that deploys
here without hand-editing.

A stack update writes a changed `Value` to the deployed parameter as a new version. The parameter keeps
its history and its labels. A change to `Tags` alone leaves the version as it was. A changed `Name`
replaces the parameter.

## Reading a parameter with a dynamic reference

A template reads a parameter that already exists through a `{{resolve:ssm:...}}` dynamic reference.
The reference is replaced with the parameter's value as the resource holding it is created.

`{{resolve:ssm:name}}` reads the current version, and `{{resolve:ssm:name:3}}` reads version 3. A
reference can sit inside a longer string, where only the reference itself is replaced.

```typescript sim-ssm-dynamic-reference
/**
 * Reading an existing parameter from a template with a dynamic reference.
 */

import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "app-stack",
  template: {
    Resources: {
      DbUrl: {
        Type: "AWS::SSM::Parameter",
        Properties: {
          Name: "/myapp/prod/db-url",
          Type: "String",
          Value: "postgres://{{resolve:ssm:/myapp/prod/db-host}}:5432/app",
        },
      },
    },
  },
});

await stack.waitForDeployComplete();

const read = await simAws
  .ssm()
  .getParameter(new GetParameterCommand({ Name: "/myapp/prod/db-url" }));

console.log(read.Parameter?.Value); // "postgres://db.internal:5432/app"
```

CDK emits one of these from `ssm.StringParameter.valueForStringParameter` when a version is given,
and from `fromStringParameterAttributes` with `forceDynamicReference`.

A reference inside `Fn::Sub` is read after the variables around it are substituted, so
`!Sub "{{resolve:ssm:/myapp/${Environment}/db-host}}"` looks up the name the substitution produced.

A `StringList` parameter resolves to the comma-separated string Parameter Store holds, which
`Fn::Split` then splits.

Real CloudFormation makes no dependency out of a dynamic reference, and neither does this. A
parameter another resource of the same stack creates is only there in time when the template says
`DependsOn`.

The parameter is read with `GetParameter`, as the caller deploying the stack. A policy denying that
read fails the resource holding the reference, the way it fails a real deployment. A stack deployed
without a caller reads as the account root.

A `SecureString` parameter is read through `{{resolve:ssm-secure:...}}`, which the next section
covers. `{{resolve:secretsmanager:...}}` reads a secret, and
[simulated Secrets Manager](https://yulinsim.dev/services/secretsmanager/#reading-a-secret-with-a-dynamic-reference)
covers that one.

### A reference the simulation cannot answer

When a reference names a parameter that does not exist, simulated CloudFormation substitutes
`dummy-value-for-<name>` and continues the deployment. This lets a test deploy the rest of a
template without setting up unrelated configuration.

The substitution is recorded on
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without),
naming the property that held the reference and why the value is a stand-in. A version the parameter
never had, a `SecureString`, and a body that is not a name and an optional integer version are all
recorded the same way.

## Reading a SecureString with an ssm-secure reference

`{{resolve:ssm-secure:name}}` reads a `SecureString` parameter and resolves to its decrypted value.
`{{resolve:ssm-secure:name:3}}` reads version 3. The string scanning is the one plain `ssm`
references use, so a reference can sit inside a longer value and inside `Fn::Sub`.

Decryption goes to simulated KMS under the key the parameter was written with, as the caller
deploying the stack. A caller lacking `kms:Decrypt` on a customer managed key fails the resource with
the `AccessDeniedException` a decrypting `GetParameter` raises (see
[A customer managed key needs its own permission](#a-customer-managed-key-needs-its-own-permission)).
A parameter under the `aws/ssm` managed key needs no KMS permission of the caller.

CDK writes one of these from `SecretValue.ssmSecure`, from
`ssm.StringParameter.fromSecureStringParameterAttributes` and from the deprecated
`valueForSecureStringParameter`.

### Where a reference is accepted

Real CloudFormation reads an `ssm-secure` reference in eleven resource properties and refuses it in
every other one. Simulated CloudFormation holds a template to the same list.

| Resource                               | Property                                    |
| -------------------------------------- | ------------------------------------------- |
| `AWS::DirectoryService::MicrosoftAD`   | `Password`                                  |
| `AWS::DirectoryService::SimpleAD`      | `Password`                                  |
| `AWS::ElastiCache::ReplicationGroup`   | `AuthToken`                                 |
| `AWS::IAM::User`                       | `LoginProfile.Password`                     |
| `AWS::KinesisFirehose::DeliveryStream` | `RedshiftDestinationConfiguration.Password` |
| `AWS::OpsWorks::App`                   | `Source.Password`                           |
| `AWS::OpsWorks::Stack`                 | `CustomCookbooksSource.Password`            |
| `AWS::OpsWorks::Stack`                 | `RdsDbInstances.DbPassword`                 |
| `AWS::RDS::DBCluster`                  | `MasterUserPassword`                        |
| `AWS::RDS::DBInstance`                 | `MasterUserPassword`                        |
| `AWS::Redshift::Cluster`               | `MasterUserPassword`                        |

A reference anywhere else fails the resource, naming the property that held it. A template breaking
this rule is broken on real CloudFormation too.

`AWS::IAM::User` `LoginProfile.Password` is the pair a simulated resource holds today, and it is
where CDK writes `SecretValue.ssmSecure`. The other ten name resource types this simulation has yet
to reach.

```typescript sim-ssm-secure-dynamic-reference
/**
 * Reading a SecureString parameter into a resource property from a template.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/console-password",
    Type: "SecureString",
    Value: "hunter2",
  }),
);

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "console-stack",
  template: {
    Resources: {
      ConsoleUser: {
        Type: "AWS::IAM::User",
        Properties: {
          UserName: "ConsoleUser",
          LoginProfile: {
            Password: "{{resolve:ssm-secure:/myapp/prod/console-password}}",
          },
        },
      },
    },
  },
});

await stack.waitForDeployComplete();

const user = simAws
  .iam()
  .users.values()
  .find((each) => each.userName === "ConsoleUser");

console.log(user?.loginProfile?.password); // "hunter2"
```

A reference naming a `String` or a `StringList` parameter fails the resource, as real CloudFormation
fails it. Read a parameter stored in the clear with a plain `{{resolve:ssm:...}}` reference.

### An ssm-secure reference the simulation cannot answer

The best-effort path is the one plain `ssm` references take. A reference naming a parameter that was
never created, or a version the parameter never had, resolves to `dummy-value-for-<name>` and the
stack carries on deploying. So does a body that is not a name and an optional integer version. Each
substitution is recorded on
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without).

## Reading a parameter through a template Parameter

A template `Parameters` entry declared as `AWS::SSM::Parameter::Value<String>` is given a parameter
name, and `Ref` on it gives the value held under that name in the stack's account and region. The
name comes from the value passed to `CreateStack`, and from the template `Default` when no value is
passed.

```typescript sim-ssm-template-parameter-value
/**
 * Reading configuration into a template through a Parameter Store value type.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/uploads-bucket",
    Type: "String",
    Value: "myapp-prod-uploads",
  }),
);

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "app-stack",
  template: {
    Parameters: {
      UploadsBucketName: {
        Type: "AWS::SSM::Parameter::Value<String>",
        Default: "/myapp/prod/uploads-bucket",
      },
    },
    Resources: {
      UploadsBucket: {
        Type: "AWS::S3::Bucket",
        Properties: { BucketName: { Ref: "UploadsBucketName" } },
      },
    },
  },
});

await stack.waitForDeployComplete();

// The Bucket was created under the name the parameter holds.
console.log(simAws.s3().getSimBucketByName("myapp-prod-uploads")?.bucketName);
// "myapp-prod-uploads"
```

CDK emits this Parameter from `ssm.StringParameter.valueForStringParameter(scope, name)` called
without a version, carrying the name as the `Default`.

`AWS::SSM::Parameter::Value<List<String>>` resolves to the stored comma-separated string split into
a list, which `Fn::Select` then reads by index. `AWS::SSM::Parameter::Value<CommaDelimitedList>`
resolves the same way. `ssm.StringListParameter.fromListParameterAttributes` without a version emits
the first of the two.

The `Parameters` section is read before any resource is created, as it is on real AWS. A name a
resource of the same stack goes on to create is never there in time, whatever the template says
about `DependsOn`.

The stored value goes unchecked against the inner type. A name held against something other than an
image ID resolves under `AWS::SSM::Parameter::Value<AWS::EC2::Image::Id>`, where real CloudFormation
refuses the stack.

### A name the simulation cannot answer

The same best-effort answer a dynamic reference gets. A name Parameter Store has never held resolves
to `dummy-value-for-<name>`, and the stack carries on deploying. A `SecureString` resolves that way
too, since real CloudFormation refuses to read one into a template Parameter.

The substitution is recorded on
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without).
The `logicalId` names the template Parameter, the `resourceType` gives its declared type, and the
`path` is `Parameters.<parameter name>`.

## Reading configuration in a Lambda handler

Function code that reads its configuration on cold start needs no special treatment. Any
`@aws-sdk/client-ssm` client the handler creates is intercepted and dispatched with the function's
execution role as the caller. The role's policy decides whether the read succeeds.

```typescript sim-ssm-lambda-handler-config
/**
 * A simulated Lambda handler reading its configuration from Parameter Store.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;
const regionName = simAws.defaultRegionName;

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ConfigReaderRole",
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
    RoleName: "ConfigReaderRole",
    PolicyName: "ReadConfig",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "ssm:GetParameter",
        Resource: `arn:aws:ssm:${regionName}:${accountId}:parameter/myapp/prod/*`,
      },
    }),
  }),
);

const handlerCode = [
  'const { SSMClient, GetParameterCommand } = require("@aws-sdk/client-ssm");',
  "exports.handler = async () => {",
  "  const client = new SSMClient({});",
  '  const command = new GetParameterCommand({ Name: "/myapp/prod/db-host" });',
  "  const out = await client.send(command);",
  "  return out.Parameter.Value;",
  "};",
].join("\n");

const zipFile = makeLambdaCodeZip({ "index.js": handlerCode });

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "config-reader",
    Role: role.Role.Arn,
    Handler: "index.handler",
    Code: { ZipFile: zipFile },
  }),
);

await simAws.backgroundTasksComplete();

const invoked = await simAws
  .lambda()
  .invoke(new InvokeCommand({ FunctionName: "config-reader" }));

console.log(Buffer.from(invoked.Payload ?? []).toString("utf8")); // "db.internal"
```

## Reading a parameter through the Parameters and Secrets extension

A handler can read parameters from the
[AWS Parameters and Secrets Lambda extension](https://docs.aws.amazon.com/systems-manager/latest/userguide/ps-integration-lambda-extensions.html)
over HTTP. Give the function the extension's layer ARN in `Layers`. Its handler can then call
`http://localhost:2773/systemsmanager/parameters/get`, with the function's `AWS_SESSION_TOKEN` in
the `X-Aws-Parameters-Secrets-Token` header.

```typescript sim-ssm-lambda-extension
/**
 * A simulated Lambda handler reading a parameter from the AWS Parameters and
 * Secrets Lambda extension.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultRegionName: "us-east-1" });

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ExtensionReaderRole",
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
    RoleName: "ExtensionReaderRole",
    PolicyName: "ReadConfig",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "ssm:GetParameter",
        Resource: `arn:aws:ssm:us-east-1:${simAws.defaultAccountId}:parameter/myapp/prod/*`,
      },
    }),
  }),
);

const handlerCode = `
  exports.handler = async () => {
    const name = encodeURIComponent("/myapp/prod/db-host");
    const response = await fetch(
      "http://localhost:2773/systemsmanager/parameters/get?name=" + name,
      {
        headers: {
          "X-Aws-Parameters-Secrets-Token": process.env.AWS_SESSION_TOKEN,
        },
      },
    );
    const { Parameter } = await response.json();
    return Parameter.Value;
  };
`;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "extension-reader",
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
  .invoke(new InvokeCommand({ FunctionName: "extension-reader" }));

console.log(Buffer.from(invoked.Payload ?? []).toString("utf8")); // "db.internal"
```

The request is answered in process and no port is opened. Each function has an extension of its own,
and two functions can use port 2773 at once. The handler can make the request with `fetch` or with
`node:http`, and it can be zip code or a real in-process function.

The query takes `name`, `version`, `label` and `withDecryption`. A request with both `version` and
`label` uses the one that comes first in the URL. The read is a `GetParameter` authorized as the
function's execution role, and a `SecureString` under a customer managed key needs `kms:Decrypt` as
well.

### How long a parameter is cached

The extension caches each parameter for 300 seconds of simulated time. Until then the handler gets
the cached value, even where the parameter has changed.
[Advancing the clock](https://yulinsim.dev/time/) past the time to live brings the new value. The
function's environment variables change how the extension runs:

| Variable                                     | Values        | Default |
| -------------------------------------------- | ------------- | ------- |
| `SSM_PARAMETER_STORE_TTL`                    | 0 to 300      | 300     |
| `SECRETS_MANAGER_TTL`                        | 0 to 300      | 300     |
| `PARAMETERS_SECRETS_EXTENSION_CACHE_ENABLED` | TRUE or FALSE | TRUE    |
| `PARAMETERS_SECRETS_EXTENSION_CACHE_SIZE`    | 0 to 1000     | 1000    |
| `PARAMETERS_SECRETS_EXTENSION_HTTP_PORT`     | 1 to 65535    | 2773    |

A time to live of 0 turns the cache off for that service. The cache starts empty again when the
function's code or configuration changes. A value outside the range fails the invocation with
`Extension.ConfigInvalid`.

### The layer that turns the extension on

The ARN has to be the one AWS publishes in the function's Region, for the function's architecture.
The version number on the end is not checked. `CreateFunction` refuses an ARN with another Region's
publishing account in it. An `arm64` function given the `x86_64` layer is created, but its extension
does not start.

A function without the layer has nothing answering on port 2773. The request goes to the machine
running the test, which normally refuses the connection.

## Account and region scoping

A parameter belongs to one account and region, as it does on real AWS. The same name in another
scope is another parameter.

```typescript sim-ssm-scoping
/**
 * The same simulated parameter name in two Account and Region scopes.
 */

import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws
  .account("111111111111")
  .region("eu-west-2")
  .ssm()
  .putParameter(
    new PutParameterCommand({
      Name: "/myapp/db-host",
      Type: "String",
      Value: "eu.db.internal",
    }),
  );

await simAws
  .account("222222222222")
  .region("us-east-1")
  .ssm()
  .putParameter(
    new PutParameterCommand({
      Name: "/myapp/db-host",
      Type: "String",
      Value: "us.db.internal",
    }),
  );

const read = await simAws
  .account("111111111111")
  .region("eu-west-2")
  .ssm()
  .getParameter(new GetParameterCommand({ Name: "/myapp/db-host" }));

console.log(read.Parameter?.ARN);
// "arn:aws:ssm:eu-west-2:111111111111:parameter/myapp/db-host"
```

## SecureString parameters

A `SecureString` value is encrypted through simulated KMS, under the `aws/ssm` AWS managed key unless
the request names a key of its own. Simulated KMS creates that managed key the first time something
asks for it, with no setup needed.

A read returns the ciphertext unless it asks for decryption. This is the mistake that is easy to make
and hard to see. A handler that forgets `WithDecryption` parses a base64 blob as if it were a
password.

```typescript sim-ssm-secure-string
/**
 * Writing and reading a simulated SecureString parameter.
 */

import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-password",
    Type: "SecureString",
    Value: "hunter2",
  }),
);

const encrypted = await ssm.getParameter(
  new GetParameterCommand({ Name: "/myapp/prod/db-password" }),
);

console.log(encrypted.Parameter?.Value); // a base64 ciphertext, not "hunter2"

const decrypted = await ssm.getParameter(
  new GetParameterCommand({
    Name: "/myapp/prod/db-password",
    WithDecryption: true,
  }),
);

console.log(decrypted.Parameter?.Value); // "hunter2"
```

`WithDecryption` on a `String` or `StringList` parameter is ignored, as real Parameter Store ignores
it.

Pass `KeyId` to encrypt under a customer managed key instead. A `KeyId` naming a key that is absent,
disabled, or pending deletion fails with `InvalidKeyId`. That is how real Parameter Store reports
every KMS key problem.

Each value is bound to its own parameter's ARN as the KMS encryption context, under the
`PARAMETER_ARN` key. A ciphertext lifted out of one parameter cannot be decrypted as another.

### A customer managed key needs its own permission

Encrypting and decrypting go to simulated KMS as the caller, not as the service. Under a customer
managed key a write needs `kms:Encrypt` on the key on top of `ssm:PutParameter` on the parameter, and
a decrypting read needs `kms:Decrypt` on top of `ssm:GetParameter`. A role granted one and not the
other fails here, ahead of a deployment.

An advanced tier write needs `kms:GenerateDataKey` in place of `kms:Encrypt`, because the value is
encrypted under a data key. Its decrypting read needs `kms:Decrypt` as before.

```typescript sim-ssm-secure-string-permissions
/**
 * A Role allowed to read a simulated SecureString but not to decrypt it.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateKeyCommand } from "@aws-sdk/client-kms";
import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;

const key = await simAws
  .kms()
  .createKey(new CreateKeyCommand({ Description: "Parameter key" }));

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-password",
    Type: "SecureString",
    Value: "hunter2",
    KeyId: key.KeyMetadata?.Arn,
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ConfigReader",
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

// The parameter is allowed, the key is not.
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "ConfigReader",
    PolicyName: "ReadDbPassword",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "ssm:GetParameter",
        Resource: "*",
      },
    }),
  }),
);

const caller = { kind: "arn", arn: role.Role.Arn } as const;

try {
  await simAws.ssm().getParameter(
    new GetParameterCommand({
      Name: "/myapp/prod/db-password",
      WithDecryption: true,
    }),
    { caller },
  );
} catch (error) {
  console.log((error as Error).name); // "AccessDeniedException"
}
```

### The aws/ssm managed key allows the read itself

A parameter naming no key is encrypted under the `aws/ssm` AWS managed key. That key's policy allows
the cryptographic actions to a wildcard principal under `kms:ViaService` and `kms:CallerAccount`
conditions, and Parameter Store satisfies both. A grant of that shape delegates nothing to IAM. A
role holding `ssm:GetParameter` and nothing on KMS reads the decrypted value, as it does in an
account, and withholding that access takes an explicit `Deny`.

`GetParameters` and `GetParametersByPath` decrypt through the same path and on the same permission.
A `SecureString` write under the managed key asks for no KMS permission either.

A `kms:Decrypt` grant scoped with a `kms:ViaService` condition (the shape a stack writes when the
key is chosen after synthesis) still works, and it is what a customer managed key wants.

The key stays out of reach of anything calling KMS directly. The same role handed the stored
ciphertext cannot decrypt it through `Decrypt`, because the policy's `kms:ViaService` condition
matches only a request that arrived through Systems Manager. A caller in another account is refused
by the `kms:CallerAccount` condition.

An ECS task resolves a `secrets` entry through this path. An execution role holding
`ssm:GetParameter` alone reads a managed key `SecureString` into a container's environment.

```typescript sim-ssm-secure-string-managed-key
/**
 * Reading a simulated SecureString under the aws/ssm managed key.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-password",
    Type: "SecureString",
    Value: "hunter2",
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ConfigReader",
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

// The parameter, and nothing on KMS.
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "ConfigReader",
    PolicyName: "ReadDbPassword",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: { Effect: "Allow", Action: "ssm:GetParameter", Resource: "*" },
    }),
  }),
);

const read = await simAws.ssm().getParameter(
  new GetParameterCommand({
    Name: "/myapp/prod/db-password",
    WithDecryption: true,
  }),
  { caller: { kind: "arn", arn: role.Role.Arn } },
);

console.log(read.Parameter?.Value); // "hunter2"
```

`DescribeParameters` reports the key of each `SecureString` as `KeyId`, in the form the write named
it. A write naming no key reports `alias/aws/ssm`.

## Supported operations

Simulated Parameter Store supports:

- `PutParameterCommand`, creating a parameter or overwriting one
- `GetParameterCommand`, by name or ARN, with a `:version` or `:label` selector
- `GetParametersCommand`, reporting names it could not resolve in `InvalidParameters`
- `GetParametersByPathCommand`, with and without `Recursive`, and with `ParameterFilters`
- `GetParameterHistoryCommand`, `LabelParameterVersionCommand` and `UnlabelParameterVersionCommand`
- `DeleteParameterCommand` and `DeleteParametersCommand`
- `DescribeParametersCommand`, with `ParameterFilters`
- `AddTagsToResourceCommand`, `RemoveTagsFromResourceCommand` and `ListTagsForResourceCommand` on
  parameters, with tags reaching IAM as `aws:ResourceTag/<key>`
- `String`, `StringList` and `SecureString` parameter types
- `SecureString` values encrypted through simulated KMS, decrypted only with `WithDecryption`
- Standard, advanced and intelligent tiering, with envelope encryption of an advanced `SecureString`
- `AllowedPattern`, and every `DataType` but `aws:ec2:image` and `aws:ssm:integration`
- `Expiration`, `ExpirationNotification` and `NoChangeNotification` parameter policies
- `Parameter Store Change` and `Parameter Store Policy Action` events on the default event bus
- The `AWS::SSM::Parameter` CloudFormation resource, including `Ref`, `Fn::GetAtt` and updates in place
- `{{resolve:ssm:...}}` dynamic references in CloudFormation resource properties, by version or by
  current value, embedded in a longer string and inside `Fn::Sub`
- `{{resolve:ssm-secure:...}}` dynamic references, decrypting the `SecureString` through the KMS key
  it was written under, in the eleven resource properties CloudFormation reads one in
- `StringList` parameters read through a dynamic reference as the comma-separated string `Fn::Split`
  then splits
- `AWS::SSM::Parameter::Value<String>` template parameters, resolving `Ref` to the stored value
- `AWS::SSM::Parameter::Value<List<String>>` and `<CommaDelimitedList>` template parameters,
  resolving `Ref` to the stored string split into a list
- Parameter name validation, including hierarchy depth and the reserved `aws` and `ssm` prefixes
- Authorization of every operation by simulated IAM, against the real IAM action and ARN, with the
  `ssm:Overwrite`, `ssm:Policies` and `ssm:Recursive` condition keys
- Calls made from inside a simulated Lambda handler, authorized as the function's execution role
- The AWS Parameters and Secrets Lambda extension's HTTP endpoint, on a function with its layer, with
  its cache on simulated time

## Limitations

- A parameter policy acts at the instant it is due. AWS runs policies from a periodic scan, and one can
  act later there.
- An expired parameter puts a `Parameter Store Policy Action` event on the bus, and no
  `Parameter Store Change` event with it.
- `UnlabelParameterVersion` puts no event on the bus. The AWS documentation describes none for it.
- `AllowedPattern` is compiled as a JavaScript regular expression, where Parameter Store compiles a
  Java one. Syntax that only Java has (`\A`, `\p{Alpha}`, `(?i)`) fails with
  `InvalidAllowedPatternException`. A template declaring such a pattern deploys the parameter without
  it, and records `AllowedPattern` as an ignored property.
- A write naming no `Tier` creates a standard parameter. The account setting that changes the default
  tier is left out.
- `KeyId` on a `String` or `StringList` parameter is refused, since nothing would encrypt a value
  stored in the clear.
- The `aws:ec2:image` and `aws:ssm:integration` data types are refused. Parameter Store validates each
  against another service. A template declaring one deploys the parameter as `text`, and records
  `DataType` as an ignored property.
- `DescribeParameters` refuses the deprecated `Filters`. Use `ParameterFilters`.
- A `KeyId` filter matches the key as the parameter reports it. An alias and the ARN of the key behind
  it are different values.
- `DescribeParameters` refuses `Shared: true`, and a read naming the ARN of a parameter in another
  account or region is refused. Parameters cannot be shared between simulated accounts, and there is
  no resource policy support.
- There is no per-account parameter count limit, so `ParameterLimitExceeded` never happens.
- Deletion is immediate. Real Parameter Store asks for thirty seconds before a deleted name is
  reused, where here the name is free straight away.
- `AWS::SSM::Parameter` refuses `Type: SecureString`, as real CloudFormation refuses it for this
  resource type. The plaintext value would sit in the template.
- The other `AWS::SSM::*` resource types (`Document`, `Association`, `MaintenanceWindow`,
  `PatchBaseline`, `ResourceDataSync` and the rest) are reported as unsupported and skipped.
- Deploying an `AWS::SSM::Parameter` under a name that is already taken is refused.
- A template parameter typed as `AWS::SSM::Parameter::Value<...>` is read once, while the
  `Parameters` section is. Real CloudFormation does the same, so a name that only exists once the
  stack has deployed resolves to a stand-in value here and fails the stack there.
- The value a template parameter resolves to goes unvalidated against the inner type. The
  `AWS::EC2::*` and `AWS::Route53::HostedZone::Id` inner types name EC2 and Route53 resources, which
  this simulation holds none of.
- A `{{resolve:ssm:...}}` or `{{resolve:ssm-secure:...}}` reference naming a parameter, or a
  version, that simulated Parameter Store has never held resolves to `dummy-value-for-<name>` and
  records the substitution. Real CloudFormation fails the stack. A template parameter naming one
  gets the same stand-in value.
- An `ssm-secure` reference reads the stack's own account and region. A parameter in another account
  is out of reach on real CloudFormation as well.
- A Secrets Manager secret cannot be read through Parameter Store. A name under
  `/aws/reference/secretsmanager/` is refused like any other reserved name.
- Public parameters under `/aws/service/...` do not exist, and names under the reserved `aws` and
  `ssm` prefixes are refused, as they are on real AWS.
- AWS documents no error responses for the Parameters and Secrets extension. Simulated Lambda answers
  401 where the token is missing or wrong, and 400 where the request is malformed or the read fails.
  The body is a JSON `message` naming the error, and a failed read is not cached.
- The Parameters and Secrets extension refuses a query parameter AWS does not document.
- The Parameters and Secrets extension answers handler code only. A request made while the
  function's module is loading reaches the network.
- The Parameters and Secrets extension shares one cache between parameters and secrets. A full cache
  drops the answer read longest ago. AWS does not document how the real one makes room.
- `PARAMETERS_SECRETS_EXTENSION_MAX_CONNECTIONS`, `PARAMETERS_SECRETS_EXTENSION_LOG_LEVEL`,
  `SSM_PARAMETER_STORE_TIMEOUT_MILLIS` and `SECRETS_MANAGER_TIMEOUT_MILLIS` have no effect, and the
  extension writes no logs.
- Systems Manager is otherwise left out. Run Command, Session Manager, Patch Manager, State Manager,
  Automation, inventory and maintenance windows are all absent.
- SSM is not served as an HTTP API by `serveSimAws`.
