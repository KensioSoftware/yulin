# Simulated Lambda

Yulin creates and invokes Lambda functions in process. A function can use an in-process handler,
code from a zip archive, code stored in simulated S3, or a handler bound to a container image.

Handlers run with their execution role as the simulated caller, so AWS calls made inside a handler
are authorized by simulated IAM, as on real Lambda. Creating a function and changing its role are
authorized as well, both against `lambda:` actions and against `iam:PassRole` on the execution role
the request names. See [passing a Role to a service](https://yulinsim.dev/services/iam/#passing-a-role-to-a-service)
in the IAM docs.

Lambda helpers are available from `@kensio/yulin/lambda`. A `LambdaClient` can be routed to Yulin with
[SDK interception](https://yulinsim.dev/sdk/ "Simulated AWS SDK interception docs").

## Creating and invoking a function

Use `makeLambdaZipFileInput(...)` to pass an in-process handler through the SDK-shaped `Code.ZipFile`
input. The handler runs as an ordinary function in the Node.js process. It supports breakpoints and
access to local state.

```typescript sim-lambda-create-and-invoke
/**
 * Creating and invoking a simulated Lambda function backed by a real
 * in-process handler function.
 */

import {
  CreateFunctionCommand,
  GetFunctionCommand,
  InvokeCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "greeter",
    Role: "arn:aws:iam::111111111111:role/GreeterRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(
        (event: { name: string }) => `Hello ${event.name}`,
      ),
    },
  }),
);

const invokeOutput = await lambda.invoke(
  new InvokeCommand({
    FunctionName: "greeter",
    Payload: JSON.stringify({ name: "Yulin" }),
  }),
);

if (invokeOutput.Payload === undefined) throw new Error("No invoke Payload");
console.log(invokeOutput.StatusCode);
console.log(Buffer.from(invokeOutput.Payload).toString());

await simAws.backgroundTasksComplete();

const fetched = await lambda.getFunction(
  new GetFunctionCommand({ FunctionName: "greeter" }),
);
console.log(fetched.Configuration.State);
```

Creating a function requires an execution `Role` ARN, as on real AWS. A new function starts in the
`Pending` state and becomes `Active` in the background. Wait with
`simAws.backgroundTasksComplete()` when a test asserts on the `Active` state.

Handlers use the same signature as real Node.js Lambda handlers, `(event, context, callback)`. All
the real completion styles work. Return a promise, return a plain value, call the callback, or use
the legacy context `done`/`fail`/`succeed` methods. Typed handlers written against the `aws-lambda`
typings package can be passed in unchanged.

A handler that throws is reported AWS-style. The invocation output has `FunctionError:
"Unhandled"` and the payload is an error document with `errorType`, `errorMessage`, and `trace`.
The invoke call itself returns normally.

## Zip-packaged code and the vm runtime

Use an in-process handler for most tests. Use packaged code when the test covers the deployed bundle,
including its imports. Both forms run through simulated Lambda and make AWS calls as the function's
execution role.

`makeLambdaCodeZip(...)` builds zip bytes from a source string or a map of archive paths to file
contents. A source string becomes `index.js`. Yulin runs the archive in a Node.js `vm`, loads the
module on the first invocation and preserves module state for later invocations.

```typescript sim-lambda-zip-code-vm-runtime
/**
 * Running zip-packaged function code in the simulated vm runtime.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

const codeZip = makeLambdaCodeZip(`
  let invocations = 0;
  exports.handler = async (event) => {
    invocations += 1;
    return { name: event.name, invocations };
  };
`);

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "warm-counter",
    Role: "arn:aws:iam::111111111111:role/WarmCounterRole",
    Handler: "index.handler",
    Runtime: "nodejs22.x",
    Code: { ZipFile: codeZip },
  }),
);

const first = await lambda.invoke(
  new InvokeCommand({
    FunctionName: "warm-counter",
    Payload: JSON.stringify({ name: "one" }),
  }),
);
const second = await lambda.invoke(
  new InvokeCommand({
    FunctionName: "warm-counter",
    Payload: JSON.stringify({ name: "two" }),
  }),
);

if (first.Payload === undefined || second.Payload === undefined) {
  throw new Error("No invoke Payload");
}
console.log(Buffer.from(first.Payload).toString());
console.log(Buffer.from(second.Payload).toString());

await simAws.backgroundTasksComplete();
```

The vm runtime models the real Node.js runtime closely:

- The `Handler` string selects the module and export, e.g. `index.handler` or `src/app.handler`.
- Modules in the archive can `require` each other with relative paths, use Node.js built-in
  modules, and use dependencies bundled under the archive's `node_modules/`.
- The sandbox provides an AWS-like `process.env` with the standard runtime variables
  (`AWS_REGION`, `AWS_LAMBDA_FUNCTION_NAME`, `AWS_LAMBDA_FUNCTION_MEMORY_SIZE`, ...).
- The sandbox provides writable `process.stdout` and `process.stderr`, with its `console` built
  over them, as the real runtime does. See [What a handler prints](#what-a-handler-prints).
- The sandbox provides the other globals of the Node.js runtime, including `global`, the WHATWG
  streams, `EventTarget`, `atob`, `performance` and `navigator`. `Date` and the timers follow the
  simulated clock. `performance.now()` reads host time.
- Import and handler problems surface as invocation errors, with the real runtime error types
  (`Runtime.ImportModuleError`, `Runtime.HandlerNotFound`, `Runtime.UserCodeSyntaxError`,
  `Runtime.MalformedHandlerName`). Creation succeeds either way.

Code is CommonJS, as zipped `.js` files are on the real `nodejs` runtimes. An ES module deployment
package is refused at cold start. A handler file ending in `.mjs` is reported as
`Runtime.ImportModuleError` naming the file. A `.js` file opening on `import` is reported as
`Runtime.UserCodeSyntaxError: Cannot use import statement outside a module`. The archive's root
`package.json` goes unread. Declaring `"type": "module"` in it makes no difference to either.
Real Lambda has run ES module packages since nodejs14.x, and `NodejsFunction` in CDK emits one
under `format: OutputFormat.ESM`.

Use an [executable binding](#executable-bindings) or `makeLambdaZipFileInput(...)` for an ESM handler.
The test's module system loads an in-process handler. To test the archive itself, compile the source
to CommonJS before creating the zip.

`Code.ZipFile` bytes that fail to unzip are rejected at creation with the AWS-like
`InvalidParameterValueException: Could not unzip uploaded file`.

`Code.ZipFile` accepts zip archives produced by other tools. Archives from `makeLambdaCodeZip` can
also be opened with standard zip tools.

### What a handler prints

The sandbox has writable standard streams. `process.stdout.write(...)` and
`process.stderr.write(...)` work inside a handler, and its `console` is built over them as the real
runtime's is. A logging library that builds its own console over them works too:

```javascript
const { Console } = require("node:console");
const logger = new Console({ stdout: process.stdout, stderr: process.stderr });
```

That is what AWS Lambda Powertools' `Logger` does, at module scope, and a bundled Powertools handler
runs here. Its `Metrics` writes its embedded metric format document to standard output, where the
metrics a handler emitted can be read back the same way its log lines can.

What a handler prints is recorded into the function's log group in
[simulated CloudWatch Logs](https://yulinsim.dev/services/logs/ "Simulated CloudWatch Logs usage docs"), at
`/aws/lambda/<function name>`. A test asserts on it by searching that group:

```typescript
const found = await simAws.logs().filterLogEvents(
  new FilterLogEventsCommand({
    logGroupName: "/aws/lambda/orders",
    filterPattern: "ERROR",
  }),
);
```

One line becomes one log event, as it does in an account. A handler printing a multi-line object
gets several events, and a search for one of those lines finds it. EMF metric documents go to the
same place, since Powertools' `Metrics` writes them to standard output.

Each invocation also reaches the matching host stream, standard output to standard output and
standard error to standard error, where a test or a `pnpm run dev` session already sees output. That
is a tee rather than a redirect. Real Lambda sends output to CloudWatch Logs and nowhere else, and a
test tool that swallowed the output would make a failing test harder to debug than it is with none
of this.

`context.logGroupName` and `context.logStreamName` name the group and stream that were actually
written to, and stream names use the real `YYYY/MM/DD/[$LATEST]<hash>` format. A published version's
streams carry its number in the brackets. The hash identifies the execution environment rather than
the request. Match the shape, and leave the value alone.

A function backed by a handler function reference is recorded too, whether the handler arrived
through `Code.ZipFile`, through a CloudFormation stack binding, or as the image of a simulated ECR
repository. Such a handler is a closure over your own module scope and prints through the same
console and standard streams as the rest of the test run, and both are bridged to the function's log
group for the length of an invocation, in the way `process.env` and `Date` are. `console.log`,
`console.info`, `console.debug`, `console.warn` and `console.error` all arrive, along with anything
written to `process.stdout` or `process.stderr`, so a logging library building its own console over
the process streams is recorded as well. Printing with no invocation running reaches the host
console alone.

A test that binds its handler for a breakpoint, or so the handler can close over its own state, can
still assert on the lines it logged:

```typescript sim-lambda-bound-handler-output
/**
 * Asserting on what a bound in-process Lambda handler printed.
 */

import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: { orderId: string }) => {
        console.log(`ERROR ${event.orderId} has no items`);

        return "rejected";
      }),
    },
  }),
);

await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "orders",
    Payload: JSON.stringify({ orderId: "order-1" }),
  }),
);

const logged = await simAws.logs().filterLogEvents(
  new FilterLogEventsCommand({
    logGroupName: "/aws/lambda/orders",
    filterPattern: "ERROR",
  }),
);

// [ 'ERROR order-1 has no items' ]
console.log(logged.events?.map((event) => event.message));

await simAws.backgroundTasksComplete();
```

#### Keeping handler output out of the test console

A handler that logs on every invocation makes that tee expensive. Powertools' `Metrics` writes an
EMF document for every metric it counts, and a suite invoking a function a few hundred times buries
its own output under them. `captureOnly()` stops the forwarding for every function of one simulated
Lambda:

```typescript sim-lambda-capture-only-output
/**
 * Recording what a handler prints without printing it again.
 */

import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "user",
    Role: "arn:aws:iam::111111111111:role/UserRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => {
        // What AWS Lambda Powertools' Metrics writes for every metric it
        // counts, once per request.
        process.stdout.write(
          `${JSON.stringify({ service: "user", UserRequest: 1 })}\n`,
        );

        return { statusCode: 200 };
      }),
    },
  }),
);

// The test run's own console stays clean from here on.
simAws.lambda().output().captureOnly();

await simAws.lambda().invoke(new InvokeCommand({ FunctionName: "user" }));

// The log group holds the line, as it did before.
const found = await simAws
  .logs()
  .filterLogEvents(
    new FilterLogEventsCommand({ logGroupName: "/aws/lambda/user" }),
  );

console.log(found.events?.[0]?.message);
```

The log group holds every line either way. Nothing is lost by it, and `teeToHost()` puts the
forwarding back.

The settings belong to one Account and Region, as the functions do. A suite invoking through
`simAws.region("eu-west-1")` sets them on that scope. They are read as each line is written. A
change reaches a function that has already cold started.

A function with no simulated CloudWatch Logs behind it goes on printing whatever the settings say.
That is a function on a standalone `SimLambda`, built outside a `SimAws` instance, and it has no log
group for its output to be read back out of.

### When a handler throws

An invocation that ends in an error nothing caught leaves an `ERROR Invoke Error` line in the
function's log group, as it does in an account. The line carries a JSON document holding the error's
type, its message and its stack, with one array element per stack frame. Whatever the handler
printed before it failed is recorded above it. A handler bound in-process and one packaged as zip
code are both recorded this way.

```typescript sim-lambda-unhandled-error-output
/**
 * Reading why an invocation failed out of the function's log group.
 */

import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => {
        console.log("INFO handling order-1");

        throw new Error("order has no items");
      }),
    },
  }),
);

await simAws.lambda().invoke(new InvokeCommand({ FunctionName: "orders" }));

const failure = await simAws.logs().filterLogEvents(
  new FilterLogEventsCommand({
    logGroupName: "/aws/lambda/orders",
    filterPattern: '"Invoke Error"',
  }),
);

// ERROR Invoke Error {"errorType":"Error","errorMessage":"order has no items",...}
console.log(failure.events?.at(0)?.message);

await simAws.backgroundTasksComplete();
```

The caller still hears about it too. `Invoke` answers with `FunctionError` set to `Unhandled` and
the same error document in its response payload.

Each invocation is framed by the platform lines real Lambda writes. `START` names the request id
and the version before the handler runs. `END` and `REPORT` follow it, whether it returned or threw.

```text
START RequestId: 3f1c... Version: $LATEST
INFO handling order-1
END RequestId: 3f1c...
REPORT RequestId: 3f1c...	Duration: 1500.00 ms	Billed Duration: 1500 ms	Memory Size: 128 MB	Max Memory Used: 64 MB	Init Duration: 0.00 ms
```

The duration is simulated time, so a handler that sleeps a minute on a clock the test advances
reports a minute. Billed duration rounds it up to the next millisecond. Only a cold start reports
`Init Duration`, and it is always zero, since a cold start here costs no time. `Max Memory Used` is
a nominal 64 MB (or the memory size, if that is less), because the handler shares a process with
the rest of the test run and its own use cannot be measured. An invocation that ran out of time
ends its `REPORT` line with `Status: timeout`. The request id is the `context.awsRequestId` the
handler was given.

### JSON logs and shared log groups

`LoggingConfig` on `CreateFunction` or `UpdateFunctionConfiguration` picks the log format, the log
group and the levels recorded. With `LogFormat: "JSON"`, each console call becomes one JSON object
holding `timestamp`, `level`, `requestId` and `message`. A message that is one object is recorded as
an object, and a CloudWatch Logs JSON filter pattern can select on its members.

```typescript sim-lambda-json-logs
/**
 * Searching the JSON logs of a simulated Lambda function.
 */

import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    LoggingConfig: {
      LogFormat: "JSON",
      LogGroup: "/shop/services",
      ApplicationLogLevel: "WARN",
    },
    Code: {
      ZipFile: makeLambdaZipFileInput(() => {
        console.log("starting");
        console.warn({ orderId: "order-1", items: 0 });
      }),
    },
  }),
);

await simAws.lambda().invoke(new InvokeCommand({ FunctionName: "orders" }));

const found = await simAws.logs().filterLogEvents(
  new FilterLogEventsCommand({
    logGroupName: "/shop/services",
    filterPattern: '{ $.message.orderId = "order-1" }',
  }),
);

// {"timestamp":"...","level":"WARN","requestId":"...","message":{"orderId":"order-1","items":0}}
console.log(found.events?.at(0)?.message);

await simAws.backgroundTasksComplete();
```

`ApplicationLogLevel` drops the lines below it, and defaults to `INFO`. A line written straight to
`process.stdout` or `process.stderr` is recorded as it was written. It is filtered by its own `level`
where it is a JSON object with a `level` and an RFC 3339 `timestamp`, and counts as `INFO` otherwise.
An error the handler never caught is recorded at `ERROR`, with `errorType`, `errorMessage` and
`stackTrace` under `message`.

The platform lines become `platform.start`, `platform.runtimeDone` and `platform.report` records.
`SystemLogLevel` filters those. Its default of `INFO` leaves out the `platform.runtimeDone` of an
invocation that succeeded, recorded at `DEBUG`. A failed invocation records it at `WARN`. Both levels
belong to JSON logs, and naming either one for a function logging text is refused with
`InvalidParameterValueException`.

Several functions can name the same `LogGroup`. Their stream names then include the function, as
`YYYY/MM/DD/<function>[<version>][<hash>]`. A handler can read the configuration from
`AWS_LAMBDA_LOG_GROUP_NAME`, and from `AWS_LAMBDA_LOG_FORMAT` and `AWS_LAMBDA_LOG_LEVEL` for JSON
logs.

## Function code from S3

Function code may reference a zip object in simulated S3. Yulin reads the object once during
function creation as the caller creating the function, so simulated IAM applies to the S3 read.

```typescript sim-lambda-s3-code
/**
 * Creating a simulated Lambda function from a code zip stored in sim S3.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateBucketCommand, PutObjectCommand } from "@aws-sdk/client-s3";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws
  .s3()
  .createBucket(new CreateBucketCommand({ Bucket: "code-bucket" }));
await simAws.s3().putObject(
  new PutObjectCommand({
    Bucket: "code-bucket",
    Key: "artifacts/greeter.zip",
    Body: makeLambdaCodeZip(
      "exports.handler = async (event) => 'Hello ' + event.name + ' from S3';",
    ),
  }),
);

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "s3-greeter",
    Role: "arn:aws:iam::111111111111:role/S3GreeterRole",
    Handler: "index.handler",
    Code: {
      S3Bucket: "code-bucket",
      S3Key: "artifacts/greeter.zip",
    },
  }),
);

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "s3-greeter",
    Payload: JSON.stringify({ name: "Yulin" }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());

await simAws.backgroundTasksComplete();
```

S3 lookup failures are wrapped AWS-style, e.g. `Error occurred while GetObject. S3 Error Code:
NoSuchKey. ...`. `S3ObjectVersion` names one version of an object in a versioned bucket, and a
version the object does not have is refused with `NoSuchVersion`. A standalone `SimLambda` (constructed directly, outside `SimAws`) has no sim S3 to
fetch from. `SimAws`-created Lambda wires the same-scope sim S3 automatically, matching real
Lambda's requirement for a same-region code bucket.

## Replacing a function's code

`UpdateFunctionCodeCommand` replaces the code `$LATEST` runs, taking the same four code shapes `CreateFunction` takes. It carries them at the top level of its input rather than under `Code`, as real Lambda does. A test that redeploys part-way through, or that wants a function to start failing after a few invocations, changes what runs without deleting the function.

The function keeps everything else it holds. Its name, ARN, execution Role, environment variables, timeout, memory, [resource-based policy](#resource-based-policies), [Function URL](#function-urls), published versions and aliases all survive, which is what separates this from deleting the function and creating it again.

```typescript sim-lambda-update-function-code
/**
 * Replacing the code a simulated Lambda function runs, part-way through.
 */

import {
  CreateFunctionCommand,
  InvokeCommand,
  UpdateFunctionCodeCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: { ZipFile: makeLambdaZipFileInput(() => ({ ok: true })) },
  }),
);

await lambda.updateFunctionCode(
  new UpdateFunctionCodeCommand({
    FunctionName: "orders",
    ZipFile: makeLambdaZipFileInput(() => {
      throw new Error("the order service is down");
    }),
  }),
);

const invoked = await lambda.invoke(
  new InvokeCommand({ FunctionName: "orders" }),
);
console.log(invoked.FunctionError);

await simAws.backgroundTasksComplete();
```

Zip code runs under the `Handler` the function already has, because `UpdateFunctionCode` carries none of its own. Replacing a handler-reference function's code with a zip archive is refused for that reason. Set a `Handler` with [`UpdateFunctionConfiguration`](#changing-a-functions-settings) first, then replace the code.

A published version keeps the code it was published with, so a version published before an update goes on running it while `$LATEST` runs the replacement. `Publish: true` publishes a version of the replacement code and answers with that version rather than with `$LATEST`. See [Versions and aliases](#versions-and-aliases).

## Changing a function's settings

`UpdateFunctionConfigurationCommand` changes `Role`, `Handler`, `Runtime`, `Description`, `Timeout`, `MemorySize`, `Environment`, `DeadLetterConfig`, `EphemeralStorage`, `TracingConfig` and [`LoggingConfig`](#json-logs-and-shared-log-groups). A member the request leaves out keeps the value the function has. Changing one setting says nothing about the rest.

`Environment` replaces the whole variable map rather than merging into it, as on real AWS. A variable the request leaves out is gone, and `Variables: {}` clears them all. The names are validated the way `CreateFunction` validates them, down to the reserved ones the runtime owns.

```typescript sim-lambda-update-function-configuration
/**
 * Changing a simulated Lambda function's timeout and environment variables.
 */

import {
  CreateFunctionCommand,
  InvokeCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Timeout: 30,
    Environment: { Variables: { ORDERS_TABLE: "orders-v1" } },
    Code: {
      ZipFile: makeLambdaZipFileInput((_event, context) => ({
        table: process.env["ORDERS_TABLE"],
        remainingMs: context.getRemainingTimeInMillis(),
      })),
    },
  }),
);

await lambda.updateFunctionConfiguration(
  new UpdateFunctionConfigurationCommand({
    FunctionName: "orders",
    Timeout: 1,
    Environment: { Variables: { ORDERS_TABLE: "orders-v2" } },
  }),
);

const invoked = await lambda.invoke(
  new InvokeCommand({ FunctionName: "orders" }),
);
console.log(Buffer.from(invoked.Payload ?? new Uint8Array()).toString());

await simAws.backgroundTasksComplete();
```

The function keeps its name, ARN, code, [resource-based policy](#resource-based-policies), [Function URL](#function-urls), published versions and aliases. A version published beforehand keeps the settings it was published with, and one published afterwards carries the changed ones. See [Versions and aliases](#versions-and-aliases).

A changed `Environment`, `MemorySize` or `Handler` reaches the code itself. The next invocation of a [zip code function](#zip-packaged-code-and-the-vm-runtime) cold starts under the new settings. Whatever its module had in memory goes, the way it goes on real Lambda when the configuration changes. A `Handler` change picks a different export out of the archive already deployed, with no need to upload it again.

Each change reports `LastUpdateStatus: "InProgress"` until it has rolled out, and `"Successful"` after. A change rolls out with the simulation's other background work, so `simAws.backgroundTasksComplete()` finishes it, and the SDK's `waitUntilFunctionUpdatedV2` waiter sees it finish. Real Lambda refuses `UpdateFunctionCode`, `UpdateFunctionConfiguration`, `PublishVersion` and `TagResource` with `ResourceConflictException` while a change is in progress, and so does simulated Lambda. A test making two changes in a row settles the simulation between them, as deploy code waits between them on AWS.

A change can name the `RevisionId` the function reported. `UpdateFunctionCode`, `UpdateFunctionConfiguration` and `PublishVersion` then apply only while the function is still at that revision, and refuse with `PreconditionFailedException` once another change has moved it on. `DryRun: true` on `UpdateFunctionCode` checks the request and the caller's permission and changes nothing.

An alias and a resource-based policy each keep a revision of their own. `GetAlias` reports the alias's `RevisionId`, and `UpdateAlias` naming one applies only while the alias is still at it. `GetPolicy` reports the policy's, and `AddPermission` and `RemovePermission` naming one apply only while the policy is still at it. Both refuse with `PreconditionFailedException` otherwise.

A function reports `CodeSha256` and `CodeSize` for the package its code came from. For a zip, whether given as `ZipFile` or loaded from S3, they are the base64 SHA-256 digest and the byte length of the archive, as on AWS. A function backed by an in-process handler reports a digest of the handler's source text and a size of 0. `PublishVersion` naming a `CodeSha256` publishes only while the code still has that digest, and refuses with `InvalidParameterValueException` once the code has been replaced.

`CreateFunction` and `UpdateFunctionConfiguration` check each value against the bounds the Lambda API documents, such as a `Timeout` of 1 to 1800 seconds and a `MemorySize` of 128 to 32768 MB. A value outside them is refused with `ValidationException`. A setting with no simulated behaviour, such as `VpcConfig`, is refused by name with `InvalidParameterValueException`. `Layers` takes the layer of the AWS [Parameters and Secrets extension](https://yulinsim.dev/services/ssm/#reading-a-parameter-through-the-parameters-and-secrets-extension) and refuses any other.

## Reserved concurrency

`PutFunctionConcurrencyCommand` reserves a number of simultaneous invocations for a function, `GetFunctionConcurrencyCommand` reads the reservation and `DeleteFunctionConcurrencyCommand` removes it. `GetFunction` reports it as `Concurrency`. The reservation covers the function and every version of it.

```typescript sim-lambda-reserved-concurrency
/**
 * Switching a simulated Lambda function off with a reservation of zero.
 */

import {
  CreateFunctionCommand,
  DeleteFunctionConcurrencyCommand,
  InvokeCommand,
  PutFunctionConcurrencyCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: { ZipFile: makeLambdaZipFileInput(() => "handled") },
  }),
);

await lambda.putFunctionConcurrency(
  new PutFunctionConcurrencyCommand({
    FunctionName: "orders",
    ReservedConcurrentExecutions: 0,
  }),
);

try {
  await lambda.invoke(new InvokeCommand({ FunctionName: "orders" }));
} catch (error) {
  console.log((error as Error).name); // TooManyRequestsException
}

await lambda.deleteFunctionConcurrency(
  new DeleteFunctionConcurrencyCommand({ FunctionName: "orders" }),
);

const invoked = await lambda.invoke(
  new InvokeCommand({ FunctionName: "orders" }),
);
console.log(invoked.StatusCode); // 200

await simAws.backgroundTasksComplete();
```

An invocation beyond the reservation is throttled. A synchronous `Invoke` answers with `TooManyRequestsException`, whose `Reason` is `ReservedFunctionConcurrentInvocationLimitExceeded`, and the function's `Throttles` metric counts it. An asynchronous invocation that is throttled goes back to be tried again after a second, then two, doubling up to five minutes. Those tries leave `MaximumRetryAttempts` alone, since the handler never ran. The event is tried until it is older than `MaximumEventAgeInSeconds` (six hours unless configured), and is then given up as `EventAgeExceeded`. A reservation of zero throttles every invocation, which is how a function is switched off. An asynchronous event for a function switched off that way is given up at once, as AWS gives it up, and goes to the failure destination and dead-letter target with the condition `RetriesExhausted`. Reservations across the Account and Region have to leave 100 of the default 1000 concurrent executions unreserved, as on AWS.

`ReservedConcurrentExecutions` on an `AWS::Lambda::Function` or a SAM function makes the same reservation once the function exists. CDK writes it for `reservedConcurrentExecutions`.

`GetAccountSettingsCommand` reports the Account's default limits in the Region and what its functions use of them. `UnreservedConcurrentExecutions` is what the reservations leave of the 1000. `AccountUsage` counts the functions, and adds up the `CodeSize` of `$LATEST` and of every published version.

## Listing the functions

`ListFunctionsCommand` reports every function in the Account and Region, each described as `GetFunction` describes it. `FunctionVersion: "ALL"` adds each function's published versions to the listing.

```typescript sim-lambda-list-functions
/**
 * Listing the simulated Lambda functions an Account and Region holds.
 */

import {
  CreateFunctionCommand,
  ListFunctionsCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

for (const functionName of ["orders", "invoices"]) {
  await lambda.createFunction(
    new CreateFunctionCommand({
      FunctionName: functionName,
      Role: "arn:aws:iam::111111111111:role/OrdersRole",
      Code: { ZipFile: makeLambdaZipFileInput(() => functionName) },
    }),
  );
}

const listed = await lambda.listFunctions(new ListFunctionsCommand({}));
console.log(listed.Functions.map((simFunction) => simFunction.FunctionName));

await simAws.backgroundTasksComplete();
```

The listing is authorized as a whole, against `lambda:ListFunctions` on `*`, the way AWS documents the permission. A caller without it is denied rather than given a filtered list.

One answer carries at most 50 functions, as on real Lambda. `MaxItems` asks for fewer, and the `NextMarker` an answer carries fetches the next page. `ListVersionsByFunction`, `ListAliases`, `ListEventSourceMappings`, `ListFunctionUrlConfigs` and `ListFunctionEventInvokeConfigs` page the same way, each with the page limit AWS documents for it.

`GetFunctionConfigurationCommand` reads one function's configuration (the `Configuration` member `GetFunction` answers with) under its own IAM action, `lambda:GetFunctionConfiguration`.

## Tagging a function

`CreateFunctionCommand` takes `Tags`, and `TagResourceCommand`, `UntagResourceCommand` and `ListTagsCommand` change and read them by function ARN. `GetFunction` reports them as `Tags`.

```typescript sim-lambda-tags
/**
 * Tagging a simulated Lambda function and reading its tags back.
 */

import {
  CreateFunctionCommand,
  ListTagsCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

const { FunctionArn } = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: { ZipFile: makeLambdaZipFileInput(() => "handled") },
    Tags: { team: "payments" },
  }),
);

await lambda.tagResource(
  new TagResourceCommand({ Resource: FunctionArn, Tags: { tier: "gold" } }),
);
await lambda.untagResource(
  new UntagResourceCommand({ Resource: FunctionArn, TagKeys: ["team"] }),
);

const { Tags } = await lambda.listTags(
  new ListTagsCommand({ Resource: FunctionArn }),
);
console.log(Tags); // { tier: "gold" }

await simAws.backgroundTasksComplete();
```

Tags belong to the function. A published version reports the function's tags, including ones added after it was published, and a version or alias ARN is refused by the tagging commands. Real Lambda's limits apply (50 tags, keys of 1 to 128 characters, values of up to 256, and no `aws:` prefix).

Each command is authorized against the IAM action of its own name. Creating a function with tags also needs `lambda:TagResource`, as AWS documents. `GetFunction` leaves `Tags` out for a caller without `lambda:ListTags`.

A policy can decide on tags. Every Lambda command, and every Function URL call, gives the function's
tags as `aws:ResourceTag/<key>`, so a caller allowed `lambda:InvokeFunction` only where
`aws:ResourceTag/team` is `orders` can invoke that team's functions and no others. The services that
invoke a function as a role do the same. Those are a Step Functions task, an EventBridge Scheduler
schedule and a CDK custom resource provider, each decided by its role's own policies. A version or
alias reads the function's tags. `CreateFunction` and `TagResource` give the tags they carry as
`aws:RequestTag/<key>` and their keys as `aws:TagKeys`, and `UntagResource` gives the keys it names
as `aws:TagKeys`.

An `AWS::Lambda::Function` in a template carries its `Tags` list onto the function it creates. That is the list CDK writes for `Tags.of(...).add(...)`.

## The runtime-provided AWS SDK

Like the real Lambda Node.js runtime, the simulated runtime provides AWS SDK v3 packages without
them being bundled in the code archive. `require("@aws-sdk/client-s3")`, or any other `@aws-sdk/*`
package installed in the host project, resolves to the real package with its clients routed into
the owning simulated AWS environment. Calls the function code makes run as the function's
execution role, and simulated IAM authorizes them just like real Lambda execution roles.

```typescript sim-lambda-runtime-provided-sdk
/**
 * Simulated Lambda function code reading sim S3 through the
 * runtime-provided AWS SDK, authorized as its execution role.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateBucketCommand, PutObjectCommand } from "@aws-sdk/client-s3";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();

// An object for the function to read.
await simAws
  .s3()
  .createBucket(new CreateBucketCommand({ Bucket: "data-bucket" }));
await simAws.s3().putObject(
  new PutObjectCommand({
    Bucket: "data-bucket",
    Key: "greeting.txt",
    Body: "Hello from S3",
  }),
);

// An execution role allowed to read it.
const roleCreation = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ReaderRole",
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
    RoleName: "ReaderRole",
    PolicyName: "ReadDataBucket",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "s3:GetObject",
        Resource: "arn:aws:s3:::data-bucket/*",
      },
    }),
  }),
);

// Function code using the runtime-provided AWS SDK.
await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "reader",
    Role: roleCreation.Role.Arn,
    Handler: "index.handler",
    Code: {
      ZipFile: makeLambdaCodeZip(`
        const { S3Client, GetObjectCommand } = require("@aws-sdk/client-s3");
        const s3Client = new S3Client({});
        exports.handler = async (event) => {
          const output = await s3Client.send(
            new GetObjectCommand({
              Bucket: "data-bucket",
              Key: event.objectKey,
            }),
          );
          return await output.Body.transformToString();
        };
      `),
    },
  }),
);

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "reader",
    Payload: JSON.stringify({ objectKey: "greeting.txt" }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());

await simAws.backgroundTasksComplete();
```

If the execution role lacks permission for a call the handler makes, simulated IAM denies it and
the invocation reports the denial as an unhandled function error, just as a real execution-role
denial surfaces inside the handler.

A client constructed without a region defaults to the function's account and region scope, as the
real runtime's `AWS_REGION` provides. An explicit region on the client wins. The archive always
takes precedence. A package bundled under the archive's `node_modules/` is used as it stands, and
reaches the simulation through the transport below.

An `@aws-sdk/*` package the project has not installed is refused when the function code requires
it. The message names every other AWS SDK package the code imports and the project is missing too.
One install then covers the set. (The archive is the only place to read what a third-party function
imports.) Packages bundled under the archive's `node_modules/` are left out of that list, along with
anything only a bundled dependency imports.

### Function code that bundles the SDK

Some deployment packages inline the SDK rather than relying on the runtime to provide it. CDK's
`NodejsFunction` does that when given `bundling: { externalModules: [] }`. There is then no
`@aws-sdk/*` module left for the runtime to provide, and nothing to intercept.

Those functions reach the simulation anyway. The runtime provides their HTTP transport, `node:http`,
`node:https` and `node:http2`, and a request addressed to an AWS API endpoint is answered from the same
simulated services, as the same execution role, instead of going to the network. The execution
role credentials are in the function's environment, as real Lambda puts them there. The SDK resolves
credentials inside the sandbox, where it would otherwise fail with `CredentialsProviderError`.

A serialized request states which operation it is and carries its input for the services using the
AWS JSON protocol. Those are the ones that can be read back without the operation's schema:

ACM, Athena, CloudWatch, CloudWatch Logs, Cognito Identity Provider, DynamoDB, DynamoDB Streams,
ECS, EventBridge, Firehose, Glue, Kinesis, KMS, Personalize, Rekognition, Secrets Manager, SQS,
SSM and Step Functions.

S3 states its operation in the method and the path. A bundled S3 client reaches the endpoint that
already serves S3 to a client given `--endpoint-url`, in either of the two addressing styles an SDK
sends. A function can read and write Objects with an `S3Client` its archive inlines. The execution
Role authorizes each request, and a read it holds no `s3:GetObject` for comes back to the SDK as
`AccessDenied`.

Bedrock Runtime states its operation and its model in the path, and its client sends over HTTP/2.
`Converse`, `ConverseStream`, `InvokeModel` and `InvokeModelWithResponseStream` from a bundled
`BedrockRuntimeClient` return what `simAws.bedrock().responses()` declares, and the SDK reads the
two streaming operations as it reads a real event stream. A model id given as an inference profile
ARN works too. The execution Role authorizes each call, and a denial reaches the handler as
`AccessDeniedException`.

The API Gateway management API is served at the endpoint of each WebSocket API. A bundled
`ApiGatewayManagementApiClient` pointed at `https://<domainName>/<stage>` from the event sends to the
clients of that API, and the execution Role authorizes each call.

A bundled call to any other simulated service, such as SNS, SES or Lambda itself, fails with an
error naming the service. Leaving the SDK out of that archive puts it back
on the module interception path above, which every simulated service is reachable through.

The JSON protocols carry a blob as base64 text and a timestamp as epoch seconds. Each one is decoded
by the operation's schema before the simulated service sees it. A KMS `Sign` from a bundled SDK signs
the message bytes, and a binary DynamoDB attribute is stored as bytes. The schemas come from a
snapshot of the `@aws-sdk/*` client packages (`pnpm run sdk:wire-shapes` refreshes it).

Only service API endpoints are answered as Commands. The endpoint of one resource, such as a Lambda
Function URL or an API Gateway HTTP API, carries an ordinary HTTP request. Those are routed by
hostname, along with everything else a handler asks for over HTTP. An API's own
`<api-id>.execute-api.<region>.amazonaws.com` hostname is answered while the simulation holds that
API. The hostname of any other API goes to the network.

## The HTTP requests function code makes

A request from a handler to a hostname the simulation serves is answered by the simulation. It
never leaves the process. `fetch`, `node:http`, `node:https` and `node:http2` all reach it, so it
makes no difference which client the handler was written with.

Two kinds of hostname are served. Everything simulated Route53 resolves is answered over the same
in-process HTTP entry point a browser on localhost reaches. That covers a
[Cognito user pool domain](https://yulinsim.dev/services/cognito/ "Simulated Cognito usage docs") in both of its forms
(`<prefix>.auth.<region>.amazoncognito.com` and a custom domain such as `auth.example.com`), an
[API Gateway HTTP API](https://yulinsim.dev/services/apigatewayv2/ "Simulated API Gateway usage docs"), a
[load balancer](https://yulinsim.dev/services/elbv2/ "Simulated ELBv2 usage docs") and anything a hosted-zone record points at
one of those.

The AWS service API endpoints are the other kind, and a request to one is read for what it carries.
A serialized Command goes to the simulated operation it names (the section above). A request
carrying no operation header and no signature is an ordinary HTTP request, and the endpoint serves
it the way the local hostname does. That is how a pool's JWKS is read at
`cognito-idp.<region>.amazonaws.com` by a client holding no credentials.

`localhost` is answered on one port, for a function with the
[Parameters and Secrets extension](https://yulinsim.dev/services/ssm/#reading-a-parameter-through-the-parameters-and-secrets-extension).
Every other port of `localhost` is the host's own.

A hostname the simulation serves nothing at goes where it was addressed. A handler calling a
payment API or a webhook reaches the network as it always did.

The authorization code grant is the request this exists for. Cognito issues an authorization code
to the browser and the application exchanges it for tokens from its own server, and there is no SDK
operation for that exchange. It is a POST to `/oauth2/token` on the pool's domain, which is a
hostname the simulation now serves:

```typescript sim-lambda-outbound-token-exchange
/**
 * A simulated Lambda exchanging an authorization code for tokens at the
 * simulated Cognito user pool domain that issued it.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultRegionName: "eu-west-2" });

// The pool's domain, the app client the callback authenticates as, and the
// code the browser carried to it.
declare const domainHost: string;
declare const clientId: string;
declare const clientSecret: string;
declare const callbackUrl: string;
declare const authorizationCode: string;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "user",
    Role: "arn:aws:iam::111111111111:role/UserRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(async (event: { code: string }) => {
        const credentials = `${clientId}:${clientSecret}`;
        const response = await fetch(`https://${domainHost}/oauth2/token`, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            authorization: `Basic ${Buffer.from(credentials).toString("base64")}`,
          },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: event.code,
            redirect_uri: callbackUrl,
          }).toString(),
        });

        return await response.json();
      }),
    },
  }),
);

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "user",
    Payload: JSON.stringify({ code: authorizationCode }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");

// The id, access and refresh tokens the pool issued.
console.log(Buffer.from(output.Payload).toString());

await simAws.backgroundTasksComplete();
```

Zip-packaged code takes its three clients from the sandbox the vm runtime builds around it, and
nothing outside that sandbox is touched. A handler function reference is a closure over your own
module scope and reads the same globals as the rest of the test run, so those globals are bridged
for the length of an invocation, in the way `process.env` and `Date` are (see
[Read environment variables inside the handler](#read-environment-variables-inside-the-handler)).
With no invocation running they behave as they always did, which leaves a request a handler module
makes while it is being imported going to the network.

A response comes back from the simulation as it was answered. A redirect arrives as the `302` it
is, where the host `fetch` would have followed it.

### Verifying a Cognito token in a handler

An API that takes a bearer token verifies it against the keys the pool publishes.
`CognitoJwtVerifier` from `aws-jwt-verify` builds the JWKS URL from the pool id
(`https://cognito-idp.<region>.amazonaws.com/<userPoolId>/.well-known/jwks.json`) and accepts no
other, and fetches it with `node:https` the first time it verifies anything. Both of those are the
simulation's to answer inside a handler, so the verifier in the deployed code verifies a simulated
pool's token with no cache primed and no setup around it:

```typescript sim-lambda-verify-cognito-token
/**
 * A simulated Lambda verifying a Cognito access token, with a verifier that
 * goes and fetches the pool's JWKS for itself.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CognitoJwtVerifier } from "aws-jwt-verify";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultRegionName: "eu-west-2" });

// The pool the API trusts, the app client its tokens are issued to, and the
// token a caller presented.
declare const userPoolId: string;
declare const clientId: string;
declare const accessToken: string;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "api",
    Role: "arn:aws:iam::111111111111:role/ApiRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(async (event: { token: string }) => {
        const verifier = CognitoJwtVerifier.create({
          userPoolId,
          tokenUse: "access",
          clientId,
        });

        return await verifier.verify(event.token);
      }),
    },
  }),
);

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "api",
    Payload: JSON.stringify({ token: accessToken }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");

// The claims of the access token, read by the verifier the API ships with.
console.log(Buffer.from(output.Payload).toString());

await simAws.backgroundTasksComplete();
```

The pool's OpenID configuration is served at the same endpoint, at
`/<userPoolId>/.well-known/openid-configuration`. Its `issuer` and `jwks_uri` name the local
hostname the simulation answered on, and a handler that discovered the document can fetch the keys
it points at. See
[serving a pool's JWKS](https://yulinsim.dev/services/cognito/#serving-a-pools-jwks-on-localhost "Simulated Cognito usage docs").

A Command the same function sends still reaches simulated Cognito. An SDK bundled into the
deployment package addresses `cognito-idp.<region>.amazonaws.com` as well, and its requests carry
the operation header that says so.

## Invocation types

`InvokeCommand` supports all three invocation types. `RequestResponse` waits for the handler and
returns its JSON result. `Event` returns 202 and schedules the handler in the background. `DryRun`
returns 204 without invoking the handler.

```typescript sim-lambda-invocation-types
/**
 * Simulated Lambda Event and DryRun invocation types.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

const handledEvents: unknown[] = [];
await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "recorder",
    Role: "arn:aws:iam::111111111111:role/RecorderRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event) => {
        handledEvents.push(event);
        return null;
      }),
    },
  }),
);

// An Event invocation is accepted before the handler has run.
const eventOutput = await lambda.invoke(
  new InvokeCommand({
    FunctionName: "recorder",
    InvocationType: "Event",
    Payload: JSON.stringify({ recorded: true }),
  }),
);
console.log(eventOutput.StatusCode);
console.log(handledEvents.length);

// The handler runs when simulator background tasks complete.
await simAws.backgroundTasksComplete();
console.log(handledEvents.length);

// A DryRun invocation never runs the handler.
const dryRunOutput = await lambda.invoke(
  new InvokeCommand({
    FunctionName: "recorder",
    InvocationType: "DryRun",
  }),
);
console.log(dryRunOutput.StatusCode);
```

`Event` invocation handler errors never reach the caller, who has already been answered. Where the
handler keeps failing they reach the function's destinations instead, which is what the next section
covers.

### Payload limits

An `Invoke` request is held to the limits real Lambda applies. A `RequestResponse` payload may be up
to 6 MB (6,291,456 bytes), and an `Event` payload up to 1 MB. A larger one is refused with
`RequestTooLargeException` before the handler runs. A handler answering a synchronous invocation
with more than 6 MB gets a function error in place of its response, with `errorType`
`Function.ResponseSizeTooLarge`, as on AWS. A handler error that large is answered the same way.

A Function URL applies the 6 MB limit to the event it builds, and answers `413` for a larger one. A
binary body reaches the handler as base64. That makes it a third larger, and an upload of over about
4.5 MB is refused. A `BUFFERED` URL answers `502` when the function's response is over 6 MB.
A `RESPONSE_STREAM` URL sends the response whatever its size.

### The log tail and the client context

`LogType: "Tail"` on a synchronous `Invoke` adds `LogResult` to the output. That holds the last 4 KB
of what the invocation wrote, base64-encoded, from its `START` line to its `REPORT` line.

`ClientContext` is base64-encoded JSON about the calling client, and a synchronous invocation hands
it to the handler, decoded, as `context.clientContext`. A value that is not base64-encoded JSON
describing an object is refused with `InvalidRequestContentException`. AWS documents both for
synchronous invocations alone, and an `Event` invocation ignores them here too.

Both also travel over HTTP, as the `X-Amz-Log-Type`, `X-Amz-Client-Context` and `X-Amz-Log-Result`
headers.

### Streaming a response

A handler wrapped in `awslambda.streamifyResponse` is given a response stream as its second argument,
where another handler gets its context, and the context third. `awslambda.HttpResponseStream.from(stream,
prelude)` puts a Function URL response's `statusCode`, `headers` and `cookies` in front of the body,
the way the real runtime does. Everything after that is the body.

A Function URL whose `InvokeMode` is `RESPONSE_STREAM` answers as soon as the handler writes
something, and passes each later chunk on as it is written. A test reading the body can therefore
see the first part before the handler finishes. A `BUFFERED` Function URL, and a synchronous
`Invoke`, answer once the stream has ended. `Invoke` answers with the bytes the handler wrote,
prelude included, as on AWS.

`InvokeWithResponseStreamCommand` streams a response to an SDK client. `EventStream` yields a
`PayloadChunk` for each chunk the handler writes, as it is written, and closes with an
`InvokeComplete`. A handler that fails part way through still answers `200`. Its error arrives in the
`ErrorCode` and `ErrorDetails` of that `InvokeComplete`, after the chunks written before it. Any
other handler's result arrives as a single chunk.

```typescript sim-lambda-invoke-response-stream
/**
 * Read a streaming handler's response as it is written.
 */

import {
  CreateFunctionCommand,
  InvokeWithResponseStreamCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "assistant",
    Role: "arn:aws:iam::111111111111:role/AssistantRole",
    Handler: "index.handler",
    Code: {
      ZipFile: makeLambdaCodeZip(`
        exports.handler = awslambda.streamifyResponse(
          async (event, responseStream) => {
            responseStream.write("Your order ");
            responseStream.write("has shipped.");
            responseStream.end();
          },
        );
      `),
    },
  }),
);
await simAws.backgroundTasksComplete();

const { EventStream = [] } = await lambda.invokeWithResponseStream(
  new InvokeWithResponseStreamCommand({ FunctionName: "assistant" }),
);

for await (const event of EventStream) {
  if (event.PayloadChunk !== undefined) {
    // "Your order ", then "has shipped."
    console.log(new TextDecoder().decode(event.PayloadChunk.Payload));
  }

  if (event.InvokeComplete?.ErrorCode !== undefined) {
    console.error(event.InvokeComplete.ErrorDetails);
  }
}
```

Zip code finds `awslambda` on its global object, as it would in the real runtime. A handler imported
into the test process reads the host's global, which a test has to provide itself.
`simLambdaAwsLambdaGlobal` from `@kensio/yulin/lambda` is the object to assign to
`globalThis.awslambda` before the handler module is imported.

## Asynchronous retries and destinations

An `Event` invocation retries a failed handler twice by default. Retries use the simulated clock,
after about one minute and then two minutes. Advance the clock to run them in a test.

`PutFunctionEventInvokeConfigCommand` controls retry count and destinations. Lambda sends a final
failure to `OnFailure` and a successful result to `OnSuccess`. Destinations may be SQS, SNS,
EventBridge or another Lambda function.

The source function's execution role must allow the operation that writes to the destination:

| Destination           | Required action         |
| --------------------- | ----------------------- |
| SQS queue             | `sqs:SendMessage`       |
| SNS topic             | `sns:Publish`           |
| EventBridge event bus | `events:PutEvents`      |
| Lambda function       | `lambda:InvokeFunction` |

Simulated Lambda calls the destination service with that role as its caller. A denied delivery
rejects the background task without changing the destination. A Lambda destination is invoked
asynchronously, so the delivery succeeds once the target invocation has been accepted.

```typescript sim-lambda-async-destinations
/**
 * Asynchronous invocation retries and an OnFailure destination.
 */

import {
  CreateFunctionCommand,
  InvokeCommand,
  PutFunctionEventInvokeConfigCommand,
} from "@aws-sdk/client-lambda";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateQueueCommand, ReceiveMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaDestinationRecord,
} from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultAccountId: "111111111111" });
const iam = simAws.iam();
const lambda = simAws.lambda();
const sqs = simAws.sqs();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:order-failures`;

const created = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "order-failures" }),
);

const role = await iam.createRole(
  new CreateRoleCommand({
    RoleName: "OrdersRole",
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
const roleArn = role.Role.Arn;

await iam.putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrdersRole",
    PolicyName: "SendFailedOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "sqs:SendMessage",
        Resource: queueArn,
      },
    }),
  }),
);

