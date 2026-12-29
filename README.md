# <img src="https://yulinsim.dev/favicon.png" alt="Yulin logo" width="28" height="28">&nbsp;&nbsp;Yulin local AWS simulator

[![npm version](https://img.shields.io/npm/v/%40kensio%2Fyulin)](https://www.npmjs.com/package/@kensio/yulin)
![CI](https://img.shields.io/github/actions/workflow/status/kensioSoftware/yulin/pr.yml?label=CI)
![Coverage](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/hughgrigg/60631670004a3f173e7b379bfb9d5072/raw/coverage.json)
![Node](https://img.shields.io/node/v/%40kensio%2Fyulin)
![TypeScript](https://img.shields.io/badge/TS-TypeScript-3178C6)
![License](https://img.shields.io/npm/l/%40kensio%2Fyulin)

AWS system behaviour simulation for isolated unit testing, local development and CI.

[https://yulinsim.dev/](https://yulinsim.dev/ "Yulin local AWS simulator docs website")

## Installation

```bash
npm i -D @kensio/yulin
```

## Service specific docs

- [ACM](https://yulinsim.dev/services/acm/ "Simulated ACM docs")
- [API Gateway HTTP and WebSocket APIs](https://yulinsim.dev/services/apigatewayv2/ "Simulated API Gateway HTTP and WebSocket API docs")
- [API Gateway REST APIs](https://yulinsim.dev/services/apigateway/ "Simulated API Gateway REST API docs")
- [Athena](https://yulinsim.dev/services/athena/ "Simulated Amazon Athena docs")
- [AWS Backup](https://yulinsim.dev/services/backup/ "Simulated AWS Backup docs")
- [Bedrock](https://yulinsim.dev/services/bedrock/ "Simulated Amazon Bedrock docs")
- [CloudFormation](https://yulinsim.dev/services/cloudformation/ "Simulated CloudFormation docs")
- [CloudFront](https://yulinsim.dev/services/cloudfront/ "Simulated CloudFront docs")
- [CloudWatch metrics](https://yulinsim.dev/services/cloudwatch/ "Simulated CloudWatch metrics docs")
- [Cognito user pools](https://yulinsim.dev/services/cognito/ "Simulated Cognito user pools docs")
- [DynamoDB](https://yulinsim.dev/services/dynamodb/ "Simulated DynamoDB docs")
- [ECR](https://yulinsim.dev/services/ecr/ "Simulated ECR docs")
- [ECS](https://yulinsim.dev/services/ecs/ "Simulated ECS docs")
- [Elastic Load Balancing](https://yulinsim.dev/services/elbv2/ "Simulated Application Load Balancer docs")
- [EventBridge](https://yulinsim.dev/services/eventbridge/ "Simulated EventBridge docs")
- [Glue](https://yulinsim.dev/services/glue/ "Simulated Glue Data Catalog docs")
- [IAM](https://yulinsim.dev/services/iam/ "Simulated IAM docs")
- [Kinesis Data Firehose](https://yulinsim.dev/services/firehose/ "Simulated Kinesis Data Firehose docs")
- [Kinesis Data Streams](https://yulinsim.dev/services/kinesis/ "Simulated Kinesis Data Streams docs")
- [KMS](https://yulinsim.dev/services/kms/ "Simulated KMS docs")
- [Lambda](https://yulinsim.dev/services/lambda/ "Simulated Lambda docs")
- [CloudWatch Logs](https://yulinsim.dev/services/logs/ "Simulated CloudWatch Logs docs")
- [Organizations](https://yulinsim.dev/services/organizations/ "Simulated Organizations service control policies docs")
- [Personalize](https://yulinsim.dev/services/personalize/ "Simulated Amazon Personalize docs")
- [Rekognition](https://yulinsim.dev/services/rekognition/ "Simulated Rekognition docs")
- [Route53](https://yulinsim.dev/services/route53/ "Simulated Route53 docs")
- [S3](https://yulinsim.dev/services/s3/ "Simulated S3 docs")
- [Scheduler](https://yulinsim.dev/services/scheduler/ "Simulated EventBridge Scheduler docs")
- [Secrets Manager](https://yulinsim.dev/services/secretsmanager/ "Simulated Secrets Manager docs")
- [SES](https://yulinsim.dev/services/ses/ "Simulated SES docs")
- [SNS](https://yulinsim.dev/services/sns/ "Simulated SNS docs")
- [SQS](https://yulinsim.dev/services/sqs/ "Simulated SQS docs")
- [SSM Parameter Store](https://yulinsim.dev/services/ssm/ "Simulated SSM Parameter Store docs")
- [Step Functions](https://yulinsim.dev/services/stepfunctions/ "Simulated Step Functions docs")
- [STS](https://yulinsim.dev/services/sts/ "Simulated STS docs")
- [WAFv2](https://yulinsim.dev/services/wafv2/ "Simulated WAFv2 docs")

## Feature specific docs

- [AI skill](https://yulinsim.dev/ai-skill/ "Yulin AI skill docs")
- [The AWS CLI](https://yulinsim.dev/cli/ "The AWS CLI against simulated AWS docs")
- [AWS SDK interception](https://yulinsim.dev/sdk/ "Simulated AWS SDK docs")
- [Event factories](https://yulinsim.dev/factories/ "Test factories for AWS event shapes docs")
- [Linting CloudFront Functions JS2](https://yulinsim.dev/lint/ "CloudFront Functions JS2 lint config docs")
- [Non-AWS dependencies](https://yulinsim.dev/non-aws-dependencies/ "Dependencies Yulin does not simulate docs")
- [Serving on localhost](https://yulinsim.dev/serve/ "Serving simulated AWS on localhost docs")
- [Simulated time](https://yulinsim.dev/time/ "Simulated time docs")
- [Test suite setup](https://yulinsim.dev/testing/ "Sharing one Yulin environment across a test suite")
- [Terraform](https://yulinsim.dev/terraform/ "Deploying Terraform into simulated AWS docs")

Every page listed above also ships inside the package as markdown, documenting the version
installed. `node_modules/@kensio/yulin/llms.txt` indexes them, and a coding agent with no network
reach can read them from there.

## Usage

### Set up Yulin once for the test suite

An application test suite should normally create one Yulin environment in its Vitest setup. Install
SDK interception and deploy the application's simulated infrastructure there, then let every test
use that state. Treat the environment like an AWS account or a LocalStack container that belongs to
the suite.

Keep tests independent by giving their records and resources unique names. A fresh `SimAws` or
`SimSdk` for every test or test file is supported, but it is intended for cases that specifically
need an empty simulated account.

The simulated clock is shared too. Most tests should leave it alone and use the suite environment.
Put tests that call `freeze()`, `setTo(...)`, `advanceBy(...)`, or `resume()` in a separate group with
a fresh Yulin environment for each test.

The [test suite setup guide](https://yulinsim.dev/testing/ "Sharing one Yulin environment across a test suite")
shows the Vitest configuration, shared deployment, and SDK interception.

### Intercept AWS SDK clients

If your code uses the AWS SDK, you can intercept its clients and route their Commands to simulated
AWS services. Your implementation code uses the SDK as normal and never needs to know a simulator is
answering:

```typescript
import {
  CreateBucketCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { SimSdk } from "@kensio/yulin/sdk";

const simSdk = new SimSdk();
simSdk.intercept(S3Client); // Intercepts every instance of the client class.

// The code under test uses the AWS SDK as normal.
const s3Client = new S3Client({ region: "eu-west-2" });
await s3Client.send(new CreateBucketCommand({ Bucket: "foo-bucket" }));
await s3Client.send(
  new PutObjectCommand({
    Bucket: "foo-bucket",
    Key: "foo.txt",
    Body: "Hello, world!",
  }),
);

const output = await s3Client.send(
  new GetObjectCommand({ Bucket: "foo-bucket", Key: "foo.txt" }),
);
console.log(await output.Body?.transformToString()); // "Hello, world!"

simSdk.restoreAll(); // Or `using simSdk = new SimSdk();` to restore on scope exit.
```

You can intercept a client class, as above, or a single client instance. The simulated Account and
Region scope is resolved per send. The Region comes from the sending client's configuration, and the
Account from the ambient `simAws.runAs(...)` caller when one is set, falling back to the simulation
defaults.

Each `SimSdk` owns its own isolated simulated AWS, available as `simSdk.simAws` when a test needs
to seed or inspect simulated state directly. To share state with an existing simulation, wrap it
with `new SimSdk({ simAws })`.

See the [simulated AWS SDK docs](https://yulinsim.dev/sdk/ "Simulated AWS SDK docs") for full usage.

### Direct interaction with simulated AWS

You can also create and interact directly with a simulated AWS:

```typescript
import { SimAws } from "@kensio/yulin";
import { CreateTableCommand } from "@aws-sdk/client-dynamodb";

const simAws = new SimAws();

// Default Account and Region.
await simAws.dynamoDb().createTable(
 new CreateTableCommand({
   TableName: "FoobarTable",
   KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
   AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
   BillingMode: "PAY_PER_REQUEST",
 }),
);

// Specify Account.
await simAws.account("111111111111").dynamoDb().createTable({ ... });

// Specify Region.
await simAws.region("eu-west-2").dynamoDb().createTable({ ... });

// Specify Account and Region.
await simAws.account("111111111111").region("eu-west-2").dynamoDb().createTable({ ... });
```

AWS state is simulated internally. A test can drive realistic interactions across several AWS
services at once.

An Account ID is a plain string wherever one is accepted. Code that wants to name the type can get a
`SimAwsAccountId` from `simAwsAccountId(...)`, which refuses anything that is not a 12-digit AWS
Account ID, or from `makeSimAwsAccountId()` when a test just needs an arbitrary one.

```typescript
import { makeSimAwsAccountId, simAwsAccountId } from "@kensio/yulin";

const accountId = simAwsAccountId("111111111111");
const someOtherAccountId = makeSimAwsAccountId();
```

Each instance of `SimAws` is encapsulated. Application tests should usually share one instance from
suite setup. Create another instance when a test needs a separate simulated account with no shared
state.

If you prefer, you can also instantiate simulated services individually:

```typescript
import { SimS3 } from "@kensio/yulin/s3";
import { CreateBucketCommand } from "@aws-sdk/client-s3";

const simS3 = new SimS3();

await simS3.createBucket(new CreateBucketCommand({ Bucket: "foo-bucket" }));
```

That simulated service then has its own isolated state.

### Serve simulated AWS on localhost

You can listen on a port to serve your simulated AWS on localhost:

```typescript
import { SimAws } from "@kensio/yulin";
import { serveSimAws } from "@kensio/yulin/serve";
import {
  CreateBucketCommand,
  PutBucketWebsiteCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";

const simAws = new SimAws();
const srv = await serveSimAws({ simAws }); // Chooses available port on localhost.

const simS3 = simAws.region("eu-west-2").s3();
await simS3.createBucket(new CreateBucketCommand({ Bucket: "foo-site" }));
await simS3.putBucketWebsite(
  new PutBucketWebsiteCommand({
    Bucket: "foo-site",
    WebsiteConfiguration: {
      IndexDocument: {
        Suffix: "index.html",
      },
    },
  }),
);
await simS3.putObject(
  new PutObjectCommand({
    Bucket: "foo-site",
    Key: "foo/index.html",
    Body: "<h1>Hello, world!</h1>",
    Metadata: {
      "content-type": "text/html; charset=utf-8",
    },
  }),
);

const bucketWebsiteUrl = srv.localUrl(simS3.getBucketWebsiteUrl("foo-site"));
console.log(bucketWebsiteUrl.toString());

// Fetch /foo/index.html from the simulated S3 bucket website via port on localhost.
const res = await fetch(new URL("/foo/", bucketWebsiteUrl));
```

#### Send requests without a port

A test usually wants the same requests with nothing listening. `SimAwsHttp` answers a Fetch API
`Request` with a `Response` in process. There is no port for parallel test files to collide over,
and no server to start or tear down:

```typescript
import { SimAws } from "@kensio/yulin";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const simAwsHttp = new SimAwsHttp({ simAws });

// Build the simulated environment the requests are answered from here.

const response = await simAwsHttp.fetch("https://www.example.com/");
```

A URL a simulated service gives out is fetched as it is, with no `localUrl(...)` adapting, and a
hostname a simulated Route53 answers for is requested by its own name. Both routes go through the
same authentication, routing and service code. Reach for `serveSimAws` when the request comes from
outside the process. See the
[serving docs](https://yulinsim.dev/serve/ "Serving simulated AWS on localhost docs") for how to choose.

#### Restarting a served environment

A served environment takes an available port by default. The URL changes every time the process
starts. Pin a port to keep the URL the same across restarts:

```typescript
const srv = await serveSimAws({ simAws, port: 4599 });
```

Closing the server ends the connections it is holding, and the process can then exit. An open
browser tab would otherwise keep it alive. Yulin installs no signal handlers, so call `close()` from
your own:

```typescript
process.on("SIGTERM", () => {
  srv.close();
});
```

A restart usually overlaps the process it is replacing. `listen` waits a couple of seconds for a
pinned port that is still held, then throws `SimAwsLocalPortInUse` naming the port. Something other
than the outgoing process owns it by then.

#### Reload the browser on a restart

Yulin is the only thing in the response path of a page it serves, and it can tell the browser to
reload. Turning `liveReload` on puts a small script into the HTML pages served to browsers, and the
page reloads itself when the process restarts:

```typescript
const srv = await serveSimAws({ simAws, port: 4599, liveReload: true });
```

`srv.reload()` reloads connected browsers for a change that needs no restart. Live reload is off by
default, since an injected page is not byte for byte what the real service returns.

Run the dev script through `yulin watch` and a save is the whole loop, with the process restarted and
the page refreshed:

```bash
yulin watch -- tsx dev.ts
```

It watches the working directory. It also watches the paths Yulin is holding that a module graph
never mentions, a directory mounted into a Bucket and a synthesized template. See the
[serving docs](https://yulinsim.dev/serve/ "Serving simulated AWS on localhost docs") for what gets the script, what
is watched, and what is not.

#### Update a stack when its template changes

A synthesized template is data, and a change to one needs no restart. Deploy it with `watch` and
Yulin applies the file again whenever it changes, updating the stack in place:

```typescript
await simAws.cloudFormation().deployTemplateFile({
  templatePath: "cdk.out/SiteStack.template.json",
  watch: {
    onUpdated: () => {
      srv.reload();
    },
  },
});
```

Resources the change left alone keep what they hold, so simulated S3, DynamoDB and SQS survive a
`cdk synth`. Under `yulin watch` the template is left to the process watching it, and never triggers
a restart. See the
[CloudFormation docs](https://yulinsim.dev/services/cloudformation/ "Simulated CloudFormation docs") for what an
update does to each resource.

### Control simulated time

Each simulated AWS has its own clock, which you can freeze, set, or advance. This lets a test
exercise behaviour that only happens once time passes, without waiting for it and without replacing
the clock for the whole process:

```typescript
import { SimAws } from "@kensio/yulin";
import { AssumeRoleCommand } from "@aws-sdk/client-sts";

const simAws = new SimAws();

// Assumes a ReportingRole this Account is already allowed to assume; the
// simulated time docs below show the same example with its IAM setup.
const { Credentials } = await simAws.sts().assumeRole(
  new AssumeRoleCommand({
    RoleArn: `arn:aws:iam::${simAws.defaultAccountId}:role/ReportingRole`,
    RoleSessionName: "reporting-session",
    DurationSeconds: 900,
  }),
);

await simAws.clock().advanceBy({ minutes: 20 });

// Those session credentials have now expired.
```

Advancing runs whatever falls due during the interval and returns once the simulation has settled.
The next line can assert. Time belongs to the `SimAws` instance, so moving it never disturbs another
simulation, or the real clock. See the
[simulated time docs](https://yulinsim.dev/time/ "Simulated time docs") for full usage.

## What is Yulin?

TLDR: Yulin is an AWS simulator for testing Node.js applications.

The simulation runs in the same single process as the test and the application
under test, and not just on the same machine. No network or external i/o is
involved. That is what "isolated" refers to.

This "isolated system" approach to testing has a few advantages:

- Tests run fast as everything is in memory with no real networking.
- Test set-up is quick and uncomplicated, as there are no containers or extra
  dependencies to manage.
- It's straightforward to use multiple other mocks and simulators alongside
  Yulin, such as [nock](https://github.com/nock/nock), as Yulin makes no
  assumptions about the environment.
- You can control everything in each isolated test process, including the
  current time, even when multiple different AWS services are simulated.
- One test can cover **meaningful system behaviour** across multiple AWS
  services and applications, such as Lambdas sending events to SQS queues to be
  picked up by other Lambdas, or DynamoDB streams triggering Lambdas.

That last point matters most. Yulin exists to make efficient tests that cover
the logical behaviour of a system, in contrast to microscopic unit tests with
fiddly mocks and brittle assertions. The behaviours worth testing are the ones
meaningful to users and stakeholders.

## What's in a name?

The word yǔlín (雨林) is Chinese for "rainforest". This is a roundabout reference
to "Amazon" as in Amazon Web Services.

## Development

Install pnpm

```bash
pnpm i
```

The local test suite compares Yulin's SAM expansion against real SAM, and needs the AWS SAM CLI on
the `PATH` to do it. The CLI has no npm package. It installs through Homebrew, pip or the AWS
installer:

```bash
brew install aws-sam-cli
```

`pnpm test:iso` runs without it. `pnpm test:local` and `pnpm check` skip the comparison with a
warning where the CLI is absent, and a CI run that cannot find it fails.

The Terraform import tests plan real configurations under `test/terraform`, and need Terraform on
the `PATH`. Initialise them once:

```bash
pnpm tf:init
```

That downloads the AWS provider, which is one binary of about 650MB, and takes a few minutes the
first time. `pnpm test:iso` runs without it, and every mechanism of the import has a committed
fixture covered there.