const attempts: string[] = [];
await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: roleArn,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: { id: number }) => {
        attempts.push(`tried order ${event.id}`);
        throw new Error("orders handler failed");
      }),
    },
  }),
);

await lambda.putFunctionEventInvokeConfig(
  new PutFunctionEventInvokeConfigCommand({
    FunctionName: "orders",
    MaximumRetryAttempts: 1,
    DestinationConfig: {
      OnFailure: {
        Destination: queueArn,
      },
    },
  }),
);

await lambda.invoke(
  new InvokeCommand({
    FunctionName: "orders",
    InvocationType: "Event",
    Payload: JSON.stringify({ id: 7 }),
  }),
);

// The first attempt runs behind the caller. The retry waits on the clock.
await simAws.backgroundTasksComplete();
console.log(attempts.length);

await simAws.clock().advanceBy({ minutes: 2 });
console.log(attempts.length);

const received = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl: created.QueueUrl }),
);
const record = JSON.parse(
  String(received.Messages?.[0]?.Body),
) as SimLambdaDestinationRecord;
console.log(record.requestContext.condition);
console.log(record.requestContext.approximateInvokeCount);
console.log(record.requestPayload);
```

The queue receives the record real Lambda sends, carrying the event that was invoked as
`requestPayload`, the handler error as `responsePayload`, how many attempts were made, and a
`condition` of `Success`, `RetriesExhausted` or `EventAgeExceeded`. An event that outlives
`MaximumEventAgeInSeconds` is given up on before its next attempt and reported under that last
condition.

`GetFunctionEventInvokeConfigCommand`, `UpdateFunctionEventInvokeConfigCommand`,
`DeleteFunctionEventInvokeConfigCommand` and `ListFunctionEventInvokeConfigsCommand` read and change
what was written. `Put` writes the whole config, returning a setting it leaves out to its default,
and `Update` changes only the settings it names. A `Qualifier` gives a published version or an alias
a config of its own, and an invocation of a qualifier with no config of its own uses the function's.

### Dead-letter targets

`DeadLetterConfig` sends a failed asynchronous event to SQS or SNS. Configure it with
`CreateFunction` or `UpdateFunctionConfiguration`. The target receives the original event rather
than a destination record. The execution role needs `sqs:SendMessage` or `sns:Publish`.

```typescript sim-lambda-dead-letter-queue
/**
 * A simulated Lambda function with a dead-letter queue.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateQueueCommand, ReceiveMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultAccountId: "111111111111" });
const iam = simAws.iam();
const lambda = simAws.lambda();
const sqs = simAws.sqs();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders-dlq`;

const created = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders-dlq" }),
);

const role = await iam.createRole(
  new CreateRoleCommand({
    RoleName: "OrdersRole",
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
const roleArn = role.Role.Arn;

await iam.putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrdersRole",
    PolicyName: "SendFailedOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "sqs:SendMessage",
        Resource: queueArn,
      },
    }),
  }),
);

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: roleArn,
    DeadLetterConfig: {
      TargetArn: queueArn,
    },
    Code: {
      ZipFile: makeLambdaZipFileInput(() => {
        throw new Error("orders handler failed");
      }),
    },
  }),
);

await lambda.invoke(
  new InvokeCommand({
    FunctionName: "orders",
    InvocationType: "Event",
    Payload: JSON.stringify({ id: 7 }),
  }),
);

// Past both retries, so the invocation has been given up on.
await simAws.backgroundTasksComplete();
await simAws.clock().advanceBy({ minutes: 5 });

const received = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl: created.QueueUrl }),
);
console.log(received.Messages?.[0]?.Body);
```

A function carrying both a dead-letter target and an `OnFailure` destination sends to both.

## Recursive loops

A function that writes back to the queue, topic or Bucket that invokes it would run forever. Real
Lambda stops such a loop, and simulated Lambda stops it the same way. The seventeenth invocation of
a function in one chain of requests is stopped before it starts, and the function's
`RecursiveInvocationsDropped` metric counts it.

A chain is followed through the hops AWS follows. Those are SQS, SNS, S3 and EventBridge, and one
function invoking another directly, synchronously or not. A record an asynchronous invocation sends
to a destination or dead-letter target carries the chain on, so a loop through a destination is
stopped too. A DynamoDB or Kinesis stream starts a new chain, as it does on AWS. A message a function sends to a queue carries its chain in the
`AWSTraceHeader` system attribute, which the next invocation's `Records` show too.

What the stop does depends on how the function was invoked. A synchronous `Invoke` is refused with
`RecursiveInvocationException`. An asynchronous invocation, which is how SNS, S3 and EventBridge
invoke, is given up and sent to the failure destination and dead-letter target. AWS documents no
condition of its own for that record, and it reads `RetriesExhausted`. A queue mapping's batch goes
back to the queue, and the queue's redrive policy moves it to the dead-letter queue in the end.

`PutFunctionRecursionConfigCommand` with `RecursiveLoop: "Allow"` lets a function loop, and
`GetFunctionRecursionConfigCommand` reads the setting. It belongs to the function and every version
of it.

## Versions and aliases

`PublishVersionCommand` creates an immutable numbered copy of the function's code and configuration.
Versions start at `1`. A function whose code and settings match its latest version's gets that version back, as on AWS,
even where a setting was changed and then changed back. Tags and permissions are outside the
comparison. `CreateAliasCommand` gives a version a name, and `UpdateAliasCommand` moves
that name to another version.

`InvokeCommand` and `GetFunctionCommand` take a `Qualifier` naming a version number or an alias.
The same qualifier can travel on the `FunctionName` instead, appended to the name (`orders:live`)
or to a function ARN. `ExecutedVersion` on the invocation output is the version number that ran,
and an invocation through an alias reports the version behind it. Inside the handler, `context`
carries that number as `functionVersion`, and the ARN the invocation named as `invokedFunctionArn`.
That is the alias ARN for a call through an alias, by `Invoke`, a Function URL, an event source
mapping or another simulated service, and the unqualified ARN for a call naming no qualifier.

```typescript sim-lambda-versions-and-aliases
/**
 * Publishing a simulated Lambda function version, pointing an alias at it,
 * invoking through the alias, and granting a permission on the alias alone.
 */

import {
  AddPermissionCommand,
  CreateAliasCommand,
  CreateFunctionCommand,
  GetPolicyCommand,
  InvokeCommand,
  ListVersionsByFunctionCommand,
  PublishVersionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((_event, context) => ({
        ranAs: context.functionVersion,
      })),
    },
  }),
);

const published = await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "orders" }),
);
console.log(published.Version);
console.log(published.FunctionArn);

await lambda.createAlias(
  new CreateAliasCommand({
    FunctionName: "orders",
    Name: "live",
    FunctionVersion: published.Version,
  }),
);

const invoked = await lambda.invoke(
  new InvokeCommand({ FunctionName: "orders", Qualifier: "live" }),
);
console.log(invoked.ExecutedVersion);

const versions = await lambda.listVersionsByFunction(
  new ListVersionsByFunctionCommand({ FunctionName: "orders" }),
);
console.log(versions.Versions.map((version) => version.Version));

await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "orders",
    Qualifier: "live",
    StatementId: "AllowReporting",
    Action: "lambda:InvokeFunction",
    Principal: "222222222222",
  }),
);

// The statements granted on the alias, and on nothing else.
const aliasPolicy = await lambda.getPolicy(
  new GetPolicyCommand({ FunctionName: "orders", Qualifier: "live" }),
);
console.log(aliasPolicy.Policy);
```

A function with no qualifier is `$LATEST`, which is what every caller that passes none reaches, and
what `ListVersionsByFunctionCommand` lists ahead of the published versions. An alias points at a
published version, and `$LATEST` is refused with a `ValidationException` on the version pattern, as
it is on real Lambda. A qualifier naming no version and no alias fails with
`ResourceNotFoundException` against the qualified ARN.

`GetAliasCommand`, `ListAliasesCommand` and `DeleteAliasCommand` read and remove aliases.
`ListAliasesCommand` takes a `FunctionVersion` to narrow the answer to the aliases on one version,
and a version nothing published is reported as missing rather than answered with an empty listing.
Deleting an alias leaves the version it pointed at invokable by its number. Deleting the function
takes its versions and aliases with it.

`AddPermissionCommand`, `RemovePermissionCommand` and `GetPolicyCommand` take the same `Qualifier`.
The statement is held against the version or the alias it names, and carries that qualified ARN as
its `Resource`. `GetPolicy` reads back the statements of the one resource it was asked for, and a
request with no qualifier reads the function's own. An `Invoke` is authorized against the resource
it names. A grant on `live` admits a call through `live`, and a call on the function itself or on
the version behind the alias needs a grant of its own. See
[Resource-based policies](#resource-based-policies).

An alias keeps the grants made on it when `UpdateAliasCommand` moves it to another version. That is
what makes an alias a stable thing for another Account or another service to be granted (the grant
belongs to the name that was integrated against).

### Weighted aliases

A `RoutingConfig` on `CreateAliasCommand` or `UpdateAliasCommand` sends part of an alias's traffic
to a second published version. The weight runs from `0` to `1`, and each invocation is decided on
its own at that probability. `ExecutedVersion` and `context.functionVersion` report the version that
ran. A weight of `1` or `0` makes the outcome certain in a test. The draws come from the `random`
source the `SimAws` was built with. Pass a `SimSeededRandom` to draw the same versions on every run.

```typescript sim-lambda-weighted-alias
/**
 * Sending all of a simulated Lambda alias's traffic to a canary version, and
 * then promoting the canary.
 */

import {
  CreateAliasCommand,
  CreateFunctionCommand,
  InvokeCommand,
  PublishVersionCommand,
  UpdateAliasCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(
        (_event, context) => context.functionVersion,
      ),
    },
  }),
);
await simAws.backgroundTasksComplete();
await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "orders" }),
);

// A changed function publishes as a version of its own.
await lambda.updateFunctionConfiguration(
  new UpdateFunctionConfigurationCommand({
    FunctionName: "orders",
    MemorySize: 512,
  }),
);
await simAws.backgroundTasksComplete();
await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "orders" }),
);

await lambda.createAlias(
  new CreateAliasCommand({
    FunctionName: "orders",
    Name: "live",
    FunctionVersion: "1",
    RoutingConfig: { AdditionalVersionWeights: { "2": 1 } },
  }),
);

const canary = await lambda.invoke(
  new InvokeCommand({ FunctionName: "orders", Qualifier: "live" }),
);

// 2
console.log(canary.ExecutedVersion);

await lambda.updateAlias(
  new UpdateAliasCommand({
    FunctionName: "orders",
    Name: "live",
    FunctionVersion: "2",
    RoutingConfig: { AdditionalVersionWeights: {} },
  }),
);

await simAws.backgroundTasksComplete();
```

The two versions must share an execution role and a dead-letter target. An `UpdateAliasCommand` that
leaves `RoutingConfig` out keeps the weights, and an empty `AdditionalVersionWeights` removes them.
The weights apply wherever the alias is the target, including Function URLs, event source mappings
and other simulated services. Reading the function through the alias, as `GetFunctionCommand` does,
answers with the version in `FunctionVersion`.

### Naming the function

The version and alias commands act on the function itself, so they take its name or its unqualified
ARN. A `FunctionName` carrying a qualifier (`orders:live`) is refused with an
`InvalidParameterValueException` rather than acted on as though the qualifier were absent.

## Triggering a function from an SQS queue

An event source mapping polls a [simulated queue](https://yulinsim.dev/services/sqs/ "Simulated SQS docs") and invokes the function
with an SQS `Records` event.

Polling runs on the simulation's background scheduler. A test awaits
`simAws.backgroundTasksComplete()` and then asserts, without sleeping.

`BatchSize` says how many messages one invocation may be given, and defaults to 10. The queue and
the function have to be in the same account and region, as they do on real AWS.

`MaximumBatchingWindowInSeconds` lets a mapping wait to fill a batch. A partial batch waits until the
window has run from when the mapping first found it, and a full batch goes at once. A window of up to
300 seconds is taken, on queue and stream mappings alike, and the simulated clock is what runs it
out. A queue mapping may deliver up to 10,000 messages at a time with a window of at least a second,
and is refused a `BatchSize` above 10 without one, as on AWS.

A mapping on a FIFO queue takes a `BatchSize` of at most 10 and no batching window. A window above
zero is refused with `Batching window is not supported for FIFO queues`, on create and on update.
Messages of one group arrive in the order they were sent. A batch the handler throws on stays in
flight until its visibility timeout lapses, and holds its group back until then while other groups
are delivered. With `ReportBatchItemFailures`, the handler should report the first failed message of
a group and every message after it, as AWS advises. A report naming only the failed message lets the
messages after it be deleted, as it does on AWS.

```typescript sim-lambda-sqs-event-source
/**
 * Delivering messages from a simulated queue to a simulated function.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";
import { CreateQueueCommand, SendMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaSqsEvent,
} from "@kensio/yulin/lambda";

const simAws = new SimAws();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders`;

const { QueueUrl } = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

// The execution role needs the three SQS actions Lambda polls a queue with.
const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderConsumerRole",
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
    RoleName: "OrderConsumerRole",
    PolicyName: "ConsumeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: [
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
        ],
        Resource: queueArn,
      },
    }),
  }),
);

const consumed: string[] = [];

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-consumer",
    Role: role.Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimLambdaSqsEvent) => {
        for (const record of event.Records) {
          consumed.push(record.body);
        }
      }),
    },
  }),
);

await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: queueArn,
    FunctionName: "order-consumer",
    BatchSize: 5,
  }),
);

await simAws
  .sqs()
  .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }));

// Delivery happens in the background, so wait for the simulation to settle.
await simAws.backgroundTasksComplete();

console.log(consumed); // ["order-1"]
```

Each record carries `messageId`, `receiptHandle`, `body`, `md5OfBody`, `messageAttributes`,
`eventSource`, `eventSourceARN`, `awsRegion`, and the `attributes` map holding `SentTimestamp`,
`ApproximateReceiveCount` and `ApproximateFirstReceiveTimestamp`. `SimLambdaSqsEvent` and
`SimLambdaSqsEventRecord` are exported from `@kensio/yulin/lambda` for typing a handler, and are
minimal structural equivalents of the `SQSEvent` and `SQSRecord` types from the `aws-lambda` typings
package, and a handler already written against those can be passed in unchanged. `SenderId` is there
when an IAM principal sent the message, and left out when a service did.

Creating the mapping checks the two things real Lambda checks. The queue has to exist, and the
function's execution role has to be allowed `sqs:ReceiveMessage`, `sqs:DeleteMessage` and
`sqs:GetQueueAttributes` on it. A role missing one of them fails with
`InvalidParameterValueException` naming the operation, before the mapping exists.

`GetEventSourceMappingCommand`, `ListEventSourceMappingsCommand` and
`DeleteEventSourceMappingCommand` read and remove mappings. A mapping is `Creating` when the command
returns and `Enabled` once the simulation has caught up, as on real Lambda. Deleting it stops the
polling.

### Mapping onto a version or an alias

A `FunctionName` can carry a version number or an alias name on the end, or be a qualified function
ARN, and batches then go to the version that qualifier names. `FunctionArn` on the mapping is the
alias, and the version behind it is what runs:

```typescript sim-lambda-event-source-alias
/**
 * An event source mapping onto an alias, polling for the version it points at.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateAliasCommand,
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
  PublishVersionCommand,
} from "@aws-sdk/client-lambda";
import { CreateQueueCommand, SendMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders`;

const { QueueUrl } = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderConsumerRole",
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
    RoleName: "OrderConsumerRole",
    PolicyName: "ConsumeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: [
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
        ],
        Resource: queueArn,
      },
    }),
  }),
);

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-consumer",
    Role: role.Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput((_event, context) => {
        console.log(context.functionVersion); // "1", the version behind `live`

        return "handled";
      }),
    },
  }),
);

const published = await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "order-consumer" }),
);

await lambda.createAlias(
  new CreateAliasCommand({
    FunctionName: "order-consumer",
    Name: "live",
    FunctionVersion: published.Version,
  }),
);

const mapping = await lambda.createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: queueArn,
    FunctionName: "order-consumer:live",
  }),
);

console.log(mapping.FunctionArn); // ...:function:order-consumer:live

await simAws
  .sqs()
  .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }));
await simAws.backgroundTasksComplete();
```

The qualifier is resolved on every poll, so `UpdateAlias` moves what an existing mapping delivers to.
The version has to be there when the mapping is made. A qualifier naming none fails with
`ResourceNotFoundException`, the way a function that is not there does. Polling still runs as the
function's execution role, which a published version carries over from the function it was published
from.

### When the handler fails

A successful handler deletes the batch from the queue. When the handler throws, every message stays
in flight until its visibility timeout expires, then becomes available for another delivery. Advance
the simulated clock to reach that retry:

```typescript
await simAws.clock().advanceBy({ seconds: 31 });
```

A queue with a `RedrivePolicy` eventually gives up on a message the handler keeps throwing on and
moves it to the dead-letter queue, exactly as it would for any other failing consumer. See
[dead-letter queues](https://yulinsim.dev/services/sqs/#dead-letter-queues "Simulated SQS dead-letter queue docs").

The handler error itself goes unreported to whoever sent the message, as it does on real AWS. What
the sender sees is the message coming back.

### Reporting individual message failures

A queue mapping with `FunctionResponseTypes: ["ReportBatchItemFailures"]` reads the handler's
`batchItemFailures`. Named message IDs return to the queue and the remaining messages are deleted.

```typescript
await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: queueArn,
    FunctionName: "order-consumer",
    FunctionResponseTypes: ["ReportBatchItemFailures"],
  }),
);

// The handler reports the message ids it could not handle.
const handler = (event: SimLambdaSqsEvent) => ({
  batchItemFailures: event.Records.filter((record) => !canHandle(record)).map(
    (record) => ({ itemIdentifier: record.messageId }),
  ),
});
```

A report naming an id that was not in the batch returns the whole batch, as real Lambda does with a
report it cannot trust. So does an entry with no `itemIdentifier`. A handler that returns no list,
or an empty `batchItemFailures` list, has handled the whole batch.

### Making an SQS event without a queue

Use `lambdaSqsEventFactory` and `lambdaSqsEventRecordFactory` to call an SQS handler without creating
a queue or event source mapping:

```typescript sim-lambda-sqs-event-factory
/**
 * Making an SQS event to call a handler with.
 */

import {
  lambdaSqsEventFactory,
  lambdaSqsEventRecordFactory,
  type SimLambdaSqsEvent,
} from "@kensio/yulin/lambda";

function ordersHandler(event: SimLambdaSqsEvent): readonly string[] {
  return event.Records.map(
    (record) => (JSON.parse(record.body) as { orderId: string }).orderId,
  );
}

const batch = lambdaSqsEventFactory.make({
  Records: [{ body: '{"orderId":"YL-1"}' }, { body: '{"orderId":"YL-2"}' }],
});

// [ 'YL-1', 'YL-2' ]
console.log(ordersHandler(batch));

// The record factory makes one on its own, for a test about a single message.
const record = lambdaSqsEventRecordFactory.make({
  body: '{"orderId":"YL-9"}',
  eventSourceARN: "arn:aws:sqs:eu-west-2:888888888888:orders",
});

// eu-west-2
console.log(record.awsRegion);
```

The default is the single-message batch a quiet queue delivers. Each record is completed as a
delivered one is, including the message id, the receipt handle and the three system `attributes` a
simulated mapping reports. Two fields a record repeats are computed from the rest. `md5OfBody` is
the digest of the body given, which a handler checking the digest compares against, and `awsRegion`
is the Region of the queue ARN given.

Reporting individual failures can be tested against a made event too. The handler's
`batchItemFailures` name `messageId` values, and those are the ids of the records the factory made.

### Event source mappings in templates

`AWS::Lambda::EventSourceMapping` deploys the same thing, and CDK's
`fn.addEventSource(new SqsEventSource(queue))` emits one. `EventSourceArn` and `FunctionName` accept the
`Fn::GetAtt` and `Ref` values a template gives them, `Ref` on the mapping returns its UUID, and
`Fn::GetAtt` exposes `Id` and `EventSourceMappingArn`. A queue mapping has no `StartingPosition`, and
a template naming one is refused. The same Resource deploys a
[stream mapping](#stream-mappings-in-templates), which has to have one.

`Tags` is the one property recorded rather than refused. A template's tags are usually the whole
stack's (a CDK app calling `Tags.of(app).add(...)` tags every mapping in it), and a mapping delivers
the same records whether it carries them or not. The deploy stands and nothing reads them back.

## Triggering a function from a DynamoDB stream

An event source mapping can also poll a
[simulated DynamoDB stream](https://yulinsim.dev/services/dynamodb/#capturing-changes-with-a-stream "Simulated DynamoDB streams docs").
Table changes reach the handler as a DynamoDB `Records` event.

`StartingPosition` is required for a stream and is `TRIM_HORIZON` or `LATEST`. `TRIM_HORIZON` reads
what the stream still holds, so changes made before the mapping existed are delivered too. `LATEST`
reads only what the table changes from the moment the mapping starts reading. `AT_TIMESTAMP` is for
[a Kinesis stream](#triggering-a-function-from-a-kinesis-stream) and is refused by name here.

`BatchSize` says how many records one invocation may be given, and defaults to 100, the number
CDK's `DynamoEventSource` also asks for. The table and the function have to be in the same account
and region, as they do on real AWS.

```typescript sim-lambda-dynamodb-stream-event-source
/**
 * Delivering a simulated table's changes to a simulated function.
 */

import {
  CreateTableCommand,
  GetItemCommand,
  PutItemCommand,
} from "@aws-sdk/client-dynamodb";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaDynamoDbStreamEvent,
} from "@kensio/yulin/lambda";

const simAws = new SimAws();

const { TableDescription } = await simAws.dynamoDb().createTable(
  new CreateTableCommand({
    TableName: "orders",
    KeySchema: [{ AttributeName: "orderId", KeyType: "HASH" }],
    AttributeDefinitions: [{ AttributeName: "orderId", AttributeType: "S" }],
    BillingMode: "PAY_PER_REQUEST",
    StreamSpecification: {
      StreamEnabled: true,
      StreamViewType: "NEW_AND_OLD_IMAGES",
    },
  }),
);

const streamArn = TableDescription?.LatestStreamArn;

// The projection goes into a second table. A function writing back into the
// table whose stream invoked it is delivered its own writes, and the simulator
// refuses a chain of those that keeps going.
await simAws.dynamoDb().createTable(
  new CreateTableCommand({
    TableName: "order-totals",
    KeySchema: [{ AttributeName: "orderId", KeyType: "HASH" }],
    AttributeDefinitions: [{ AttributeName: "orderId", AttributeType: "S" }],
    BillingMode: "PAY_PER_REQUEST",
  }),
);

// The execution role needs the three stream actions Lambda reads a stream
// with, plus ListStreams, which is on every stream rather than on one, and
// whatever the function itself does.
const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderProjectorRole",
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
    RoleName: "OrderProjectorRole",
    PolicyName: "ProjectOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: [
            "dynamodb:DescribeStream",
            "dynamodb:GetRecords",
            "dynamodb:GetShardIterator",
          ],
          Resource: streamArn,
        },
        { Effect: "Allow", Action: "dynamodb:ListStreams", Resource: "*" },
        {
          Effect: "Allow",
          Action: "dynamodb:PutItem",
          Resource: `arn:aws:dynamodb:${simAws.defaultRegionName}:${simAws.defaultAccountId}:table/order-totals`,
        },
      ],
    }),
  }),
);

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-projector",
    Role: role.Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput(
        async (event: SimLambdaDynamoDbStreamEvent) => {
          await Promise.all(
            event.Records.map(async (record) =>
              simAws.dynamoDb().putItem(
                new PutItemCommand({
                  TableName: "order-totals",
                  Item: {
                    orderId: { S: record.dynamodb.Keys?.["orderId"]?.S ?? "" },
                    total: { N: record.dynamodb.NewImage?.["total"]?.N ?? "0" },
                  },
                }),
              ),
            ),
          );
        },
      ),
    },
  }),
);

await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: streamArn,
    FunctionName: "order-projector",
    StartingPosition: "TRIM_HORIZON",
  }),
);

await simAws.dynamoDb().putItem(
  new PutItemCommand({
    TableName: "orders",
    Item: { orderId: { S: "order-1" }, total: { N: "42" } },
  }),
);

// Delivery happens in the background, so wait for the simulation to settle.
await simAws.backgroundTasksComplete();

const projected = await simAws.dynamoDb().getItem(
  new GetItemCommand({
    TableName: "order-totals",
    Key: { orderId: { S: "order-1" } },
  }),
);

console.log(projected.Item?.["total"]?.N); // "42"
```

Each record carries `eventID`, `eventName`, `eventVersion`, `eventSource`, `awsRegion`,
`eventSourceARN` and a `dynamodb` body holding `Keys`, the images the stream's view type selects,
`SequenceNumber`, `SizeBytes`, `StreamViewType` and `ApproximateCreationDateTime` as whole seconds
since the epoch. A time to live removal also carries
`userIdentity: { type: "Service", principalId: "dynamodb.amazonaws.com" }`. A handler tells an
expiry from a deletion the application asked for by that. The event lower-cases those two fields
where [the Streams API capitalizes them](https://yulinsim.dev/services/dynamodb/#reading-a-streams-records "Simulated DynamoDB Streams docs").

`SimLambdaDynamoDbStreamEvent` and `SimLambdaDynamoDbStreamEventRecord` are exported from
`@kensio/yulin/lambda` for typing a handler, and are minimal structural equivalents of the
`DynamoDBStreamEvent` and `DynamoDBRecord` types from the `aws-lambda` typings package.

A binary attribute reaches the handler as a base64 string, as it does on AWS. The event arrives as
JSON, and JSON has no bytes. `Buffer.from(value.B, "base64")`
therefore reads the same here as it does deployed. The
[Streams API](https://yulinsim.dev/services/dynamodb/#reading-a-streams-records "Simulated DynamoDB Streams docs") hands out
bytes for the same attribute, because its client decodes them. Nesting makes no difference, and
binary inside a list or a map is encoded too.

Creating the mapping checks what real Lambda checks. The stream has to exist, and the function's
execution role has to be allowed `dynamodb:DescribeStream`, `dynamodb:GetRecords` and
`dynamodb:GetShardIterator` on it, plus `dynamodb:ListStreams` on `*`. Those four are what both the
AWS managed policy and CDK's own grant give a stream consumer. A role missing one of them fails with
`InvalidParameterValueException` naming the operation.

### When the handler fails

A stream behaves differently from a queue here. A queue hands a message out and hides it, and a
batch the handler threw on becomes the queue's problem afterwards. A stream hands out a place, and
the mapping is the only thing that remembers it. A batch the handler threw on is read again from
exactly where it was, and everything behind it waits until it is through. That is what blocking a
shard means.

Advancing the simulation's clock is what hands the batch over again:

```typescript
await simAws.clock().advanceBy({ seconds: 30 });
```

A mapping that asks for no limit of its own delivers the batch again five times, after 1, 2, 4, 8
and 16 seconds, so six deliveries in all. Then it is discarded and the mapping carries on with the
stream, as AWS does once a stream mapping's error handling has run out.

The delays are a simulator constraint. AWS documents no delay between attempts. A delay of zero here
would fall due at the instant the clock already reads, and a handler that always throws would leave
`advanceBy` with work falling due forever. The growing delay is also what lets a test walk through
the attempts by advancing the clock.

The five attempts are a cap on a mapping that named neither of the limits below. AWS retries until
the records age out of the stream, a day later, and waiting out a simulated day is the same hang
with more steps.

### Limiting the retries and the record age

`MaximumRetryAttempts` and `MaximumRecordAgeInSeconds` govern the same failed-batch lifecycle, and a
stream mapping keeps both. `MaximumRetryAttempts: 0` makes one delivery and no retries, and a
positive value allows that many retries after the first delivery. `MaximumRecordAgeInSeconds`
discards expired records before each invocation, including the first poll. Lambda's `-1` means no limit
(that is what a mapping naming neither reports back).

```typescript sim-lambda-stream-retry-limits
/**
 * Giving up on a stream batch once its retries have run out.
 */

import { CreateTableCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaDynamoDbStreamEvent,
} from "@kensio/yulin/lambda";

const simAws = new SimAws();

const { TableDescription } = await simAws.dynamoDb().createTable(
  new CreateTableCommand({
    TableName: "orders",
    KeySchema: [{ AttributeName: "orderId", KeyType: "HASH" }],
    AttributeDefinitions: [{ AttributeName: "orderId", AttributeType: "S" }],
    BillingMode: "PAY_PER_REQUEST",
    StreamSpecification: {
      StreamEnabled: true,
      StreamViewType: "NEW_AND_OLD_IMAGES",
    },
  }),
);

const streamArn = TableDescription?.LatestStreamArn;

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderProjectorRole",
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
    RoleName: "OrderProjectorRole",
    PolicyName: "ReadOrdersStream",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: [
            "dynamodb:DescribeStream",
            "dynamodb:GetRecords",
            "dynamodb:GetShardIterator",
          ],
          Resource: streamArn,
        },
        { Effect: "Allow", Action: "dynamodb:ListStreams", Resource: "*" },
      ],
    }),
  }),
);

// The handler never gets through the batch, so the retries are what decide
// how many times it is given one.
const deliveries: SimLambdaDynamoDbStreamEvent[] = [];

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-projector",
    Role: role.Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput(
        (event: SimLambdaDynamoDbStreamEvent): undefined => {
          deliveries.push(event);

          throw new Error("Projector could not handle the batch");
        },
      ),
    },
  }),
);

await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: streamArn,
    FunctionName: "order-projector",
    StartingPosition: "TRIM_HORIZON",
    MaximumRetryAttempts: 2,
    MaximumRecordAgeInSeconds: 120,
  }),
);

await simAws.dynamoDb().putItem(
  new PutItemCommand({
    TableName: "orders",
    Item: { orderId: { S: "order-1" }, total: { N: "42" } },
  }),
);

await simAws.backgroundTasksComplete();

// The two retries fall due 1 and 2 seconds after the deliveries they follow.
await simAws.clock().advanceBy({ seconds: 30 });

console.log(deliveries.length); // 3
```

Records age out of the front of a batch, since a batch is in stream order. A batch whose oldest
records are past the age goes over again from the first record that is still young enough, and the
shard keeps moving. A batch that has had its retries, or whose records have all aged out, is
discarded, and the mapping reads on from behind it.

`GetEventSourceMapping` and `ListEventSourceMappings` report both values, and
`AWS::Lambda::EventSourceMapping` takes both in a template. A value outside Lambda's range (`-1` to
10,000 retries, `-1` to 604,800 seconds) is a `ValidationException`. A queue mapping takes neither,
because a message the handler never takes is left to the queue's own redrive policy.

### Splitting a failed batch around the record that broke it

`BisectBatchOnFunctionError` splits a batch the handler threw on in half, and delivers each half as
its own batch. A half that fails is split again, down to a single record. That is how the records
beside a poison record get through, and how the poison record ends up delivered on its own and
discarded on its own.

```json
{
  "StartingPosition": "TRIM_HORIZON",
  "BatchSize": 100,
  "MaximumRetryAttempts": 10,
  "BisectBatchOnFunctionError": true
}
```

A batch of four whose third record the handler cannot take is delivered as `1, 2, 3, 4`, then
`1, 2`, then `3, 4`, then `3` on its own, and finally `4`. The record that broke every batch it was
in leaves the mapping under the retry and record-age limits, and reaches the
[failure destination](#sending-discarded-stream-batches-to-a-destination) naming one record rather
than four.

Splitting puts the retry count back to the start, so a batch always reaches a single record before
the count decides anything. Once it is down to one record, the limits count as they do for any other
failing batch. A batch the handler reported partial failures on is left whole, because the report
already says which record to go back to.

The halves carry the batch that failed and nothing else. A record written while the splitting is
going on waits behind it and is delivered as part of the batch after it, and the mapping reads at its
own batch size again once the whole of the split batch is through.

`GetEventSourceMapping` and `ListEventSourceMappings` report the setting, and
`AWS::Lambda::EventSourceMapping` takes it in a template. Both stream sources have it. A queue
mapping is refused for naming it, the way real Lambda refuses one.

### Sending discarded stream batches to a destination

DynamoDB Streams and Kinesis mappings accept `DestinationConfig.OnFailure` with a standard SQS
queue, SNS topic or S3 Bucket ARN. Supply it to `CreateEventSourceMapping` or the
`AWS::Lambda::EventSourceMapping` resource alongside the retry and record-age limits:

```json
{
  "MaximumRetryAttempts": 10,
  "MaximumRecordAgeInSeconds": 3600,
  "DestinationConfig": {
    "OnFailure": {
      "Destination": "arn:aws:sqs:eu-west-2:111111111111:stream-failures"
    }
  }
}
```

CDK's `DynamoEventSource` and `KinesisEventSource` accept `onFailure: new SqsDlq(queue)` or
`onFailure: new SnsDlq(topic)`. Their synthesized destination configuration is passed through to
the simulated mapping. Create, Get, List and Delete responses preserve that configuration.

The function's execution role needs `sqs:SendMessage` on the queue, `sns:Publish` on the topic, or
`s3:PutObject` and `s3:ListBucket` on the Bucket.
Delivery goes through the simulated destination service, so its IAM checks and SNS subscriptions
apply. An IAM denial or a missing destination rejects `backgroundTasksComplete()` or the clock
advance that exhausted the batch. The discarded records have already advanced the checkpoint.
Yulin attempts destination delivery once and does not retry a failed send.

The JSON message follows the AWS
[DynamoDB Streams](https://docs.aws.amazon.com/lambda/latest/dg/services-dynamodb-errors.html) and
[Kinesis](https://docs.aws.amazon.com/lambda/latest/dg/kinesis-on-failure-destination.html)
notification formats. Import `SimLambdaStreamFailureRecord` from `@kensio/yulin/lambda` to type it.

- `version` is `"1.0"` and `timestamp` is the simulated discard time in ISO 8601 format.
- `requestContext` contains a generated `requestId`, the mapping's `functionArn`,
  `approximateInvokeCount`, and either `RetryAttemptsExhausted` or `RecordAgeExceeded` as `condition`.
- `responseContext` reports `statusCode: 200` and `executedVersion`. A handler error adds
  `functionError: "Unhandled"`. A valid partial-batch failure response leaves that field out.
  Records discarded before any invocation omit `responseContext`.
- `DDBStreamBatchInfo` or `KinesisBatchInfo` identifies the stream ARN, shard ID, first and last
  sequence numbers, first and last arrival times, and batch size. Arrival times are ISO 8601 strings.

A queue or topic receives the original records' positions and none of their content. An S3 Bucket
receives the same record with `payload` added, a JSON string of the event the discarded records
were handed to the function in. A record the mapping's filters kept back is counted in the batch
info and left out of `payload`. The object's key is
`aws/lambda/<mapping UUID>/<shard ID>/YYYY/MM/DD/YYYY-MM-DDTHH.MM.SS-<UUID>`, dated by the discard,
as AWS documents it. A successful batch produces no notification. After a
partial-batch response, the notification covers the discarded suffix starting at the failed
checkpoint. When only an older prefix expires, its notification excludes the younger records.
Records already expired on their first poll report zero invocations. Request IDs are generated for
the notification and are not correlated with the handler's invocation context.

FIFO queues or topics, and `OnSuccess`, are refused. SQS source mappings cannot
have this destination configuration. The simulator's existing five-retry cap for mappings with
neither limit also produces a failure notification when it discards a batch.

### Reporting individual record failures

A stream mapping with `FunctionResponseTypes: ["ReportBatchItemFailures"]` reads the handler's
`batchItemFailures`. Each item identifies a record by `SequenceNumber`:

```typescript
await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: streamArn,
    FunctionName: "order-projector",
    StartingPosition: "TRIM_HORIZON",
    FunctionResponseTypes: ["ReportBatchItemFailures"],
  }),
);

// The handler reports the sequence numbers it could not handle.
const handler = (event: SimLambdaDynamoDbStreamEvent) => ({
  batchItemFailures: event.Records.filter((record) => !canHandle(record)).map(
    (record) => ({ itemIdentifier: record.dynamodb.SequenceNumber }),
  ),
});
```

A stream reads that report differently from a queue. A queue takes back the messages the report
names and deletes the rest. A stream moves its checkpoint to the lowest sequence
number the report names and delivers everything from there again, including the records after it
that the handler did handle. That is real AWS behaviour rather than a simulation artifact, and it is
why a stream consumer has to be idempotent.

So a report naming only the last record of a batch delivers that record again. A report naming the
first record delivers the whole batch again. The redelivery is a retry like any other. It waits out
the same backoff, counts against the same retries, and what is left is discarded when they run
out.

A report naming a sequence number that was not in the batch delivers the whole batch again, as real
Lambda does with a report it cannot trust. So does an entry with no `itemIdentifier`. A handler that
returns no list, or an empty `batchItemFailures` list, has handled the whole batch. A mapping
created without `FunctionResponseTypes` ignores a report entirely.

### Writing back to the source table

A handler that writes into the table whose stream invoked it is delivered its own write. Where that
write brings on another, and that one another, the simulation is going round a loop. Real Lambda
runs the loop for as long as the account is willing to pay for it. Yulin counts the deliveries a
handler's own writes bring on and refuses after ten of them in a row, with an error naming the
function, the stream, the table and the count.

A handler that settles is left to finish. Writing back once and then finding the work already done
ends the chain at one link, and the delivery that link caused writes nothing.

The write itself succeeds. A refusal comes afterwards, from whatever is waiting for the simulation
to settle:

```typescript
await simAws.backgroundTasksComplete(); // throws SimLambdaStreamCascadeError
```

Only the handler's own writes count. Items written at the same time by the test, or by anything else
in the simulation, are an ordinary batch however many of them there are, because the guard tells them
apart by where the write came from, and never by when it landed.

A projection that writes back on every delivery belongs in a second table. That is what a real
aggregation or search index does anyway.

### Making a stream event without a table

`lambdaDynamoDbStreamEventFactory` and `lambdaDynamoDbStreamEventRecordFactory` make the same events
for a test that calls the handler directly, with no table and no mapping:

```typescript sim-lambda-dynamodb-stream-event-factory
/**
 * Making a DynamoDB stream event to call a handler with.
 */

import {
  lambdaDynamoDbStreamEventFactory,
  type SimLambdaDynamoDbStreamEvent,
} from "@kensio/yulin/lambda";

function shippedOrders(event: SimLambdaDynamoDbStreamEvent): readonly string[] {
  return event.Records.filter(
    (record) => record.dynamodb.NewImage?.["status"]?.S === "shipped",
  ).map((record) => record.dynamodb.Keys?.["orderId"]?.S ?? "");
}

const event = lambdaDynamoDbStreamEventFactory.make({
  Records: [
    {
      eventName: "MODIFY",
      dynamodb: {
        Keys: { orderId: { S: "YL-1" } },
        OldImage: { orderId: { S: "YL-1" }, status: { S: "placed" } },
        NewImage: { orderId: { S: "YL-1" }, status: { S: "shipped" } },
      },
    },
    { eventName: "INSERT" },
  ],
});

// [ 'YL-1' ]
console.log(shippedOrders(event));

// NEW_AND_OLD_IMAGES, because that is what this record carries
console.log(event.Records[0]?.dynamodb.StreamViewType);
```

The default is the single-record batch one changed item produces. What a record says in more than
one place is computed from the rest, and the result is a record a stream could have delivered. An
`INSERT` carries a new image, a `REMOVE` an old one and a `MODIFY` both, `StreamViewType` names the
images
the record actually carries, and `awsRegion` is the Region of the stream ARN given. A record for a
`KEYS_ONLY` stream is one with the images explicitly taken away, as in
`make({ dynamodb: { NewImage: undefined, OldImage: undefined } })`.

`SizeBytes` is a plausible default, and measures nothing about the images given. A test asserting
on it should say what it expects.

### Stream mappings in templates

`AWS::Lambda::EventSourceMapping` deploys a stream mapping too. `EventSourceArn` takes the
`Fn::GetAtt … StreamArn` of a
[streamed table](https://yulinsim.dev/services/dynamodb/#deploying-a-table-with-a-stream "Simulated DynamoDB table stream in CloudFormation docs")
in the same template. That reference is also what makes the mapping wait for the table.
`StartingPosition` is required, as it is for an SDK caller, and the properties go to
`CreateEventSourceMapping` unjudged. A template that gets one wrong is refused in the words the
command refuses it in.

```typescript sim-lambda-cloudformation-dynamodb-event-source
/**
 * Deploying a table's stream, a function, and the mapping between them.
 */

import { PutItemCommand } from "@aws-sdk/client-dynamodb";

import { SimAws } from "@kensio/yulin";
import type { SimLambdaDynamoDbStreamEvent } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const projected: string[] = [];

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: {
    Resources: {
      OrdersTable: {
        Type: "AWS::DynamoDB::Table",
        Properties: {
          TableName: "orders",
          KeySchema: [{ AttributeName: "orderId", KeyType: "HASH" }],
          AttributeDefinitions: [
            { AttributeName: "orderId", AttributeType: "S" },
          ],
          BillingMode: "PAY_PER_REQUEST",
          StreamSpecification: { StreamViewType: "NEW_AND_OLD_IMAGES" },
        },
      },
      ProjectorRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          RoleName: "OrderProjectorRole",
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
          Policies: [
            {
              PolicyName: "ReadOrdersStream",
              PolicyDocument: {
                Version: "2012-10-17",
                Statement: [
                  {
                    Effect: "Allow",
                    Action: [
                      "dynamodb:DescribeStream",
                      "dynamodb:GetRecords",
                      "dynamodb:GetShardIterator",
                    ],
                    Resource: { "Fn::GetAtt": ["OrdersTable", "StreamArn"] },
                  },
                  {
                    Effect: "Allow",
                    Action: "dynamodb:ListStreams",
                    Resource: "*",
                  },
                ],
              },
            },
          ],
        },
      },
      ProjectorFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "order-projector",
          Role: { "Fn::GetAtt": ["ProjectorRole", "Arn"] },
        },
      },
      OrderProjectorMapping: {
        Type: "AWS::Lambda::EventSourceMapping",
        Properties: {
          EventSourceArn: { "Fn::GetAtt": ["OrdersTable", "StreamArn"] },
          FunctionName: { Ref: "ProjectorFunction" },
          BatchSize: 100,
          StartingPosition: "TRIM_HORIZON",
        },
      },
    },
  },
  bindings: [
    {
      logicalId: "ProjectorFunction",
      handler: (event: SimLambdaDynamoDbStreamEvent): void => {
        for (const record of event.Records) {
          projected.push(record.dynamodb.Keys?.["orderId"]?.S ?? "");
        }
      },
    },
  ],
});
await stack.waitForDeployComplete();

await simAws.dynamoDb().putItem(
  new PutItemCommand({
    TableName: "orders",
    Item: { orderId: { S: "order-1" }, total: { N: "101" } },
  }),
);
await simAws.backgroundTasksComplete();

console.log(projected); // ["order-1"]
```

CDK's `fn.addEventSource(new DynamoEventSource(table, { startingPosition }))` synthesises exactly
this, and deploys without hand-editing. The grant CDK writes alongside it is an inline policy with
the three stream actions on the stream ARN and `dynamodb:ListStreams` on every stream, exactly what
the mapping's execution-role check is looking for.

`bisectBatchOnError` is simulated, and is covered under
[Splitting a failed batch around the record that broke it](#splitting-a-failed-batch-around-the-record-that-broke-it).
So is `filters`, which is covered under
[Filtering the records a mapping delivers](#filtering-the-records-a-mapping-delivers). `parallelizationFactor` is held and
reported by the mapping. `TumblingWindowInSeconds` is left out. The mapping deploys, delivers every
record whole, and lists the property in
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without "Properties a Resource was created without")
with what the mapping does in its place. `CreateEventSourceMapping` refuses a
`TumblingWindowInSeconds`, since a caller naming one is asking for behaviour by hand.

A hand-written template or a SAM application usually gives the function the AWS managed policy
`AWSLambdaDynamoDBExecutionRole` instead. Simulated IAM has no model for managed policy ARNs, so
that role reaches the mapping with no stream permissions and the mapping is refused when it is
created.
Write the grant as an inline policy, as the example above and CDK both do.

## Triggering a function from a Kinesis stream

An event source mapping can poll a
[simulated Kinesis stream](https://yulinsim.dev/services/kinesis/ "Simulated Kinesis Data Streams docs") and invoke the function
with a Kinesis `Records` event.

Yulin reads every shard in a Kinesis stream. Each shard tracks its own iterator, delivers its own
batches and backs off independently after a failure. An invocation receives records from one shard.
Use one partition key when the handler requires ordered records.

`StartingPosition` is required for a stream. A Kinesis stream takes all three positions.
`TRIM_HORIZON` reads what the stream still holds, `LATEST` reads only what arrives from the moment
the mapping starts reading, and `AT_TIMESTAMP` reads from the instant `StartingPositionTimestamp`
names.

`BatchSize` says how many records one invocation may be given, and defaults to 100, the number CDK's
`KinesisEventSource` also asks for. The stream and the function have to be in the same account and
region, as they do on real AWS.

```typescript sim-lambda-kinesis-event-source
/**
 * Delivering a simulated Kinesis stream's records to a simulated function.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateStreamCommand, PutRecordCommand } from "@aws-sdk/client-kinesis";
import {
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaKinesisStreamEvent,
} from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws
  .kinesis()
  .createStream(new CreateStreamCommand({ StreamName: "orders" }));

const streamArn = `arn:aws:kinesis:${simAws.defaultRegionName}:${simAws.defaultAccountId}:stream/orders`;

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderProjectorRole",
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
    RoleName: "OrderProjectorRole",
    PolicyName: "ReadOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: [
            "kinesis:DescribeStream",
            "kinesis:GetRecords",
            "kinesis:GetShardIterator",
          ],
          Resource: streamArn,
        },
        { Effect: "Allow", Action: "kinesis:ListStreams", Resource: "*" },
      ],
    }),
  }),
);

const projected: string[] = [];

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-projector",
    Role: Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput(
        (event: SimLambdaKinesisStreamEvent): void => {
          for (const record of event.Records) {
            // The payload arrives base64 encoded, as it does on AWS.
            projected.push(
              Buffer.from(record.kinesis.data, "base64").toString("utf8"),
            );
          }
        },
      ),
    },
  }),
);

await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: streamArn,
    FunctionName: "order-projector",
    StartingPosition: "TRIM_HORIZON",
  }),
);

await simAws.kinesis().putRecord(
  new PutRecordCommand({
    StreamName: "orders",
    PartitionKey: "customer-1",
    Data: new TextEncoder().encode('{"id":"order-1"}'),
  }),
);

// Delivery happens in the background, so wait for the simulation to settle.
await simAws.backgroundTasksComplete();

console.log(projected[0]); // {"id":"order-1"}
```

Each record carries `eventID`, `eventName`, `eventVersion`, `eventSource`, `awsRegion`,
`eventSourceARN`, `invokeIdentityArn` and a `kinesis` body holding `kinesisSchemaVersion`,
`partitionKey`, `sequenceNumber`, `data` and `approximateArrivalTimestamp`. `eventID` is the shard
identifier and the sequence number joined by a colon, so it is unique across the whole stream rather
than within one shard. `invokeIdentityArn` is the execution role the records were read with.

The two translations worth knowing are the payload and the instant. `data` is base64 of the bytes
that were put, because the event is JSON and JSON has no bytes, and `approximateArrivalTimestamp` is
seconds since the epoch where
[the Kinesis API](https://yulinsim.dev/services/kinesis/#putting-a-record-and-reading-it-back "Simulated Kinesis docs") hands
out a `Date`. Both are what a deployed function receives.

`SimLambdaKinesisStreamEvent` and `SimLambdaKinesisStreamEventRecord` are exported from
`@kensio/yulin/lambda` for typing a handler, and are minimal structural equivalents of the
`KinesisStreamEvent` and `KinesisStreamRecord` types from the `aws-lambda` typings package.

Creating the mapping checks what real Lambda checks. The stream has to exist, and the function's
execution role has to be allowed `kinesis:DescribeStream`, `kinesis:GetRecords` and
`kinesis:GetShardIterator` on it, plus `kinesis:ListStreams` on `*`. Those four are what both the
AWS managed policy and CDK's own grant give a stream consumer. A role missing one of them fails with
`InvalidParameterValueException` naming the operation.

`FunctionResponseTypes: ["ReportBatchItemFailures"]` works as it does for a DynamoDB stream. A
handler names a record by its `sequenceNumber`, and the mapping goes back to the lowest one the
report names, so that record and everything after it on that shard is delivered again. A failing
batch blocks its own shard and no other.
[`MaximumRetryAttempts` and `MaximumRecordAgeInSeconds`](#limiting-the-retries-and-the-record-age)
work the same way here, and each shard counts its own attempts.

A mapping naming an enhanced fan-out consumer ARN is refused, since consumers are unsimulated.
`AWS::Lambda::EventSourceMapping` deploys a Kinesis mapping the same way it deploys a DynamoDB one.

## Filtering the records a mapping delivers

`FilterCriteria` on an event source mapping decides which records reach the function. A record that
matches is delivered. One that does not is treated as handled. A stream moves its checkpoint past it
and a queue deletes it, the way real Lambda handles a record it filtered out. A batch that comes back
empty invokes nothing at all.

AWS documents Lambda's filter rules as EventBridge event patterns, and simulated EventBridge's
matcher is what evaluates them here. Exact values, `prefix`, `suffix`, `equals-ignore-case`,
`anything-but`, `numeric`, `exists` and `$or` all work. Lambda lists no `wildcard` or `cidr` among its filter rules, and a mapping
naming either is refused when it is created. A mapping carrying several filters delivers a record any one of them matches.

A mapping takes up to ten filters, and each pattern up to 4096 characters. AWS's default quota is
five filters, and an Account can have it raised to ten. The simulation has no quota to read, so it
takes ten, and refuses an eleventh with `InvalidParameterValueException`. A pattern over the length
is refused with `ValidationException`.

What a pattern reads depends on the source:

- **SQS** filters on `body` alone, as real Lambda does. A body holding JSON is read as the object it
  parses to, and one holding anything else is read as the string it is. A pattern naming any other
  key is refused when the mapping is created.
- **DynamoDB streams** filter on the record the function would have received, so `eventName` and
  `dynamodb.NewImage.status.S` both work, with the attribute values in their DynamoDB shapes.
- **Kinesis streams** filter on the record with the payload decoded, under a top-level `data` key.
  The payload has to hold JSON for a pattern to read inside it.

```typescript sim-lambda-event-source-filter-criteria
/**
 * Delivering only the queue messages a filter matches.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";
import { CreateQueueCommand, SendMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaSqsEvent,
} from "@kensio/yulin/lambda";

const simAws = new SimAws();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders`;

const { QueueUrl } = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ShippedOrdersRole",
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
    RoleName: "ShippedOrdersRole",
    PolicyName: "ConsumeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: [
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
        ],
        Resource: queueArn,
      },
    }),
  }),
);

const shipped: string[] = [];

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "shipped-orders",
    Role: role.Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimLambdaSqsEvent) => {
        for (const record of event.Records) {
          shipped.push(
            (JSON.parse(record.body) as { orderId: string }).orderId,
          );
        }
      }),
    },
  }),
);

await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: queueArn,
    FunctionName: "shipped-orders",
    FilterCriteria: {
      Filters: [{ Pattern: JSON.stringify({ body: { status: ["shipped"] } }) }],
    },
  }),
);

for (const order of [
  { orderId: "order-1", status: "placed" },
  { orderId: "order-2", status: "shipped" },
]) {
  await simAws
    .sqs()
    .sendMessage(
      new SendMessageCommand({ QueueUrl, MessageBody: JSON.stringify(order) }),
    );
}

await simAws.backgroundTasksComplete();

console.log(shipped); // ["order-2"]
```

`GetEventSourceMappingCommand` reports the patterns back as they were written. A mapping created
without filters reports none.

An `AWS::Lambda::EventSourceMapping` carrying `FilterCriteria` deploys with it, and so does a SAM
function's queue or stream event. A CDK `SqsEventSource` or `DynamoEventSource` given `filters`
therefore filters here the way it does deployed.

## Changing a mapping after it is made

`UpdateEventSourceMappingCommand` changes a mapping's `BatchSize`, `Enabled` and `FilterCriteria`, its `FunctionResponseTypes`, its `DestinationConfig`, its `ScalingConfig` or `ParallelizationFactor`, the stream retry limits (`MaximumRetryAttempts`, `MaximumRecordAgeInSeconds` and `BisectBatchOnFunctionError`), and the function it delivers to. The answer reports the mapping as `Updating`, `Enabling` or `Disabling`, and it settles in the background. A disabled mapping leaves records on its source, and enabling it again delivers what waited there.

```typescript sim-lambda-update-event-source-mapping
/**
 * Pausing a simulated queue mapping, then resuming it with a smaller batch.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
  UpdateEventSourceMappingCommand,
} from "@aws-sdk/client-lambda";
import { CreateQueueCommand, SendMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaSqsEvent,
} from "@kensio/yulin/lambda";

const simAws = new SimAws();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders`;

const { QueueUrl } = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderConsumerRole",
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
    RoleName: "OrderConsumerRole",
    PolicyName: "ConsumeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: [
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
        ],
        Resource: queueArn,
      },
    }),
  }),
);

const batchSizes: number[] = [];

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-consumer",
    Role: role.Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimLambdaSqsEvent) => {
        batchSizes.push(event.Records.length);
      }),
    },
  }),
);

const { UUID } = await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: queueArn,
    FunctionName: "order-consumer",
  }),
);

// A mapping refuses changes until it has finished being created.
await simAws.backgroundTasksComplete();

await simAws
  .lambda()
  .updateEventSourceMapping(
    new UpdateEventSourceMappingCommand({ UUID, Enabled: false }),
  );
await simAws.backgroundTasksComplete();

for (const body of ["order-1", "order-2"]) {
  await simAws
    .sqs()
    .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: body }));
}

await simAws.lambda().updateEventSourceMapping(
  new UpdateEventSourceMappingCommand({
    UUID,
    Enabled: true,
    BatchSize: 1,
  }),
);
await simAws.backgroundTasksComplete();

console.log(batchSizes); // [1, 1]
```

Every change applies from the next batch, and a stream mapping's new retry limits also apply to a batch it is already retrying. An empty `FilterCriteria` removes the filters, and an empty `FunctionResponseTypes` stops the mapping reading batch item failure reports. Each value is checked against the event source's own rules, as on creation, so a queue mapping still refuses a retry limit.

A new `FunctionName` is checked the way `CreateEventSourceMapping` checks the first one. The caller needs `lambda:UpdateEventSourceMapping` on the new function, the function and any qualifier have to exist, and the new function's execution role has to be allowed to read the event source.

A mapping that is still being created, or still settling an earlier change, refuses an update with `ResourceInUseException`. Call `simAws.backgroundTasksComplete()` between creating a mapping and changing it.

## Function URLs

A Function URL is an HTTP endpoint for one function. Creating one with
`CreateFunctionUrlConfigCommand` returns an AWS-shaped endpoint:

```text
https://<url-id>.lambda-url.<region>.on.aws/
```

Serve that URL with `serveSimAws` and application code, a frontend dev server, or curl can make real
HTTP requests to the function, alongside the other simulated services on the same local server. Pass
the Function URL through `srv.localUrl(...)`, which keeps the endpoint's hostname but sends the
request to the local server, in the same way it adapts simulated S3 website and CloudFront URLs.

A Function URL serves nobody until the function's resource-based policy allows it. Every request
needs `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` on the function, whatever the URL's
auth type. AWS has applied that rule to every Function URL created since October 2025 (see
[Control access to Lambda function URLs](https://docs.aws.amazon.com/lambda/latest/dg/urls-auth.html)).
`CreateFunctionUrlConfig` writes no permission. A `NONE` URL takes two `AddPermission` calls granting `*` one action each. The second carries `InvokedViaFunctionUrl`, and grants
`lambda:InvokeFunction` for calls through a Function URL only. A URL missing either grant answers
`403`.

```typescript sim-lambda-function-url
/**
 * Serving a simulated Lambda Function URL on localhost.
 */

import {
  AddPermissionCommand,
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import {
  type SimLambdaFunctionUrlEvent,
  makeLambdaZipFileInput,
} from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "greeter",
    Role: "arn:aws:iam::111111111111:role/GreeterRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimLambdaFunctionUrlEvent) => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: `Hello ${event.queryStringParameters?.["name"] ?? "world"}`,
      })),
    },
  }),
);

const urlConfig = await lambda.createFunctionUrlConfig(
  new CreateFunctionUrlConfigCommand({
    FunctionName: "greeter",
    AuthType: "NONE",
  }),
);

// A Function URL takes both actions. The second grant covers calls through a
// Function URL only.
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "greeter",
    StatementId: "FunctionURLAllowPublicAccess",
    Action: "lambda:InvokeFunctionUrl",
    Principal: "*",
    FunctionUrlAuthType: "NONE",
  }),
);
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "greeter",
    StatementId: "FunctionURLInvokeAllowPublicAccess",
    Action: "lambda:InvokeFunction",
    Principal: "*",
    InvokedViaFunctionUrl: true,
  }),
);

// https://<url-id>.lambda-url.us-east-1.on.aws/
console.log(urlConfig.FunctionUrl);

const srv = await serveSimAws({ simAws });

try {
  const response = await fetch(
    srv.localUrl(`${urlConfig.FunctionUrl}greet?name=Yulin`),
  );

  console.log(response.status);
  console.log(await response.text());
} finally {
  await srv.close();
}
```

On localhost the endpoint hostname becomes
`<url-id>.lambda-url.<region>.sim-aws.localhost:<port>`, dropping the `.on.aws` tail the way
simulated S3 endpoints drop `.amazonaws.com`. Requests are routed by that hostname. A Function URL
created in a non-default account or region reaches the right function without any extra
configuration.

### The invocation event and the response

The handler receives the API Gateway HTTP API payload format 2.0 event that real Function URLs
send, the only format they use:

```json
{
  "version": "2.0",
  "routeKey": "$default",
  "rawPath": "/greet",
  "rawQueryString": "name=Yulin",
  "headers": { "host": "...", "user-agent": "..." },
  "queryStringParameters": { "name": "Yulin" },
  "cookies": ["session=abc"],
  "requestContext": {
    "http": { "method": "GET", "path": "/greet", "sourceIp": "127.0.0.1" }
  },
  "isBase64Encoded": false
}
```

Cookies arrive in their own `cookies` field rather than in `headers`, and a request body arrives on
`body` as text or, for binary content types, as base64 with `isBase64Encoded` set.

A handler can answer in either of the two shapes real Lambda accepts:

- a structured response, recognised by its `statusCode`, whose `headers`, `body`, `cookies` (sent
  as `set-cookie` headers) and `isBase64Encoded` control the HTTP response
- any other value, which becomes a `200` JSON response, as in
  `return { greeting: "hello" }`

If the handler throws, the endpoint answers `502` with an AWS-like error document. The handler's
error stays visible to the test, as the thrown error would be through `InvokeCommand`.

### Making an invocation event without a request

A test of the handler on its own, with no endpoint serving it, still has to pass it a whole event.
`lambdaFunctionUrlEventFactory` makes one. Such a test then says what the request was and leaves the
rest to the factory:

```typescript sim-lambda-function-url-event-factory
/**
 * Making a Lambda Function URL invocation event to call a handler with.
 */

import { VariantFactory } from "@kensio/part-factory";

import {
  lambdaFunctionUrlEventFactory,
  type SimLambdaFunctionUrlEvent,
  type SimLambdaFunctionUrlResult,
} from "@kensio/yulin/lambda";

function greeter(event: SimLambdaFunctionUrlEvent): SimLambdaFunctionUrlResult {
  return {
    statusCode: 200,
    headers: { "content-type": "text/plain" },
    body: `Hello ${event.queryStringParameters?.["name"] ?? "world"}`,
  };
}

const event = lambdaFunctionUrlEventFactory.make({
  rawPath: "/greet",
  rawQueryString: "name=Yulin",
});

// Hello Yulin
console.log(greeter(event).body);

// A named variation of a request is a VariantFactory around it, as with any
// other @kensio/part-factory factory.
const formPostFactory = new VariantFactory(lambdaFunctionUrlEventFactory, {
  headers: { "content-type": "application/x-www-form-urlencoded" },
  requestContext: { http: { method: "POST" } },
});

const formPost = formPostFactory.make({
  rawPath: "/subscribe",
  body: "email=someone%40yulin.test",
});

// POST /subscribe
console.log(
  `${formPost.requestContext.http.method} ${formPost.requestContext.http.path}`,
);
```

The defaults describe an anonymous `GET /` to a `NONE` auth Function URL, down to the headers AWS
stamps on a proxied request. A handler reading `host`, `x-forwarded-for` or `x-amzn-trace-id` finds
what it would find on AWS. The fields a Function URL invocation never carries (`pathParameters` and
`stageVariables`) are absent, as they are in a served event.

A real event says several things twice, and the factory computes its defaults from the overrides so
that supplying either copy sets both:

| What the request says | Where the event says it                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| the path              | `rawPath` and `requestContext.http.path`                                                          |
| the query             | `rawQueryString` and the parsed `queryStringParameters`                                           |
| the endpoint          | `requestContext.apiId`, `requestContext.domainPrefix`, `requestContext.domainName`, `host` header |
| the caller            | `requestContext.http.sourceIp` and `userAgent`, the `x-forwarded-for` and `user-agent` headers    |
| the time              | `requestContext.timeEpoch` and the Common Log Format `requestContext.time`                        |

So `make({ rawPath: "/user/status" })` is a request for `/user/status` in both places, and the
request context follows the override. Overriding both copies with different values is still allowed,
for a test that wants an event no real invocation produces.

The same events go to a handler through
[the API Gateway HTTP API](https://yulinsim.dev/services/apigatewayv2/ "Simulated API Gateway HTTP API usage docs") too, where
the route key, the stage and the path parameters are the endpoint's rather than a Function URL's
`$default`. An event for one of those is this factory with those fields overridden.

### Managing a Function URL

`GetFunctionUrlConfigCommand` reads the configuration back, `UpdateFunctionUrlConfigCommand`
changes the `AuthType`, `InvokeMode` or `Cors` while keeping the same endpoint, and
`DeleteFunctionUrlConfigCommand` removes it, after which the hostname stops resolving and returns
`404`.

A Function URL can also be put on an alias. Every one of the URL commands takes a `Qualifier` naming
the alias, and the URL it makes has a hostname of its own, reports the alias ARN as its
`FunctionArn` and runs the version the alias points at. A request to it is authorized against the
alias's own resource-based policy. Real Lambda refuses a version number or `$LATEST` as the
`Qualifier`, and so does simulated Lambda. A function has at most one URL of its own and one for each
alias. `ListFunctionUrlConfigsCommand` lists them all, and deleting an alias takes its URL with it.

A `Cors` block on an update replaces the whole block the URL was created with. An update that leaves
`Cors` out keeps the block already in place.

### Cross-origin resource sharing

A Function URL created with a `Cors` block sends the CORS headers that block describes on every
response it serves, and answers a browser preflight from the block alone.

```typescript sim-lambda-function-url-cors
/**
 * Serving a simulated Lambda Function URL configured for CORS.
 */

import {
  AddPermissionCommand,
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "rates",
    Role: "arn:aws:iam::111111111111:role/RatesRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => ({
        statusCode: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gbp: 1.27 }),
      })),
    },
  }),
);

const urlConfig = await lambda.createFunctionUrlConfig(
  new CreateFunctionUrlConfigCommand({
    FunctionName: "rates",
    AuthType: "NONE",
    Cors: {
      AllowOrigins: ["https://shop.example.com"],
      AllowMethods: ["GET", "POST"],
      AllowHeaders: ["content-type"],
      ExposeHeaders: ["x-request-id"],
      AllowCredentials: true,
      MaxAge: 600,
    },
  }),
);

// A Function URL takes both actions. The second grant covers calls through a
// Function URL only.
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "rates",
    StatementId: "FunctionURLAllowPublicAccess",
    Action: "lambda:InvokeFunctionUrl",
    Principal: "*",
    FunctionUrlAuthType: "NONE",
  }),
);
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "rates",
    StatementId: "FunctionURLInvokeAllowPublicAccess",
    Action: "lambda:InvokeFunction",
    Principal: "*",
    InvokedViaFunctionUrl: true,
  }),
);

const srv = await serveSimAws({ simAws });
const endpoint = srv.localUrl(urlConfig.FunctionUrl);

try {
  const preflight = await fetch(endpoint, {
    method: "OPTIONS",
    headers: {
      origin: "https://shop.example.com",
      "access-control-request-method": "GET",
    },
  });

  // 200 https://shop.example.com GET,POST
  console.log(
    preflight.status,
    preflight.headers.get("access-control-allow-origin"),
    preflight.headers.get("access-control-allow-methods"),
  );

  const response = await fetch(endpoint, {
    headers: { origin: "https://shop.example.com" },
  });

  // {"gbp":1.27} x-request-id
  console.log(
    await response.text(),
    response.headers.get("access-control-expose-headers"),
  );
} finally {
  await srv.close();
}
```

`AllowOrigins` decides what goes in `Access-Control-Allow-Origin`. A list holding `*` allows every
Origin. Any other list is matched against the `Origin` header the request carried, and a request
from an Origin the list does not name gets no `Access-Control-Allow-Origin` header. `AllowMethods`,
`AllowHeaders` and `ExposeHeaders` each go out as one comma-separated header, and an empty list
leaves its header off. `AllowCredentials` sends `Access-Control-Allow-Credentials: true` when it is
set. `MaxAge` sets `Access-Control-Max-Age` in seconds.

A preflight is an `OPTIONS` request carrying both `Origin` and `Access-Control-Request-Method`.
Lambda answers it from the configuration and the function never runs. Every other method reaches the
handler, and the configured headers are added to the response it returned. A handler that sends CORS
headers of its own leaves the response carrying both values, which is what real Lambda serves.
Browsers report the duplicate as an error, so keep CORS on the Function URL and leave it out of the
handler.

An `AWS_IAM` Function URL authorizes a preflight the way it authorizes any other request. A browser
cannot sign the preflight it sends, and an unsigned request to that URL is answered with `403`.

### IAM-authenticated Function URLs

A URL created with `AuthType: "AWS_IAM"` invokes the function only for a caller allowed both
`lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` on the function ARN, and answers `403`
otherwise. A caller allowed one of the two is refused. An identity policy can allow both in one
statement. A resource policy grant usually takes two statements, the second conditioned on
`lambda:InvokedViaFunctionUrl` so the grant opens the URL and leaves the Invoke API closed. CDK's
`grantInvokeUrl` writes both.

The caller comes from the request itself, through either a SigV4 signature or an `x-sim-aws-caller`
header naming a principal directly. A request that offers no caller at all is anonymous, owns no
policies, and is refused. See [callers of HTTP requests](https://yulinsim.dev/services/iam/#callers-of-http-requests) in the IAM docs for how
that resolution works and how to sign a served request.

A grant conditioned on `AWS:SourceArn` or `AWS:SourceAccount` is evaluated against what the request
says it is being made for. That is how a permission granting `cloudfront.amazonaws.com` names one
Distribution. Sim CloudFront states that itself when it reaches a Function URL Origin through an
origin access control, and a Function URL behind a Distribution runs for that Distribution and
refuses everything else. See
[origin access controls](https://yulinsim.dev/services/cloudfront/#origin-access-controls) in the CloudFront docs.

A request declaring what its body hashes to in an `x-amz-content-sha256` header is held to it,
whichever method it used. The header is checked against the bytes that arrived, and a request
declaring `UNSIGNED-PAYLOAD` is refused with `403` and `The request signature we calculated does not
match the signature you provided`, because Lambda supports no unsigned payload. A request that
declares no hash is invoked as before. That is what makes a POST through a CloudFront origin access
control need the viewer's own digest. See
[posting to a Function URL Origin](https://yulinsim.dev/services/cloudfront/#posting-to-a-function-url-origin) in the
CloudFront docs.

An `AWS_IAM` invocation carries its caller into the event as `requestContext.authorizer.iam`, the
part a handler reads. The `authorizer` block is absent for a `NONE` invocation, as it is on real
AWS, and `requestContext.accountId` carries the caller's Account, where a `NONE` invocation reports
`anonymous`. The block is
shared with simulated API Gateway HTTP APIs, whose JWT authorizers would fill a `jwt` member
instead, and `iam` is optional on the type.

The `iam` block names the caller the way real AWS does. `accessKey` is the access key the request
was signed with. `callerId` and `userId` are the unique id simulated IAM holds for the caller
(`AIDA...` for a User, `AROA...:<session>` for an assumed-role session, the Account id for the
root). `principalOrgId` is the organization the caller's Account sits in, and `null` outside one.

```typescript sim-lambda-function-url-iam-auth
/**
 * Invoking a simulated Lambda Function URL that requires IAM authentication.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import {
  type SimLambdaFunctionUrlEvent,
  makeLambdaZipFileInput,
} from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const roleArn = "arn:aws:iam::888888888888:role/Reporter";

const created = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "reporter",
    Role: "arn:aws:iam::888888888888:role/ReporterExecutionRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimLambdaFunctionUrlEvent) => ({
        statusCode: 200,
        body: `called by ${event.requestContext.authorizer?.iam?.userArn ?? "nobody"}`,
      })),
    },
  }),
);

const urlConfig = await simAws.lambda().createFunctionUrlConfig(
  new CreateFunctionUrlConfigCommand({
    FunctionName: "reporter",
    AuthType: "AWS_IAM",
  }),
);

// The Role that is allowed to call the endpoint.
await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "Reporter",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: "arn:aws:iam::888888888888:root" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "Reporter",
    PolicyName: "InvokeReporterUrl",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: ["lambda:InvokeFunctionUrl", "lambda:InvokeFunction"],
        Resource: created.FunctionArn,
      },
    }),
  }),
);

const srv = await serveSimAws({ simAws });

try {
  const url = srv.localUrl(urlConfig.FunctionUrl);

  // Unauthenticated, so anonymous, so refused.
  const refused = await fetch(url);
  console.log(refused.status); // 403

  // Named as the Role that is allowed to invoke.
  const allowed = await fetch(url, {
    headers: { "x-sim-aws-caller": roleArn },
  });

  console.log(allowed.status); // 200
  console.log(await allowed.text()); // called by arn:aws:iam::888888888888:role/Reporter
} finally {
  await srv.close();
}
```

## Resource-based policies

A function's resource-based policy is the other half of Lambda authorization. An identity policy
says what a principal may do, and a resource policy says who may act on the function. Either one is
enough to allow a call within the same Account. A principal from another Account needs both, the
grant on the function and an identity policy in its own Account allowing the action. That is how AWS
decides a cross-Account request. See
[Cross-Account requests](https://yulinsim.dev/services/iam/#cross-account-requests).

`AddPermissionCommand` grants a statement, `RemovePermissionCommand` revokes it by `StatementId`,
and `GetPolicyCommand` returns the assembled document. `AddPermission` is a shorthand. Lambda expands
its parts into one statement, and reading that statement back shows what the grant means:

```typescript sim-lambda-add-permission
/**
 * Granting another Account permission to invoke a simulated Lambda function.
 */

import {
  AddPermissionCommand,
  CreateFunctionCommand,
  GetPolicyCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "greeter",
    Role: "arn:aws:iam::888888888888:role/GreeterRole",
    Code: { ZipFile: makeLambdaZipFileInput(() => "hello") },
  }),
);

const added = await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "greeter",
    StatementId: "AllowOtherAccount",
    Action: "lambda:InvokeFunctionUrl",
    Principal: "222222222222",
    FunctionUrlAuthType: "AWS_IAM",
  }),
);

// The statement the shorthand expanded into.
console.log(added.Statement);

const policy = await simAws
  .lambda()
  .getPolicy(new GetPolicyCommand({ FunctionName: "greeter" }));

console.log(policy.Policy);
```

`Principal` takes the same shorthand real Lambda does, and is expanded the same way. A 12-digit
Account id becomes `{"AWS": "arn:aws:iam::<id>:root"}`, an ARN becomes `{"AWS": "<arn>"}`, anything
else is read as a service principal, and `*` stays `*`.

`FunctionUrlAuthType` becomes a `lambda:FunctionUrlAuthType` condition, evaluated when a Function
URL is invoked. That is what a Function URL grant conditions on in practice. A permission granted
for `AWS_IAM` leaves a URL later switched to `NONE` closed.

`SourceArn` becomes an `ArnLike` condition on `AWS:SourceArn`, and `SourceAccount` a `StringEquals`
condition on `AWS:SourceAccount`. Both are evaluated when another simulated service invokes the
function on a resource's behalf, and every simulated service that does so supplies them. That covers
a simulated API Gateway HTTP API invoking it through a Lambda proxy integration or as a `REQUEST`
authorizer, a simulated S3 Bucket delivering an event notification, a simulated SNS topic delivering
a message, a simulated Cognito user pool running a Lambda trigger, and an EventBridge or ELBv2
target. The source ARN is what that service is invoking the function for, and the source Account is
that service's resource's own. See
[Granting the API permission to invoke the function](https://yulinsim.dev/services/apigatewayv2/#granting-the-api-permission-to-invoke-the-function)
and [Lambda triggers](https://yulinsim.dev/services/cognito/#lambda-triggers). A served Function URL request carries a
source ARN when it says what it is being made for, which is how a CloudFront origin access control
reaches one. A direct `Invoke` and an SQS event source mapping supply no value for either, and a
statement carrying one matches no request of theirs.

`PrincipalOrgID` becomes a `StringEquals` condition on `aws:PrincipalOrgID`. Simulated IAM supplies
that key for a caller whose Account is in `simAws.organizations()`, so a grant to `*` restricted to
the organization admits its Accounts and no others. The organization's id is
`simAws.organizations().organizationId()`.

`InvokedViaFunctionUrl` becomes a `Bool` condition on `lambda:InvokedViaFunctionUrl`. A Function URL
request supplies it as true, and `Invoke` supplies nothing, so a `lambda:InvokeFunction` grant
carrying it covers the URL and not the Invoke API. `EventSourceToken` becomes a `StringEquals`
condition on `lambda:EventSourceToken`, the way a grant to an Alexa skill is written. No simulated
service invokes a function as Alexa, so nothing supplies that one.

All three commands take a `Qualifier` naming a published version or an alias, and each qualified
resource holds its own policy. See
[Versions and aliases](#versions-and-aliases) for what a grant on one covers.

A function with no grant on it has no policy at all. `GetPolicy` reports that as a
`ResourceNotFoundException`, and never as an empty document. Granting a `StatementId` that is
already in use is a `ResourceConflictException`, and removing one that was never granted is a
`ResourceNotFoundException`, as on AWS.

### Permissions in templates

`AWS::Lambda::Permission` creates the same permission from a CloudFormation template, which matters
because CDK emits one for every `grantInvoke` and `grantInvokeUrl` to a principal outside the
stack's own Account. The Resource has no `StatementId` property. CloudFormation names the statement
after the logical ID, and so does this.

```json
{
  "AllowOtherAccount": {
    "Type": "AWS::Lambda::Permission",
    "Properties": {
      "FunctionName": { "Ref": "GreeterFunction" },
      "Action": "lambda:InvokeFunctionUrl",
      "Principal": "222222222222",
      "FunctionUrlAuthType": "AWS_IAM"
    }
  },
  "AllowOtherAccountInvoke": {
    "Type": "AWS::Lambda::Permission",
    "Properties": {
      "FunctionName": { "Ref": "GreeterFunction" },
      "Action": "lambda:InvokeFunction",
      "Principal": "222222222222",
      "InvokedViaFunctionUrl": true
    }
  }
}
```

A grant of a Function URL takes both Resources, since a URL request needs both actions.

`FunctionName` accepts either a `Ref` to the function, giving its name, or an `Fn::GetAtt` on it,
giving the ARN. A synthesized CDK app deploys either way with no special casing.

A `FunctionName` carrying a version number or an alias name grants on that qualified resource, and
the statement's `Resource` is the qualified ARN. This is how CDK writes `grantInvoke` on a
`lambda.Alias`, and a grant made that way admits a call through the alias while `$LATEST` keeps a
policy of its own. See [versions and aliases](#versions-and-aliases).

## Environment variables

A function can declare its own environment variables with `Environment.Variables`, as on real
Lambda. While the function runs, its code reads those variables from `process.env`, alongside the
AWS-provided runtime variables (`AWS_REGION`, `AWS_LAMBDA_FUNCTION_NAME`, and the rest). Those
include placeholder execution role credentials in `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and
`AWS_SESSION_TOKEN`, where an AWS SDK in the function code finds credentials, as it does on real
Lambda. Their values authorize nothing. A call from function code is attributed to the execution
Role because the invocation is running as it.

```typescript sim-lambda-environment-variables
/**
 * Giving a simulated Lambda function its own environment variables, read by
 * a real in-process handler function.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "greeter",
    Role: "arn:aws:iam::111111111111:role/GreeterRole",
    Environment: {
      Variables: { GREETING: "Hello", TABLE_NAME: "widgets" },
    },
    Code: {
      ZipFile: makeLambdaZipFileInput((event: { name: string }) => ({
        // Read inside the handler, so this sees the function's own
        // variables rather than the ones the test process happens to have.
        message: `${process.env["GREETING"] ?? "Hi"} ${event.name}`,
        tableName: process.env["TABLE_NAME"],
        region: process.env["AWS_REGION"],
      })),
    },
  }),
);

const invokeOutput = await lambda.invoke(
  new InvokeCommand({
    FunctionName: "greeter",
    Payload: JSON.stringify({ name: "Yulin" }),
  }),
);

if (invokeOutput.Payload === undefined) throw new Error("No invoke Payload");
// {"message":"Hello Yulin","tableName":"widgets","region":"eu-west-2"}
console.log(Buffer.from(invokeOutput.Payload).toString());
```

A function that declares variables gets only those and the AWS-provided ones. Variables that happen
to be set in the process running your tests stay invisible to it, and a function cannot accidentally
pass because your shell or CI environment had the right variable set. Two functions declaring the
same variable name with different values each see their own, including when their invocations
overlap.

The same applies to zip-packaged code in the vm runtime and to functions deployed from an
`AWS::Lambda::Function` template with an `Environment` property, including ones backed by an
[executable binding](#executable-bindings).

A function backed by a real in-process handler and declaring no variables at all is the exception.
It keeps reading the test process's environment, with the AWS-provided variables laid over it, since
that is where such a handler's configuration comes from when nothing declares it. Declaring the
variables on the function keeps the test explicit about where they came from. Zip-packaged code in
the vm runtime gets the function's own variables either way, and never the test process's.

One group of host variables is masked whatever the function declares. `AWS_PROFILE`,
`AWS_DEFAULT_PROFILE`, `AWS_CONFIG_FILE`, `AWS_SHARED_CREDENTIALS_FILE`,
`AWS_WEB_IDENTITY_TOKEN_FILE`, `AWS_ROLE_ARN`, `AWS_ROLE_SESSION_NAME` and the
`AWS_CONTAINER_CREDENTIALS_*` and `AWS_CONTAINER_AUTHORIZATION_*` names go unset for the length of
an invocation. Each of them points an AWS SDK at credentials held by whoever started the test
process, and a client built in a handler follows one straight out of the simulation. `AWS_PROFILE`
does that even with the placeholder credentials above in place, because the Node.js credential
provider chain skips its environment-variable provider whenever a profile is named. Masking them
keeps a test independent of the machine running it, and real Lambda sets none of them anyway.

This is also how a function reaches something outside the simulation, such as a Redis or a
Postgres. See [non-AWS dependencies](https://yulinsim.dev/non-aws-dependencies/).

Variable names are validated as on real AWS. A name must match the Lambda name pattern
`[a-zA-Z]([a-zA-Z0-9_])+`, meaning it starts with a letter, is at least two characters, and otherwise
holds letters, digits and underscores. A name breaking that pattern is rejected with
`ValidationException`. The names Lambda reserves for the runtime (`AWS_REGION`,
`AWS_LAMBDA_FUNCTION_NAME`, `LAMBDA_TASK_ROOT` and so on) cannot be declared, and are rejected with
`InvalidParameterValueException`. As on AWS, the pattern is checked first, and a reserved name that
also breaks it, such as `_HANDLER`, is reported as the constraint violation.

### Read environment variables inside the handler

A function backed by a real in-process handler behaves differently here. That handler is an ordinary
function in your test process rather than code loaded into a sandbox. It only gets the function's
own `process.env` while it is actually running.

That means a variable read at module scope is read too early:

```typescript
// Evaluated when your test file imports this module, before any invocation,
// so it sees the test process's environment, not the function's.
const TABLE_NAME = process.env.TABLE_NAME;

export const handler = async () => {
  // Read during the invocation, so this sees the function's own value.
  return { tableName: process.env.TABLE_NAME };
};
```

Moving the read inside the handler fixes it, and so does
[importing the handler module at cold start](#import-the-handler-module-at-cold-start). Zip code in
the vm runtime is unaffected, because it is imported at cold start, during an invocation.

This rarely comes up, because test suites commonly export the same variables they configure their
functions with, and then a module-scope read gets the right value anyway. Sim Lambda warns on the
console in the two situations where the difference changes what your code sees:

- a declared variable whose name the host process also sets, with a different value
- two simulated functions declaring the same variable name with different values

Either one is reported only once code has read that name from `process.env` with no invocation
running. Yulin records those reads from the moment it is imported. A read made earlier is invisible
to it (a handler module imported ahead of Yulin, or a setup file that loads first), and so is a copy
of the whole environment such as `{ ...process.env }`. Neither produces a warning. A handler that
reads its variables inside the handler function produces none either.

### Import the handler module at cold start

Where moving the reads is impractical, give the function the handler module in place of the
handler. `lambdaHandlerModule` takes a function that imports the module, and the name of the export
to run (`handler` unless given).

```typescript
import {
  lambdaHandlerModule,
  makeLambdaZipFileInput,
} from "@kensio/yulin/lambda";

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(
        lambdaHandlerModule(() => import("../src/orders.js")),
      ),
    },
    Environment: { Variables: { TABLE_NAME: "orders" } },
  }),
);
```

The function imports the module during its first invocation, with its own environment variables and
the simulation's clock in place. Module-scope code then reads what it reads on real Lambda, where it
runs as the function initializes. The import costs nothing against the invocation's deadline, and
the module stays loaded for later invocations. An import that throws fails the invocation with
`Runtime.ImportModuleError`, and the next invocation calls the loader again. Node.js keeps the error
from an ES module whose top-level code threw, so importing that module again fails the same way. Real
Lambda starts a fresh environment, where the module runs again. A module lacking the export fails
with `Runtime.HandlerNotFound`.

A handler module works wherever a handler does. It can go to `makeLambdaZipFileInput`, be the
`handler` of a [CloudFormation binding](#executable-bindings), or be registered as a container image
in simulated ECR.

Node.js evaluates a module once per process (Vitest, once per test file). A module the test file has
already imported, or one another function imported first, ran its module scope at that earlier
import, with whatever environment and time were in place then. Import the module through the loader
alone.

## The time inside a handler

A function runs on its simulation's clock, and so does the function code. `Date.now()` and
`new Date()` inside a handler report simulated time. Freezing the clock gives an invocation a
constant `Date.now()`, and advancing it changes what the next invocation reads.
`context.getRemainingTimeInMillis()` counts down against the same clock. A frozen clock leaves a
handler with a constant budget, where it would otherwise drain in real time.

Zip code gets this from its own vm sandbox. A real in-process handler gets it from a substituted
global `Date` that reports the invocation's clock while an invocation is running and the host clock
otherwise. A time read at module scope is therefore read too early, exactly as it is for environment
variables, unless the function
[imports its handler module at cold start](#import-the-handler-module-at-cold-start). See [simulated time](https://yulinsim.dev/time/) for the whole picture, including where real
AWS puts the time on the event.

## Timers and the invocation deadline

A handler's `setTimeout`, `clearTimeout`, `setInterval` and `clearInterval` measure their delays on
the simulation's clock. A handler that sleeps wakes when a test advances time past its delay, and a
frozen clock holds it asleep for as long as the test wants. The timers belong to one invocation. Two
simulations running at once each keep their own, and code outside an invocation keeps the host
timers it already had.

The same holds for timers a handler imports. `setTimeout`, `clearTimeout`, `setInterval` and
`clearInterval` from `node:timers`, `setTimeout` and `scheduler.wait` from `node:timers/promises`,
and `util.promisify(setTimeout)` all wait on the simulation's clock, in an in-process handler and in
zip code alike. An abort signal passed to a promise timer cancels it as it does on Node.js.

A sleeping handler is released by the clock. A test asks for the invocation and moves time before
waiting on the answer.

```typescript sim-lambda-handler-timers
/**
 * A simulated Lambda handler sleeping on the simulation's clock.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "batcher",
    Role: "arn:aws:iam::111111111111:role/BatcherRole",
    Timeout: 60,
    Code: {
      ZipFile: makeLambdaZipFileInput(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 30_000);
        });

        return "batched";
      }),
    },
  }),
);

// Asked for and left running, because the handler is waiting on the clock.
const invocation = lambda.invoke(
  new InvokeCommand({ FunctionName: "batcher" }),
);

await simAws.clock().advanceBy({ seconds: 30 });

const output = await invocation;
if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());
```

An interval runs once for each period an advance covers. Advancing eleven seconds past a two second
interval runs it five times. A delay of zero, or none at all, is due at the instant it was asked
for, and a handler yielding with `setTimeout(resolve, 0)` gets going again without the clock moving.

Where the clock is left running, the delay passes in real time and nothing has to move it.
`simAws.backgroundTasksComplete()` waits for a handler sleeping on a clock that is moving. An S3
event notification, a stream record or an asynchronous invocation whose handler uses a timer has
finished by the time the drain returns, and the function's `Timeout` bounds how long that wait can
last.

Two things leave a clock standing still. `freeze()`, `advanceBy(...)` and `setTo(...)` all leave it
frozen, and a `SimAws` built on a `SimFixedClock` reports one instant however long the host runs.
Under either the drain comes back while the handler sleeps, and moving the clock is what releases
it.

The function's `Timeout` is a deadline on the same clock. Where it arrives before the handler
answers, the invocation ends in the error the real runtime reports.

```typescript sim-lambda-invocation-timeout
/**
 * A simulated Lambda invocation running out of the time its Timeout allows.
 */

import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "slowcoach",
    Role: "arn:aws:iam::111111111111:role/SlowcoachRole",
    Timeout: 3,
    Code: {
      ZipFile: makeLambdaZipFileInput(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 60_000);
        });

        return "too late";
      }),
    },
  }),
);

const invocation = lambda.invoke(
  new InvokeCommand({ FunctionName: "slowcoach" }),
);

await simAws.clock().advanceBy({ seconds: 10 });

const output = await invocation;
if (output.Payload === undefined) throw new Error("No invoke Payload");

// Unhandled
console.log(output.FunctionError);

const failure = JSON.parse(Buffer.from(output.Payload).toString()) as {
  errorType: string;
  errorMessage: string;
};

// Sandbox.Timedout
console.log(failure.errorType);
// <deadline instant> <request id> Task timed out after 3.00 seconds
console.log(failure.errorMessage);
```

The log group gets the `ERROR Invoke Error` line the runtime writes, and `AWS/Lambda` counts an
`Errors` datapoint beside the `Invocations`. A handler that answers after its deadline reaches
nobody, and the timers it left running are given up with the rest of the invocation.

For an `Event` invocation a timeout is a failed attempt. It goes to the same
[retries and destinations](#asynchronous-retries-and-destinations) an attempt that threw goes to.

A frozen clock never reaches the deadline. A handler under one runs for as long as the host process
lets it, and `context.getRemainingTimeInMillis()` reports the same budget throughout.

## What an invocation counts in CloudWatch

Every invocation publishes `Invocations` and a `Duration` into `AWS/Lambda`, dimensioned by
`FunctionName`. One whose handler threw publishes an `Errors` beside them. Real Lambda counts a
failed invocation under both, so an alarm reading one against the other gets a failure rate.

Nothing has to be turned on for it, and the execution Role needs no permission, which is how real
Lambda behaves. An alarm on `AWS/Lambda` `Errors` can therefore be driven to a state change by
invoking a function that fails, rather than by publishing a datapoint by hand. `PutMetricData` still
refuses the `AWS/Lambda` namespace, exactly as an account does. See the
[CloudWatch docs](../cloudwatch/README.md) for an alarm reading these.

`Duration` is measured on the simulation's clock. A handler that moves the clock reports the time it
moved, and one that returns without touching it reports nothing spent.

A stream event source mapping publishes `IteratorAge` as well, in milliseconds, once a batch of
DynamoDB Streams or Kinesis records has been handled. It is the distance between the newest record
in the batch and the moment the batch finished, measured on the simulation's clock. A test that lets
records age before anything reads them gets back the interval it let pass. A batch whose handler
threw is counted too, because the retry leaves the function further behind rather than caught up. A
queue mapping publishes none of it, and neither does a direct invocation.

`Throttles` counts an invocation a reserved concurrency limit turned away. `ConcurrentExecutions` is
absent.

A function built outside a `SimAws` instance has no simulated CloudWatch to publish into. It runs and
counts nothing.

## CloudFormation functions

Sim CloudFormation can create Lambda functions from `AWS::Lambda::Function`, typically alongside a
same-stack `AWS::IAM::Role` referenced as the execution role. Inline `ZipFile` template source is
packaged and run in the vm runtime, exactly as if it had been zipped and passed to
`CreateFunctionCommand`.

```typescript sim-lambda-cloudformation-function
/**
 * Creating an invokable Lambda function through simulated CloudFormation.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "greeter-stack",
  template: {
    Resources: {
      GreeterRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          RoleName: "GreeterRole",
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
      GreeterFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "greeter",
          Role: {
            "Fn::GetAtt": ["GreeterRole", "Arn"],
          },
          Handler: "index.handler",
          Runtime: "nodejs20.x",
          Code: {
            ZipFile:
              "exports.handler = async (event) => 'Hello ' + event.name;",
          },
        },
      },
    },
    Outputs: {
      FunctionName: {
        Value: {
          Ref: "GreeterFunction",
        },
      },
      FunctionArn: {
        Value: {
          "Fn::GetAtt": ["GreeterFunction", "Arn"],
        },
      },
    },
  },
});
await stack.waitForDeployComplete();

console.log(stack.output("FunctionName"));
console.log(stack.output("FunctionArn"));

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "greeter",
    Payload: JSON.stringify({ name: "Yulin" }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());

await simAws.backgroundTasksComplete();
```

For `AWS::Lambda::Function`, `Ref` returns the function name and `Fn::GetAtt` supports `Arn`.

Supported function properties:

- `FunctionName` (a function with none is named after the stack and the logical ID)
- `Role` (typically a `Ref`/`Fn::GetAtt` to a same-stack `AWS::IAM::Role`, both resolving to the
  role's ARN)
- `Code` (inline `ZipFile` source string, or `S3Bucket`, `S3Key` and an optional `S3ObjectVersion`
  fetched from same-scope sim S3)
- `Architectures`, `EphemeralStorage`, `LoggingConfig`, `RecursiveLoop` and `TracingConfig`
- `Handler`
- `Runtime`
- `Description`
- `Timeout`
- `MemorySize`
- `Environment`
- `DeadLetterConfig`, whose `TargetArn` names a queue or a topic. See
  [retries and destinations in templates](#retries-and-destinations-in-templates)
- `Layers`, for the layer of the AWS
  [Parameters and Secrets extension](https://yulinsim.dev/services/ssm/#reading-a-parameter-through-the-parameters-and-secrets-extension).
  Any other layer is left off and `Layers` is recorded as below

Any other property, such as `VpcConfig`, is left off the function and recorded on the stack's
`ignoredProperties`. The function deploys without it.

A function with no `FunctionName` is named from the stack name, the logical ID and a tail derived
from both. A `RatesFunction` in `orders-stack` becomes `orders-stack-RatesFunction-` and twelve more
characters, where real CloudFormation ends the name in twelve random ones. The name is trimmed to
the 64 characters a function name allows, and [the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
cover how the stack name and the logical ID share what is left.

Code in a missing bucket fails the deploy AWS-style with a `NoSuchBucket` diagnostic.

### CDK asset code

`lambda.Code.fromAsset(...)` and the constructs built on it stage function code in the CDK cloud
assembly, and synthesize a `Code.S3Bucket`/`S3Key` pointing at the CDK bootstrap staging bucket.
Deploying a synthesized template file with `deployTemplateFile` publishes the cloud assembly's
assets into that bucket in sim S3 before creating any resource, mirroring the way a real
`cdk deploy` runs `cdk-assets` before CloudFormation. Asset-bundled functions then resolve their
code through the ordinary sim S3 fetch and run their real handler modules.

Both shapes of staged asset are published. A handler directory is zipped on the way into sim S3,
as `cdk-assets` zips it on the way to a real bucket. An asset that is already an archive, such as
`Code.fromAsset("handler.zip")` or a bundler's archived output, is published as it stands.

Asset code runs under the same rules as any other sim Lambda code. Modules are evaluated as
CommonJS in a vm, so everything the handler imports has to be in the asset, and only Node.js
runtimes are simulated.

Two cases are skipped with a diagnostic, and the stack deploys around them:

- A function declaring a non-Node.js `Runtime`, such as the Python provider function CDK
  synthesizes for `BucketDeployment`. Sim CloudFormation simulates that custom resource directly,
  so its provider never needs to run. Bind a real in-process handler to simulate a function whose
  runtime Yulin cannot run.
- A CDK-shaped template deployed without its cloud assembly, such as a template object passed
  inline to `deployTemplate`, where there is no asset to publish and no staging bucket.

### Container image functions

A function with `PackageType: Image` names a container image instead of code, as CDK's
`DockerImageFunction` and `lambda.DockerImageCode` synthesize it. Yulin never reads an image, and
has nothing to run. The Resource is skipped with a diagnostic naming the image, and the rest of the
stack deploys.

There are two ways to give that function a real in-process handler to run instead, and they suit
different shapes of test:

- Bind one to the function for this deploy, the same mechanism as
  [executable bindings](#executable-bindings) and shown below.
- Register one as the image in a
  [simulated ECR repository](https://yulinsim.dev/services/ecr/ "Simulated ECR usage docs"). That is a standing statement about
  what the image is, made once and good for every stack that runs it, and for a function created
  directly through `CreateFunction`.

Either way the handler replaces the image, and the function is created and invoked like any other. A
binding is looked at first, because it is about one deploy where a repository is about the image
everywhere.

```typescript sim-lambda-container-image-function
/**
 * Simulating a container image Lambda function with a bound handler.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";

const imageFunctionTemplate = {
  Resources: {
    OrdersFunction: {
      Type: "AWS::Lambda::Function",
      Properties: {
        FunctionName: "orders",
        Role: "arn:aws:iam::111111111111:role/OrdersRole",
        PackageType: "Image",
        Code: {
          ImageUri:
            "111111111111.dkr.ecr.eu-west-2.amazonaws.com/orders:latest",
        },
      },
    },
  },
};

// Without a binding, the function is skipped and the stack still deploys.
const skippedSimAws = new SimAws();

const skippedStack = await skippedSimAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: imageFunctionTemplate,
});

console.log(skippedStack.getResource("OrdersFunction")?.skippedReason);

await skippedSimAws.backgroundTasksComplete();

// With a binding, the handler replaces the image and the function runs.
const simAws = new SimAws();

await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: imageFunctionTemplate,
  bindings: [
    {
      logicalId: "OrdersFunction",
      handler: (event: { orderId: string }): string =>
        `Processed ${event.orderId}`,
    },
  ],
});

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "orders",
    Payload: JSON.stringify({ orderId: "order-1" }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());

await simAws.backgroundTasksComplete();
```

A function declaring `Code.ImageUri` without `PackageType` is treated the same way. `ImageConfig`
is ignored, because `Command`, `EntryPoint` and `WorkingDirectory` have no meaning for a handler
running in this process.

A binding can also name the image repository instead of the function, which covers every function
running that image without repeating the binding per stack. See
[binding by container image repository](#binding-by-container-image-repository).

The skip reason says what was looked for. An image whose repository no simulated ECR holds is
reported apart from one whose repository holds no image, since those send you to different places.
The first is a repository name disagreeing with the template, and the second a handler that was
never registered.

## Function URLs in templates

`AWS::Lambda::Url` creates a Function URL for a deployed function, and CDK's
`Function.addFunctionUrl(...)` emits one. `TargetFunctionArn` accepts either an `Fn::GetAtt` ARN or a
`Ref` to the function, and `Fn::GetAtt` on the URL exposes `FunctionUrl` and `FunctionArn`.
`Qualifier`, or a `TargetFunctionArn` naming an alias, puts the URL on that alias. CDK writes that
for `Alias.addFunctionUrl(...)`.

```typescript sim-lambda-cloudformation-function-url
/**
 * Deploying a simulated Lambda Function URL from a CloudFormation template.
 */

import { SimAws } from "@kensio/yulin";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "greeter-stack",
  template: {
    Resources: {
      GreeterRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          RoleName: "GreeterRole",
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
      GreeterFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "greeter",
          Role: { "Fn::GetAtt": ["GreeterRole", "Arn"] },
          Handler: "index.handler",
          Runtime: "nodejs22.x",
          Code: {
            ZipFile:
              "exports.handler = async (event) => " +
              "({ statusCode: 200, body: 'Hello ' + event.rawPath });",
          },
        },
      },
      GreeterUrl: {
        Type: "AWS::Lambda::Url",
        Properties: {
          TargetFunctionArn: { "Fn::GetAtt": ["GreeterFunction", "Arn"] },
          AuthType: "NONE",
        },
      },
      // The two grants a NONE URL needs before it serves anyone.
      GreeterUrlPublicPermission: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          FunctionName: { Ref: "GreeterFunction" },
          Action: "lambda:InvokeFunctionUrl",
          Principal: "*",
          FunctionUrlAuthType: "NONE",
        },
      },
      GreeterUrlInvokePermission: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          FunctionName: { Ref: "GreeterFunction" },
          Action: "lambda:InvokeFunction",
          Principal: "*",
          InvokedViaFunctionUrl: true,
        },
      },
    },
    Outputs: {
      GreeterFunctionUrl: {
        Value: { "Fn::GetAtt": ["GreeterUrl", "FunctionUrl"] },
      },
    },
  },
});
await stack.waitForDeployComplete();

const functionUrl = stack.output("GreeterFunctionUrl");
const srv = await serveSimAws({ simAws });

try {
  const response = await fetch(srv.localUrl(`${functionUrl}hello`));

  console.log(await response.text());
} finally {
  await srv.close();
}
```

CDK templates work the same way. Synth the app, deploy the template file, and read
`functionUrl.url` from the stack outputs. CDK pairs a public Function URL with two
`AWS::Lambda::Permission` Resources granting `*` each action, which deploy alongside it as
[permissions in templates](#permissions-in-templates) covers.

## Versions and aliases in templates

`AWS::Lambda::Version` publishes a version of the function its `FunctionName` names, and
`AWS::Lambda::Alias` gives one of those versions a name. CDK emits both for `fn.currentVersion` and
`new lambda.Alias(...)`, and the integrations in such an app point at the alias.

`FunctionName` accepts either a `Ref` to the function, giving its name, or an `Fn::GetAtt` on it,
giving the ARN. `Ref` on the version resolves to the qualified function ARN
(`arn:aws:lambda:us-east-1:888888888888:function:greeter:1`) and `Fn::GetAtt` `Version` to the
number on the end of it. An alias's `FunctionVersion` is usually written from that number. `Ref` on
the alias resolves to the alias ARN. `Fn::GetAtt` also supports `FunctionArn` on a version and
`AliasArn` on an alias.

```typescript sim-lambda-cloudformation-alias
/**
 * Deploying a Lambda version and an alias on it from a CloudFormation
 * template, and invoking the function through the alias.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "greeter-stack",
  template: {
    Resources: {
      GreeterFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "greeter",
          Role: "arn:aws:iam::111111111111:role/GreeterRole",
          Handler: "index.handler",
          Runtime: "nodejs22.x",
          Code: {
            ZipFile:
              "exports.handler = async (event, context) => " +
              "context.functionVersion;",
          },
        },
      },
      GreeterVersion: {
        Type: "AWS::Lambda::Version",
        Properties: {
          FunctionName: { Ref: "GreeterFunction" },
        },
      },
      GreeterAlias: {
        Type: "AWS::Lambda::Alias",
        Properties: {
          FunctionName: { Ref: "GreeterFunction" },
          Name: "live",
          FunctionVersion: { "Fn::GetAtt": ["GreeterVersion", "Version"] },
        },
      },
    },
    Outputs: {
      GreeterAliasArn: { Value: { Ref: "GreeterAlias" } },
    },
  },
});
await stack.waitForDeployComplete();

console.log(stack.output("GreeterAliasArn"));

const invoked = await simAws
  .lambda()
  .invoke(new InvokeCommand({ FunctionName: "greeter", Qualifier: "live" }));

console.log(invoked.ExecutedVersion);

await simAws.backgroundTasksComplete();
```

Supported `AWS::Lambda::Version` properties:

- `FunctionName`
- `Description`, which describes the published version and leaves the function's own description
  alone

Supported `AWS::Lambda::Alias` properties:

- `FunctionName`
- `Name`
- `FunctionVersion`
- `Description`
- `RoutingConfig`, with one `AdditionalVersionWeights` entry. A malformed one (a second entry, the
  alias's own version, or a weight outside `0` to `1`) is recorded among the Stack's ignored properties, and the alias sends
  everything to its `FunctionVersion`. An entry naming a version that is absent, or one with a
  different role or dead-letter target, fails the alias as it does on AWS

An `AWS::Lambda::Permission` naming a version or an alias grants on it. See
[permissions in templates](#permissions-in-templates).

Deleting the Stack deletes the alias. Lambda has no operation that deletes one published version.
The version Resource has nothing of its own to do on teardown, and the version it published goes
when the function does.

## Retries and destinations in templates

`AWS::Lambda::EventInvokeConfig` writes the event invoke config of the function, version or alias
its `FunctionName` and `Qualifier` name. CDK emits one for `onFailure`, `onSuccess`, `retryAttempts`
and `maxEventAge` on a function. `DeadLetterConfig` on `AWS::Lambda::Function` is what CDK's
`deadLetterQueue` emits, and it sets the same dead-letter target `CreateFunction` takes.

A SAM `AWS::Serverless::Function` states the same two with `EventInvokeConfig` and `DeadLetterQueue`. They expand to an `AWS::Lambda::EventInvokeConfig` on `$LATEST` and a `DeadLetterConfig`, as SAM expands them. The execution role SAM generates is given the permission to send to each target. A destination naming only a `Type` of `SQS` or `SNS` gets a queue or topic created for it, named after the function (`<LogicalId>EventInvokeConfigOnFailureQueue`, for example). So does a `Destination` written as an `Fn::If` with `AWS::NoValue` on one branch. The queue or topic is created under the condition that picks that branch, and the destination is the created one or the stated one as the condition decides. SAM adds the conditions this needs to the template (a `Fn::Not`, and a `Fn::And` with the function's own `Condition`), and so does the simulator.

```typescript sim-lambda-cloudformation-event-invoke-config
/**
 * Deploying a Lambda failure destination and a dead-letter queue from a
 * CloudFormation template.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";
import { ReceiveMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import type { SimLambdaDestinationRecord } from "@kensio/yulin/lambda";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: {
    Resources: {
      OrderFailures: {
        Type: "AWS::SQS::Queue",
        Properties: { QueueName: "order-failures" },
      },
      OrderDeadLetters: {
        Type: "AWS::SQS::Queue",
        Properties: { QueueName: "orders-dlq" },
      },
      OrdersRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          RoleName: "OrdersRole",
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
          Policies: [
            {
              PolicyName: "SendFailedOrders",
              PolicyDocument: {
                Version: "2012-10-17",
                Statement: [
                  {
                    Effect: "Allow",
                    Action: "sqs:SendMessage",
                    Resource: [
                      { "Fn::GetAtt": ["OrderFailures", "Arn"] },
                      { "Fn::GetAtt": ["OrderDeadLetters", "Arn"] },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
      OrdersFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "orders",
          Role: { "Fn::GetAtt": ["OrdersRole", "Arn"] },
          Handler: "index.handler",
          Runtime: "nodejs22.x",
          Code: {
            ZipFile:
              "exports.handler = async () => { throw new Error('failed'); };",
          },
          DeadLetterConfig: {
            TargetArn: { "Fn::GetAtt": ["OrderDeadLetters", "Arn"] },
          },
        },
      },
      OrdersInvokeConfig: {
        Type: "AWS::Lambda::EventInvokeConfig",
        Properties: {
          FunctionName: { Ref: "OrdersFunction" },
          Qualifier: "$LATEST",
          MaximumRetryAttempts: 0,
          DestinationConfig: {
            OnFailure: {
              Destination: { "Fn::GetAtt": ["OrderFailures", "Arn"] },
            },
          },
        },
      },
    },
    Outputs: {
      FailuresQueueUrl: {
        Value: { "Fn::GetAtt": ["OrderFailures", "QueueUrl"] },
      },
    },
  },
});
await stack.waitForDeployComplete();

await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "orders",
    InvocationType: "Event",
    Payload: JSON.stringify({ id: 7 }),
  }),
);
await simAws.backgroundTasksComplete();

const received = await simAws
  .sqs()
  .receiveMessage(
    new ReceiveMessageCommand({ QueueUrl: stack.output("FailuresQueueUrl") }),
  );
const record = JSON.parse(
  String(received.Messages?.[0]?.Body),
) as SimLambdaDestinationRecord;

console.log(record.requestContext.condition);
console.log(record.requestPayload);
```

Supported `AWS::Lambda::EventInvokeConfig` properties:

- `FunctionName`, as a `Ref` to the function giving its name or an `Fn::GetAtt` on it giving the ARN
- `Qualifier`, naming a published version or an alias. `$LATEST` addresses the function itself
- `MaximumRetryAttempts`
- `MaximumEventAgeInSeconds`
- `DestinationConfig`, holding `OnSuccess` and `OnFailure`

A destination and a `DeadLetterConfig.TargetArn` name a queue or a topic by `Fn::GetAtt` on its ARN
or by `Ref`. `Ref` on an `AWS::SQS::Queue` resolves to the queue URL, and both forms reach the same
queue.

Where a destination names something simulated Lambda has nowhere to send to, such as a service
outside the template or a Resource the deployment skipped, the Resource is deployed without that
destination and the omission is recorded in `stack.ignoredProperties` under the property that named
it. The function still deploys, and a stack keeps the destination it can reach when the other end
names one it cannot. Refusing a whole stack over one destination would leave a test with nothing to
run.

Deleting the Stack takes the config off the function, ahead of the function itself.

## Executable bindings

Deploy-time `bindings` let a template function be backed by a real in-process handler instead of its
template code. They are the CloudFormation counterpart of `makeLambdaZipFileInput(...)`. The bound
handler runs with the same execution-role attribution as template code, can close over test state,
and can be stepped through in a debugger.

```typescript sim-lambda-cloudformation-bindings
/**
 * Binding a real in-process handler to a CloudFormation Lambda function.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const observedEvents: unknown[] = [];

await simAws.cloudFormation().deployTemplate({
  stackName: "bound-greeter-stack",
  template: {
    Resources: {
      GreeterFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "bound-greeter",
          Role: "arn:aws:iam::111111111111:role/BoundGreeterRole",
        },
      },
    },
  },
  bindings: [
    {
      logicalId: "GreeterFunction",
      handler: (event: { name: string }): string => {
        observedEvents.push(event);
        return `Hello ${event.name} from the bound handler`;
      },
    },
  ],
});

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "bound-greeter",
    Payload: JSON.stringify({ name: "Yulin" }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());
console.log(observedEvents.length);

await simAws.backgroundTasksComplete();
```

A binding can target the function by `logicalId` (which also matches a CDK construct ID from
`aws:cdk:path` metadata), by `functionName`, by `arn`, by full `cdkPath`, or by `imageRepository`
for a function packaged as a container image. A bound function may omit template `Code` and
`Handler` entirely, and unbound functions in the same template keep their template code on the vm
path. A binding's `handler` can also be a handler module made with `lambdaHandlerModule`, which the
function [imports at cold start](#import-the-handler-module-at-cold-start). A binding that resolves to no template resource fails the deploy with the unmatched target
named for diagnosis. Where two bindings could both back the same function, the one listed first is
the one that backs it.

### Invoking a function bound by construct ID

A CDK function usually leaves `FunctionName` out of the template, and sim Lambda creates it under
the synthesized logical ID. `stack.getResource` takes the construct ID the binding named. The
Resource it answers with carries that logical ID, and it is the name to invoke. The hash CDK
generated stays out of the test.

```typescript sim-lambda-construct-id-invoke
/**
 * Invoking a Lambda function bound by its CDK construct ID.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "uploads-stack",
  template: {
    Resources: {
      UploadFunction8A7B6C5D: {
        Type: "AWS::Lambda::Function",
        Metadata: {
          "aws:cdk:path": "UploadsStack/UploadFunction/Resource",
        },
        Properties: {
          Role: "arn:aws:iam::111111111111:role/UploadFunctionRole",
        },
      },
    },
  },
  bindings: [
    {
      logicalId: "UploadFunction",
      handler: (event: { key: string }): string => `stored ${event.key}`,
    },
  ],
});

const upload = stack.getResource("UploadFunction");
if (upload === undefined) throw new Error("No UploadFunction Resource");

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: upload.logicalId,
    Payload: JSON.stringify({ key: "receipt.pdf" }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());
// "stored receipt.pdf"

await simAws.backgroundTasksComplete();
```

A function with a `FunctionName` in the template is invoked by that name. The caller wrote it and
already holds it.

### Binding by container image repository

`imageRepository` matches any function whose resolved `Code.ImageUri` names that repository. One
binding covers every function running that image, in every stack deployed from the same `SimAws`.
A logical ID belongs to one construct tree.

The image tag is ignored on both sides of the match. No tag is stable enough to write into a test.
A CDK image asset is tagged with the asset content hash, which changes whenever the image source
does, and a pipeline-built image is usually tagged with a git sha or a build number passed in as a
stack parameter. The registry host is part of the repository, so the account and region have to
match too, and an `ImageUri` built by `Fn::Sub` or from a stack parameter is matched on what it
resolves to.

```typescript sim-lambda-image-repository-binding
/**
 * Binding a handler to a container image function by its image repository.
 */

import { InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: {
    Parameters: {
      ImageTag: { Type: "String" },
    },
    Resources: {
      OrdersFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "orders",
          Role: "arn:aws:iam::111111111111:role/OrdersRole",
          PackageType: "Image",
          Code: {
            ImageUri: {
              "Fn::Sub":
                // eslint-disable-next-line no-template-curly-in-string
                "${AWS::AccountId}.dkr.ecr.${AWS::Region}.amazonaws.com/orders:${ImageTag}",
            },
          },
        },
      },
    },
  },
  parameters: { ImageTag: "build-4172" },
  bindings: [
    {
      imageRepository:
        `${simAws.defaultAccountId}.dkr.ecr.` +
        `${simAws.defaultRegionName}.amazonaws.com/orders`,
      handler: (event: { orderId: string }): string =>
        `Processed ${event.orderId}`,
    },
  ],
});

const output = await simAws.lambda().invoke(
  new InvokeCommand({
    FunctionName: "orders",
    Payload: JSON.stringify({ orderId: "order-1" }),
  }),
);

if (output.Payload === undefined) throw new Error("No invoke Payload");
console.log(Buffer.from(output.Payload).toString());

await simAws.backgroundTasksComplete();
```

A function matched this way is created from the bound handler, and never reaches the
[container image skip](#container-image-functions). Functions in the same template running an image
from another repository are skipped as usual.

A binding like this and a handler registered in
[simulated ECR](https://yulinsim.dev/services/ecr/ "Simulated ECR usage docs") match on the same thing, and the binding is what
backs the function where both could. Reach for the binding when the handler belongs to one deploy,
and for the repository when it belongs to the image.

## Available functionality

Sim Lambda currently supports:

- `CreateFunctionCommand` and `GetFunctionCommand`, including a function created from the
  [simulated ECR](https://yulinsim.dev/services/ecr/ "Simulated ECR usage docs") image its `Code.ImageUri` names
- `UpdateFunctionCodeCommand`, replacing the code `$LATEST` runs while the function keeps its
  policy, Function URL, versions and aliases
- `UpdateFunctionConfigurationCommand`, changing the `Role`, `Handler`, `Runtime`, `Description`,
  `Timeout`, `MemorySize`, `Environment`, `EphemeralStorage`, `TracingConfig` and `LoggingConfig` a
  function runs with
- `LoggingConfig`, recording JSON logs filtered by level, and writing to a log group of its own
- `Architectures` on `CreateFunction` and `UpdateFunctionCode`, and `Publish` on `CreateFunction`
- `LastUpdateStatus`, reporting a code or settings change `InProgress` until it has rolled out, and
  refusing another change, a `PublishVersion` or a `TagResource` until then
- `RevisionId` on a function's configuration, and as a precondition on `UpdateFunctionCode`,
  `UpdateFunctionConfiguration` and `PublishVersion`, and `DryRun` on `UpdateFunctionCode`
- `RevisionId` on an alias and on a resource-based policy, and as a precondition on `UpdateAlias`,
  `AddPermission` and `RemovePermission`
- `CodeSha256` and `CodeSize` on a function's configuration, and `CodeSha256` as a precondition on
  `PublishVersion`
- `GetAccountSettingsCommand`, reporting the default limits, the unreserved concurrency, the
  function count and the stored code size
- `PutFunctionConcurrencyCommand`, `GetFunctionConcurrencyCommand` and
  `DeleteFunctionConcurrencyCommand`, throttling an invocation beyond the reservation, trying a
  throttled asynchronous event again until it ages out, and `ReservedConcurrentExecutions` on a
  template function
- `GetFunctionConfigurationCommand`, reading a function's or a version's configuration alone
- `ListFunctionsCommand`, reporting every function in the Account and Region, and their published
  versions with `FunctionVersion: "ALL"`, paged by `Marker` and `MaxItems` like the other listings
- `Tags` on `CreateFunction` and on an `AWS::Lambda::Function`, and `TagResourceCommand`,
  `UntagResourceCommand` and `ListTagsCommand` on a function ARN
- `aws:ResourceTag/<key>`, `aws:RequestTag/<key>` and `aws:TagKeys` for policies on functions
- `InvokeCommand`, with the `RequestResponse`, `Event` and `DryRun` invocation types, the 6 MB and
  1 MB payload limits, `LogType: "Tail"` and `ClientContext`
- Response streaming handlers wrapped in `awslambda.streamifyResponse`, streamed to a
  `RESPONSE_STREAM` Function URL as they write, and to `InvokeWithResponseStreamCommand`
- Recursive loop detection through SQS, SNS, S3, EventBridge and direct invocations, with
  `PutFunctionRecursionConfigCommand` and `GetFunctionRecursionConfigCommand`
- `MaximumBatchingWindowInSeconds` on queue and stream mappings
- Handler timers on the simulation's clock, and the function's `Timeout` as a deadline on the same
  clock, reported as real Lambda reports a timeout
- Asynchronous invocation retries on the simulated clock, and `OnSuccess`/`OnFailure` destinations
  written with `PutFunctionEventInvokeConfigCommand`, delivering the AWS destination record to a
  simulated SQS queue, SNS topic, EventBridge event bus or Lambda function after authorizing the
  target operation against the source function's execution role
- `GetFunctionEventInvokeConfigCommand`, `UpdateFunctionEventInvokeConfigCommand`,
  `DeleteFunctionEventInvokeConfigCommand` and `ListFunctionEventInvokeConfigsCommand`, each taking
  a `Qualifier` for a version's or an alias's own config
- `DeadLetterConfig` on `CreateFunction` and `UpdateFunctionConfiguration`, sending an abandoned
  event to a simulated SQS queue or SNS topic
- Function URLs, created with `CreateFunctionUrlConfigCommand` and served over HTTP on localhost
  with `serveSimAws`
- `Cors` on a Function URL, adding the configured headers to every response and answering a browser
  preflight without invoking the function
- `iam:PassRole` authorization of the execution role named by `CreateFunctionCommand` and
  `UpdateFunctionConfigurationCommand`, with `iam:PassedToService` supplied
- `AuthType: "AWS_IAM"` Function URLs, authorizing `lambda:InvokeFunctionUrl` and
  `lambda:InvokeFunction` against the caller resolved from the request
- Weighted aliases, through `RoutingConfig` on `CreateAlias`, `UpdateAlias` and `AWS::Lambda::Alias`
- Function URLs on an alias, through a `Qualifier` on the URL commands or on `AWS::Lambda::Url`
- `node:timers` and `node:timers/promises` timers a handler imports, waiting on the simulation's
  clock
- `lambdaFunctionUrlEventFactory`, making a Function URL invocation event for a test that calls a
  handler directly
- `AddPermissionCommand`, `RemovePermissionCommand` and `GetPolicyCommand`, for resource-based
  policies evaluated alongside identity policies
- `PrincipalOrgID` on a grant, matched against the caller's organization in
  `simAws.organizations()`, `InvokedViaFunctionUrl`, matched by Function URL calls, and
  `EventSourceToken`
- SQS, DynamoDB stream and Kinesis stream event source mappings, created with
  `CreateEventSourceMappingCommand`, changed with `UpdateEventSourceMappingCommand` and read with
  `GetEventSourceMappingCommand`, `ListEventSourceMappingsCommand` and
  `DeleteEventSourceMappingCommand`, delivering real-shaped SQS,
  DynamoDB stream and Kinesis events and honouring `BatchSize`
- `UpdateEventSourceMappingCommand` changing a mapping's function, response types, failure
  destination and stream retry limits, as well as its batch size, enabled state and filters
- Stream mapping failure destinations on an SQS queue, an SNS topic or an S3 Bucket, the Bucket
  receiving the discarded records' event under the key layout AWS documents
- `FilterCriteria` on any of those mappings, evaluated with EventBridge event patterns including
  `equals-ignore-case` and `$or`, delivering the records that match and handling the rest without
  an invocation
- `StartingPosition: "TRIM_HORIZON"` and `"LATEST"` on a stream mapping, and `"AT_TIMESTAMP"` on a
  Kinesis one, with a failing batch blocking its shard until it is through or discarded
- `MaximumRetryAttempts` and `MaximumRecordAgeInSeconds` on a stream mapping, ending the retries at
  a quota or at a record age
- `ScalingConfig` on a queue mapping and `ParallelizationFactor` on a stream mapping, held and
  reported
- Every shard of a Kinesis stream read by a processor of its own, as real Lambda reads one
- `FunctionResponseTypes: ["ReportBatchItemFailures"]` on a queue mapping, returning only the
  message ids the handler reported, and on a stream mapping, rewinding to the lowest sequence number
  the handler reported
- Function code from three sources:
  - an in-process handler function passed via `makeLambdaZipFileInput(...)`
  - zip archive bytes on `Code.ZipFile` (build them with `makeLambdaCodeZip(...)`)
  - a zip object stored in sim S3 via `Code.S3Bucket` and `S3Key`, at the `S3ObjectVersion` named
- A Node.js `vm` runtime for zip-packaged code, with warm module state across invocations, and
  writable standard streams for handler output, including a bundled AWS Lambda Powertools logger's
  own console
- Handler output recorded into the function's log group and forwarded to the host console, with
  `simAws.lambda().output().captureOnly()` to drop the forwarding
- The `START`, `END` and `REPORT` lines around each invocation, with the duration in simulated time
- Per-function environment variables with `Environment.Variables`
- Runtime-provided `@aws-sdk/*` packages inside function code, routed into the owning simulated AWS
  environment
- `fetch`, `node:http`, `node:https` and `node:http2` requests from function code, answered by the
  simulation for every hostname it serves, including a Cognito user pool domain's OAuth endpoints
  and the JWKS a token verifier fetches from the regional Cognito endpoint
- Execution roles, evaluated against simulated IAM
- Published versions and aliases, with `PublishVersion`, `ListVersionsByFunction`, `CreateAlias`,
  `UpdateAlias`, `GetAlias`, `ListAliases` and `DeleteAlias` (served over HTTP too), and a
  `Qualifier` on `Invoke`,
  `GetFunction` and the permission commands, each qualified resource holding its own policy
- IAM authorization of the Lambda commands themselves (`lambda:CreateFunction`,
  `lambda:GetFunction`, `lambda:UpdateFunctionCode`, `lambda:InvokeFunction`, the Function URL
  config actions, and the version and alias actions), and `lambda:ListFunctions` on `*` for the
  listing
- AWS-like validation and errors, such as `ResourceConflictException` for a duplicate function name
- The `AWS::Lambda::Function`, `AWS::Lambda::Url`, `AWS::Lambda::Permission`,
  `AWS::Lambda::Version`, `AWS::Lambda::Alias`, `AWS::Lambda::EventSourceMapping` and
  `AWS::Lambda::EventInvokeConfig` CloudFormation resources, with `Ref`/`Fn::GetAtt` support and
  deploy-time executable bindings
- A CDK app built on `fn.currentVersion` or a `lambda.Alias`, which deploys with the alias its
  integrations point at, and where an `AWS::Lambda::Permission` naming that alias grants on the
  alias
- `AWS::Lambda::EventSourceMapping` on a queue, on a table's stream or on a Kinesis stream,
  including the `StartingPosition` a stream mapping needs, so a CDK `SqsEventSource`,
  `DynamoEventSource` or `KinesisEventSource` deploys as it is synthesised
- A CDK function given `onFailure`, `onSuccess`, `retryAttempts`, `maxEventAge` or
  `deadLetterQueue`, which deploys the `AWS::Lambda::EventInvokeConfig` and the `DeadLetterConfig`
  those synthesise
- `Tags`, `DeadLetterQueue` and `EventInvokeConfig` on a SAM `AWS::Serverless::Function`, expanded as
  SAM expands them, with the generated execution role allowed to deliver to each target and a queue
  or topic created for a destination that names only a `Type`
- An `AWS::Lambda::EventSourceMapping` whose `FunctionName` is a version or alias ARN, delivering to
  that version or alias, as CDK's `alias.addEventSource(...)` synthesises one

## Limitations

Current documented limitations:

- The function, invoke, permission, version, alias, Function URL config, event invoke config,
  event source mapping, tagging, reserved concurrency and account settings commands are supported.
  The provisioned concurrency commands are absent so far.
- Reserved concurrency is the only concurrency limit applied. A function with none reserved scales
  without limit, where real Lambda stops at the account's unreserved concurrency. A synchronous
  `Invoke` answers a throttle with `TooManyRequestsException`, and an asynchronous invocation tries
  a throttled event again. Every other path treats a throttle as a failed invocation.
- Tags are kept on functions alone. Event source mappings and code signing configs take none, and
  `Tags` on `CreateEventSourceMapping` is refused. CloudFormation adds none of the `aws:cloudformation:*` tags real CloudFormation writes.
- `CreateFunction`, `UpdateFunctionCode` and `UpdateFunctionConfiguration` refuse by name each
  setting with no simulated behaviour, unless it states the default. These are `VpcConfig`,
  `FileSystemConfigs`, `KMSKeyArn`, `SourceKMSKeyArn`, `SnapStart`, `ImageConfig`,
  `CodeSigningConfigArn`, `RuntimeConfig`, `DurableConfig`, `TenancyConfig`,
  `CapacityProviderConfig`, `AcceleratorConfig` and `PublishTo`. A template function deploys without
  them.
- No code is read from a layer. `Layers` takes the AWS Parameters and Secrets extension alone, and
  `GetFunctionConfiguration` reports it without a `CodeSize`.
- `Architectures`, `EphemeralStorage` and `TracingConfig` are reported back and change nothing about
  a run. Function code sees the host's architecture and disk, and no trace is recorded.
- JSON logs hold the `platform.start`, `platform.runtimeDone` and `platform.report` records, without
  the initialization records real Lambda adds around a cold start.
- A function's `RevisionId` moves on when its code or settings change, and stays
  where it is for a tag or permission change. `ListFunctions` leaves out
  `MasterRegion`. A listing's `Marker` is an offset into what that request selected, and a marker
  from a different selection is refused.
- SAM's `EventInvokeConfig` on `AWS::Serverless::Function` configures `$LATEST`, since
  `AutoPublishAlias` is left out.
- The `MaximumEventAgeInSeconds` an event invoke config carries is measured from when the
  invocation was accepted.
- Stream mappings support standard SQS, SNS and S3 `DestinationConfig.OnFailure` destinations.
  `OnSuccess` is refused. Destination delivery is attempted once. A delivery
  failure rejects the background task after the discarded records have advanced the checkpoint.
  Destination delivery retries and `DestinationDeliveryFailures` metrics are not simulated.
- An invocation made while a change is `InProgress` runs the changed code and settings. Real Lambda
  runs the previous ones until the change has rolled out. A change never ends `Failed`. Real Lambda
  also refuses a change to a function still `Pending` after its creation, and simulated Lambda
  accepts one.
- A cross-account grant is only half of what admits a call. The caller's own Account has to allow
  the action too, and its IAM has to be part of the same `SimAws` instance for its policies to be
  found. A caller from an Account outside the simulation is denied.
- `AWS:SourceArn` and `AWS:SourceAccount` are given a value only when another simulated service
  invokes the function on a resource's behalf. See
  [Resource-based policies](#resource-based-policies) for which paths those are.
  `lambda:EventSourceToken` is never given one, so a grant to an Alexa skill never matches.
- Every Function URL needs `lambda:InvokeFunction` as well as `lambda:InvokeFunctionUrl`, the rule
  real Lambda applies to URLs created since October 2025. Real Lambda still serves a URL created
  before then with the URL action alone. A simulated URL is always created during the run, and the simulator has no switch for the older rule.
- `requestContext.authorizer.iam` reports `accessKey` as empty for a caller named by the
  `x-sim-aws-caller` header, which signs nothing. `callerId` and `userId` carry the caller's ARN
  when simulated IAM has no record of it, where real AWS always has a unique id.
  `cognitoIdentity` is always null.
- A Function URL's `Cors` block is checked against the bounds the Lambda API documents for each
  member. Values inside those bounds are taken as they are. An `AllowOrigins` entry that is not a
  well-formed Origin is stored and matches no request.
- A handler imported into the test process finds `awslambda` only where the test assigned
  `simLambdaAwsLambdaGlobal` to it.
- The 6 MB payload limit applies to `Invoke`, to the request of an `InvokeWithResponseStream` and to a
  Function URL. An API Gateway integration and an event source mapping batch are held to none.
  Streamed responses are unlimited, where real Lambda stops one at 200 MB.
- The body of a Function URL's `413` is this simulation's own wording. AWS documents the limit and
  leaves the response out.
- A chain of requests reaches the next invocation with the work the handler started, through Node.js
  asynchronous context tracking, and through a queue message's `AWSTraceHeader`. Work that leaves
  that context, such as a timer a handler sets outside the simulation's own, starts a new chain.
- A published version keeps what it was published with, so `UpdateFunctionCode` moves `$LATEST`
  alone. Provisioned concurrency is left out. `CodeSha256`, `RuntimePolicy` and
  `ProvisionedConcurrencyConfig` on `AWS::Lambda::Version`, and `ProvisionedConcurrencyConfig` on
  `AWS::Lambda::Alias`, are recorded among the Stack's ignored properties. SAM's
  `AutoPublishAlias` is left out.
- `CodeSha256` matches AWS for a zip package alone. A function backed by an in-process handler or a
  container image reports a digest of the handler's source text or the image URI, where AWS reports
  one of the package or the image manifest. That is why a template's `CodeSha256` goes unchecked.
  A digest computed for the real package would never match the one simulated Lambda holds.
- Two `AWS::Lambda::Version` resources published from a function that has not changed in between
  share one version number. Real CloudFormation fails the second, saying a version already exists.
- A qualified function ARN reaches a function through S3 notifications, SNS subscriptions,
  CloudWatch Logs subscriptions, Cognito triggers, EventBridge targets, event source mappings and
  API Gateway integration and authorizer URIs, `AWS::Lambda::Permission` and `AWS::Lambda::Url`.
- The vm runtime supports CommonJS function code only. An ES module deployment package is refused
  at cold start, whether the handler file ends in `.mjs` or a `.js` file opens on `import`.
  Evaluating one would need `vm.SourceTextModule`, which Node.js gates behind
  `--experimental-vm-modules` at process launch, and a simulator that made every consumer pass a
  Node.js flag would cost more than it repaid. Back the function with an in-process handler, or
  deploy a CommonJS build of the same source. See
  [zip-packaged code and the vm runtime](#zip-packaged-code-and-the-vm-runtime).
- A handler function reference is recorded through the process console and the process standard
  streams, both of which a test runner is free to replace. `console.trace` and `console.dir`
  decorate what they print, and either one reaches the log group only where the host console passes
  it on to a standard stream. A function logging JSON records `console.trace` itself. See [What a handler prints](#what-a-handler-prints).
- Execution environments are never recycled, so a function keeps one log stream for as long as it
  exists. The `REPORT` line's `Max Memory Used` is a nominal figure.
- Container image functions are never run. Yulin never reads a container image, and stays
  Docker-free.
  A function with `PackageType: Image` is skipped, or refused on `CreateFunction`, unless a real
  in-process handler stands in for its image, either one bound to it or one registered in the
  [simulated ECR](https://yulinsim.dev/services/ecr/ "Simulated ECR usage docs") repository the image URI names. See
  [Container image functions](#container-image-functions).
- Environment variables declared with `Environment.Variables` reach a real in-process handler
  function only while it runs, so a variable read at module scope sees the host process value
  instead. A handler module the function imports at cold start reads the function's own values. See
  [Import the handler module at cold start](#import-the-handler-module-at-cold-start).
- Outbound HTTP is routed for `fetch`, `node:http`, `node:https` and `node:http2` alone. A handler using another
  client, or a request made from a handler module while it is being imported, reaches the network.
  A routed response comes back as the simulation answered it, with redirects left for the caller to
  follow. See [The HTTP requests function code makes](#the-http-requests-function-code-makes).
- The AWS service API endpoints answered as Commands are the ones a request can be read back from,
  and the hostnames answered over HTTP are the ones simulated Route53 resolves. The endpoints AWS
  issues for one resource, a Lambda Function URL and an API Gateway HTTP API, resolve under the
  hostnames the simulator serves them on. A request to the AWS form of one of those reaches the
  network.
- An unsigned request to a service API endpoint is served over HTTP when the simulation serves that
  endpoint, which today means Cognito's regional endpoint and the S3 endpoints. Anywhere else it is
  read as a Command and refused as one.
- A handler is interrupted at its deadline only where it yields. The deadline waits on the
  simulation's clock like any other work, and dispatching it needs the event loop, so a handler
  looping over the CPU without awaiting anything runs to the end of its loop.
- The async iterator `setInterval` from `node:timers/promises` waits in real time, as does a timer
  function a CommonJS handler copied out of `node:timers` at module scope before its first
  invocation. The `ref` option on a promise timer has no effect inside an invocation.
- Module-scope initialization time and execution environment recycling are left out. A cold start
  costs nothing against the deadline, and a function keeps one warm environment for as long as it
  exists.
- A time read at module scope, like an environment variable read there, is read before any
  invocation and sees the host clock. A handler module the function imports at cold start reads
  simulated time. See [The time inside a handler](#the-time-inside-a-handler).
- SQS queues, DynamoDB streams and Kinesis streams are the only event sources. Kafka, DocumentDB and
  Kinesis enhanced fan-out consumers are refused outright. `CreateEventSourceMapping` also refuses
  `TumblingWindowInSeconds`, `ProvisionedPollerConfig` and the
  other inputs this simulation has no behaviour for. An
  `AWS::Lambda::EventSourceMapping` naming any of them deploys instead, and records each one against
  the Resource (see
  [Properties a Resource was created without](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without "Properties a Resource was created without")).
- A failed stream batch waits 1, 2, 4, 8 and 16 seconds between attempts, where AWS documents no
  delay. That is deliberate. A delay of zero falls due at the instant the clock already reads, and a
  handler that always throws would leave `advanceBy` with work falling due forever. A mapping that
  names neither `MaximumRetryAttempts` nor `MaximumRecordAgeInSeconds` gets five retries and then
  discards the batch, where AWS goes on until the records age out a day later. A batch item failure
  report counts against the same retries, and never starts them again for the records it rewound
  to.
- Splitting a batch under `BisectBatchOnFunctionError` puts the retry count back to the start, where
  AWS counts a bisected batch's deliveries against the same quota. Without that, the simulator's own
  cap of five attempts would discard a batch of a hundred long before it was down to one record. The
  splitting still ends on its own, because a batch halves at every step.
- Ten deliveries in a row, each one brought on by the handler's own writes to the source that
  invoked it, are refused with `SimLambdaStreamCascadeError`. Real Lambda runs that loop for as long
  as it is paid for. A handler that writes back and then settles is delivered its own writes and
  finishes.
- `FilterCriteria` is evaluated by simulated EventBridge's pattern matcher. A mapping takes ten
  filters whatever the Account's quota, where AWS takes five unless the quota was raised.
  `KMSKeyArn` is refused, so criteria are held in plaintext.
- A shard iterator never expires, where a real one is good for 15 minutes.
- A batching window holds a partial batch for the window's length, and nothing else ends it early
  but a full batch. Real Lambda also delivers once a batch reaches the 6 MB payload limit. A retried
  stream batch goes when its retry falls due, without waiting out the window again.
- An execution role that gets its stream permissions from the AWS managed policy
  `AWSLambdaDynamoDBExecutionRole` has none here, since simulated IAM has no model for managed
  policy ARNs, so the mapping is refused when it is created. A hand-written template and a SAM application
  usually attach that policy where CDK writes an inline one, so the two declaration paths differ.
  Write the grant inline to deploy either.
- A Kinesis mapping moved onto a function with a different execution role goes on reading its
  shards as the role it started with, and reports that role in each record's `invokeIdentityArn`.
- `ScalingConfig` on a queue mapping and `ParallelizationFactor` on a stream mapping are validated and
  reported, and leave delivery as it is. Each one caps the batches in flight, and a simulated mapping
  has one batch in flight for each queue or shard.
- One poll of one shard delivers one batch. Real Lambda runs several pollers at once and scales them
  with the event source, and what that concurrency does to ordering or to a downstream service is
  invisible here. A simulated DynamoDB stream has one shard and never splits, so a mapping on one has
  a single thing to read either way. A processor of its own reads each shard of a Kinesis stream,
  and finishes a shard that has been split or merged before its children are started.
- CloudFormation resource types other than `AWS::Lambda::Function`, `AWS::Lambda::Url`,
  `AWS::Lambda::Permission`, `AWS::Lambda::Version`, `AWS::Lambda::Alias`,
  `AWS::Lambda::EventSourceMapping` and `AWS::Lambda::EventInvokeConfig` (`LayerVersion`,
  `CodeSigningConfig`, ...) are skipped with an "Unsupported" diagnostic.
- The `vm` context is a namespacing convenience rather than a security boundary. Function code runs
  in-process with the same trust as the test suite itself. Do not run untrusted code through the
  simulator.
- `serveSimAws` serves thirty-seven of these operations over HTTP, listed in the
  [serving docs](https://yulinsim.dev/serve/#lambda-over-the-endpoint). The provisioned concurrency
  operations have no route there, as they have no simulation behind them.
