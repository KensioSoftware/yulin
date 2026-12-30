# Simulated API Gateway HTTP and WebSocket APIs

Yulin simulates API Gateway HTTP APIs with Lambda proxy and HTTP proxy integrations, and
[WebSocket APIs](#websocket-apis) with Lambda routes. Use `simAws.apiGatewayV2()` directly or
intercept an `ApiGatewayV2Client`. An intercepted `ApiGatewayManagementApiClient`
[sends messages to WebSocket clients](#sending-messages-to-clients).

REST APIs use the separate `simAws.apiGateway()` service.

## Creating an API

`CreateApiCommand` creates an HTTP API and returns the endpoint API Gateway generates for it.

```typescript sim-apigatewayv2-create-api
/**
 * Creating a simulated API Gateway HTTP API.
 */

import { CreateApiCommand, GetApiCommand } from "@aws-sdk/client-apigatewayv2";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const apiGateway = simAws
  .account("555555555555")
  .region("eu-west-1")
  .apiGatewayV2();

const created = await apiGateway.createApi(
  new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
);

console.log(created.ApiId);
console.log(created.ApiEndpoint);

const fetched = await apiGateway.getApi(
  new GetApiCommand({ ApiId: created.ApiId }),
);

console.log(fetched.Name);
```

The endpoint names the API id and the region, as a real one does:

```text
https://a1b2c3d4e5.execute-api.eu-west-1.amazonaws.com
```

An API name is a label. Two APIs in the same account and region may share a name. Use the API ID to
address it.

## Routing requests to a Lambda function

An API needs an integration, a route and a stage before it can serve requests. The function must
also grant API Gateway permission to invoke it. See
[Granting the API permission to invoke the function](#granting-the-api-permission-to-invoke-the-function).

`serveSimAws` then routes requests from the generated endpoint to the function.

Pass the API endpoint to `srv.localUrl(...)` before making a local HTTP request. The returned URL
keeps the simulated hostname and points at the local server.

```typescript sim-apigatewayv2-lambda-proxy
/**
 * Serving a simulated HTTP API that proxies to a simulated Lambda function.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: `orders limit ${event.queryStringParameters?.["limit"] ?? "none"}`,
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "$default",
    Target: `integrations/${IntegrationId}`,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "orders",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

const srv = await serveSimAws({ simAws });

const response = await fetch(srv.localUrl(`${ApiEndpoint}/orders?limit=10`));

console.log(response.status);
console.log(await response.text());

await srv.close();
```

The `$default` route matches any method and path. Every request to the endpoint reaches the
function. The integration URI is the function's ARN, and the function may be in another Account or
Region. It is looked up where its ARN says it is.

## Granting the API permission to invoke the function

A Lambda proxy integration requires a resource-based permission for
`apigateway.amazonaws.com`. Add it with `AddPermissionCommand` or deploy an
`AWS::Lambda::Permission`. Without the permission, the API returns 500 with
`{"message":"Internal Server Error"}` and does not invoke the handler. CDK's
`HttpLambdaIntegration` creates this permission.

Each request is authorized as `lambda:InvokeFunction` on the function ARN, with the caller being the
service principal `apigateway.amazonaws.com`. The function's own resource policy is the whole
decision. A service principal has no identity policies of its own. The route that matched is supplied
as `AWS:SourceArn`. A permission may be granted for one route and withheld from another:

```text
arn:aws:execute-api:<region>:<account>:<apiId>/<stage>/<METHOD>/<route path>
```

- The Account and Region are the API's, not the function's.
- The stage is the one that served the request, so `$default` for the default stage.
- The method is the request's own. A `GET` reaching a route keyed `ANY /orders` gives `GET`.
- The path is the matched route key's template with its parameter braces intact. A request to
  `/orders/42` on the route `GET /orders/{orderId}` gives `orders/{orderId}`. A `SourceArn` is
  written against route keys, and IAM treats a brace as an ordinary character.
- The `$default` route has no method and no path of its own, so both collapse into one `$default`
  segment: `<apiId>/<stage>/$default`.

A `SourceArn` may wildcard any part of that, and the usual grant does. `<apiId>/*/*` allows every
route of the API on every stage.

The API's own Account is supplied as `AWS:SourceAccount`. A permission carrying a `SourceAccount`
matches when it names the Account the API belongs to. That is the Account the source ARN names, not
the one owning the function, and the difference shows up on an integration reaching across Accounts.
CDK writes both keys for some grants, and a permission carrying either or both is evaluated on what
it says.

`AWS:SourceArn` and `AWS:SourceAccount` are the only condition keys supplied here. A permission that
also carries `PrincipalOrgID` or `InvokedViaFunctionUrl` never matches, since those keys have no
value at request time. The request is refused with the same 500.

AWS documents neither the method nor the path as the value API Gateway supplies. Both are inferred
from the permission patterns AWS and CDK write. The code that builds the ARN records that.

## Routing to a published version or an alias

An integration URI may end in a version number or an alias name, in either of the two forms:

```text
arn:aws:lambda:eu-west-2:111111111111:function:orders:live
arn:aws:apigateway:eu-west-2:lambda:path/2015-03-31/functions/arn:aws:lambda:eu-west-2:111111111111:function:orders:live/invocations
```

A Lambda `REQUEST` authorizer's `AuthorizerUri` takes the same qualifier.

The qualifier is resolved for each request. A route that uses the `live` alias follows changes made
by `UpdateAliasCommand` without changing the API.

The invoke permission is granted on the qualifier as well. An alias holds a resource policy of its
own, and a grant made on the function admits an unqualified call and says nothing about `live`. Pass
`Qualifier` to `AddPermissionCommand` with the same `SourceArn` an unqualified grant carries.

```typescript sim-apigatewayv2-lambda-alias
/**
 * Serving an HTTP API route from a Lambda alias, and moving the alias.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateAliasCommand,
  CreateFunctionCommand,
  PublishVersionCommand,
  UpdateAliasCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();

const { FunctionArn } = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((_event, context) => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: `served by version ${context.functionVersion}`,
      })),
    },
  }),
);

await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "orders" }),
);
await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "orders" }),
);

await lambda.createAlias(
  new CreateAliasCommand({
    FunctionName: "orders",
    Name: "live",
    FunctionVersion: "1",
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: `${FunctionArn}:live`,
    PayloadFormatVersion: "2.0",
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "$default",
    Target: `integrations/${IntegrationId}`,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

// The grant names the alias. One made on the function alone leaves this call
// refused with a 500.
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "orders",
    Qualifier: "live",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

const srv = await serveSimAws({ simAws });

const first = await fetch(srv.localUrl(ApiEndpoint));
console.log(await first.text());

await lambda.updateAlias(
  new UpdateAliasCommand({
    FunctionName: "orders",
    Name: "live",
    FunctionVersion: "2",
  }),
);

const second = await fetch(srv.localUrl(ApiEndpoint));
console.log(await second.text());

await srv.close();
```

```text
served by version 1
served by version 2
```

A qualifier belonging to no version and no alias surfaces at the request, the way a function that
was never created does. The endpoint answers 500 and the handler never runs.

## Forwarding requests to an HTTP endpoint

An `HTTP_PROXY` integration forwards a request to an HTTP endpoint and returns the endpoint's response
as it is. It takes an `IntegrationUri`, an `IntegrationMethod` and a `PayloadFormatVersion` of `1.0`.
The endpoint has to be a host the same `SimAws` serves, such as another API, a Function URL, a
CloudFront distribution or a custom domain name. It needs no invoke permission.

```typescript sim-apigatewayv2-http-proxy
/**
 * Forwarding a simulated HTTP API's requests to an HTTP endpoint.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();

// The endpoint is a function with a public URL.
await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "catalogue",
    Role: "arn:aws:iam::111111111111:role/CatalogueRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        body: `catalogue served ${event.rawPath}?${event.rawQueryString}`,
      })),
    },
  }),
);

const { FunctionUrl } = await lambda.createFunctionUrlConfig(
  new CreateFunctionUrlConfigCommand({
    FunctionName: "catalogue",
    AuthType: "NONE",
  }),
);

await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "catalogue",
    StatementId: "public-url",
    Action: "lambda:InvokeFunctionUrl",
    Principal: "*",
    FunctionUrlAuthType: "NONE",
  }),
);
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "catalogue",
    StatementId: "public-url-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "*",
    InvokedViaFunctionUrl: true,
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "storefront", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "HTTP_PROXY",
    IntegrationMethod: "ANY",
    IntegrationUri: FunctionUrl,
    PayloadFormatVersion: "1.0",
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "$default",
    Target: `integrations/${IntegrationId}`,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

const srv = await serveSimAws({ simAws });

const response = await fetch(srv.localUrl(`${ApiEndpoint}/teapots?page=2`));

console.log(await response.text());
// "catalogue served /teapots?page=2"

await srv.close();
```

The integration URI may name the route's path parameters. A route `GET /pets/{petID}` with the URI
`https://backend.example.com/pets/extendedpath/{petID}` sends a request for `/pets/6` to
`/pets/extendedpath/6`. A route `ANY /parent/{proxy+}` puts everything after `/parent/` in place of
`{proxy}`. A `$default` route adds the full request path to the end of the URI.

`IntegrationMethod` is the method the endpoint is called with. `ANY` keeps the client's method.

The client's query string, headers and body are forwarded. The `host` header is replaced with the
endpoint's own. Headers that describe a single connection (`Connection`, any header it names,
`Keep-Alive`, `Transfer-Encoding` and the like) are removed from the request and from the response.
An API with a `CorsConfiguration` replaces the CORS headers of the response, as it does for a
function.

Requests are served in process and never reach the internet. An endpoint on a host the simulation
does not serve is answered with a 503 and `{"message":"Service Unavailable"}`. The reason is in the
access log's `$context.integrationErrorMessage`. AWS does not publish what it answers for an endpoint
it cannot reach, and this response is inferred.

## Route keys

A route key is `$default` or an uppercase HTTP method followed by a path:

```text
GET /pets
GET /pets/{petId}
ANY /admin/{proxy+}
$default
```

The method is one of `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` or `ANY`, where `ANY`
matches whatever method the request used.

A path is made of three kinds of segment:

- A literal, such as `pets`, matching that one segment.
- A parameter, such as `{petId}`, matching exactly one segment, whatever is in it.
- A greedy parameter, such as `{proxy+}`, matching everything left of the path. It is only ever the
  last segment, and it needs at least one segment to match, so `GET /pets/{proxy+}` matches
  `/pets/cat/1` but not `/pets`.

A route key that cannot be read is refused by `CreateRoute` with a `BadRequestException`, the same
place real API Gateway refuses it. That covers a lower-case method, an unbalanced brace, and a greedy
parameter anywhere but the end.

A parameter name falls outside a route's identity, so `GET /pets/{id}` and `GET /pets/{petId}` are
the same route key, and creating the second gives a `ConflictException`.

One path may not name the same parameter twice, so `GET /pets/{id}/toys/{id}` is refused. A handler
reads path parameters off one object, and only one of the two captures could arrive. Whether real API
Gateway refuses it too is unestablished. This is stricter than AWS is known to be.

## Which route serves a request

When several routes match, Yulin selects one in this order:

1. A route matching the whole path beats a route ending in a greedy parameter, which beats
   `$default`.
2. An exact method beats `ANY`.
3. The path decides, segment by segment from the left, with a literal beating a `{name}` parameter
   and a `{name}` beating a `{name+}`. Comparing left to right is also what makes the longest literal
   prefix win between two greedy routes, so `GET /pets/dog/{proxy+}` takes `/pets/dog/collars/1`
   ahead of `GET /pets/{proxy+}`.

AWS's worked example, encoded as a test here:

| Request           | Route selected       |
| ----------------- | -------------------- |
| `GET /pets/dog/1` | `GET /pets/dog/1`    |
| `GET /pets/dog/2` | `GET /pets/dog/{id}` |
| `GET /pets/cat/1` | `GET /pets/{proxy+}` |
| `POST /test/5`    | `ANY /{proxy+}`      |

from the routes `GET /pets/dog/1`, `GET /pets/dog/{id}`, `GET /pets/{proxy+}`, `ANY /{proxy+}` and
`$default`.

Rule 1 is documented by AWS, as is the literal-beating-parameter part of rule 3. Three things here
are observed rather than documented. They are rule 2, the longest-literal-prefix part of rule 3, and
the placement of the method comparison above the path comparison. Each is marked in the code next to the
rule it governs.

A request whose path matches a route with a different method matches no route at all. An API with no
`ANY` route, no greedy route and no `$default` route to catch it answers 404, not 405.

## Path parameters and named stages

Captured route parameters are available as `event.pathParameters`. A named stage uses the first path
segment. Yulin removes that segment before selecting a route.

```typescript sim-apigatewayv2-routes
/**
 * Matching a simulated HTTP API request by route key, path parameter and stage.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "pets",
    Role: "arn:aws:iam::111111111111:role/PetsRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          routeKey: event.routeKey,
          rawPath: event.rawPath,
          stage: event.requestContext.stage,
          petId: event.pathParameters?.["petId"],
        }),
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "pets", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

for (const RouteKey of [
  "GET /pets",
  "GET /pets/{petId}",
  "ANY /admin/{proxy+}",
  "$default",
]) {
  await apiGateway.createRoute(
    new CreateRouteCommand({
      ApiId,
      RouteKey,
      Target: `integrations/${IntegrationId}`,
    }),
  );
}

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "pets",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

const srv = await serveSimAws({ simAws });

const response = await fetch(srv.localUrl(`${ApiEndpoint}/dev/pets/6`));

console.log(await response.json());

await srv.close();
```

That handler reports four fields of its event. The response body it produces is:

```json
{
  "routeKey": "GET /pets/{petId}",
  "rawPath": "/dev/pets/6",
  "stage": "dev",
  "petId": "6"
}
```

`rawPath` and `requestContext.http.path` keep the stage segment. `routeKey` and `pathParameters` come
from the path the routes matched, `/pets/6`. The stage prefix in the path is corroborated by the
documented `$context.path` access log variable ("the request path, for example
`/{stage}/root/child`"). The payload format page says nothing about it.

A stage name is `$default`, or up to 128 alphanumerics, hyphens and underscores. The `$default` stage
is served at the root of the endpoint, and a named stage under its own segment. Both kinds can exist
on one API at once. An explicit stage match wins over any route match. With a `$default` stage and a
stage named `pets`, a request for `/pets/dog` is served by the stage `pets` on the route path `/dog`.
A request reaching an API with no stage for it, and no `$default` stage, is a 404.

`pathParameters` is left out of the event entirely when the matched route captured nothing, including
on a `$default` match. `StageVariables` set on the stage arrive as `event.stageVariables`, and are
left out the same way when the stage has none.

## Throttling a stage and a route

Each stage keeps a token bucket per route. `DefaultRouteSettings` sets the default rate and burst.
`RouteSettings` can override them by route key. `ThrottlingRateLimit` is requests per second and
`ThrottlingBurstLimit` is the number accepted at once.

A request that finds an empty bucket is answered 429 with `{"message":"Too Many Requests"}`. The
route's authorizer and its integration are both skipped.

Buckets refill against the simulated clock. Advance the clock to test recovery after a 429 response.

```typescript sim-apigatewayv2-throttling
/**
 * Throttling a simulated HTTP API stage and one of its routes.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "users",
    Role: "arn:aws:iam::111111111111:role/UsersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: "ok",
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "users", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

for (const RouteKey of ["POST /user/password-reset", "GET /user/profile"]) {
  await apiGateway.createRoute(
    new CreateRouteCommand({
      ApiId,
      RouteKey,
      Target: `integrations/${IntegrationId}`,
    }),
  );
}

await apiGateway.createStage(
  new CreateStageCommand({
    ApiId,
    StageName: "$default",
    AutoDeploy: true,
    DefaultRouteSettings: { ThrottlingRateLimit: 10, ThrottlingBurstLimit: 5 },
    RouteSettings: {
      "POST /user/password-reset": {
        ThrottlingRateLimit: 1,
        ThrottlingBurstLimit: 2,
      },
    },
  }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "users",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

const srv = await serveSimAws({ simAws });

// Stop simulated time. A bucket now refills only when this example moves it.
simAws.clock().freeze();

const passwordReset = async (): Promise<Response> =>
  await fetch(srv.localUrl(`${ApiEndpoint}/user/password-reset`), {
    method: "POST",
  });

const first = await passwordReset();
const second = await passwordReset();
const third = await passwordReset();

console.log(first.status, second.status, third.status);
console.log(await third.text());

// Another route, drawing on the stage default and a bucket of its own.
const profile = await fetch(srv.localUrl(`${ApiEndpoint}/user/profile`));
console.log(profile.status);

// One second at a rate limit of one is one token back.
await simAws.clock().advanceBy({ seconds: 1 });
const afterASecond = await passwordReset();
console.log(afterASecond.status);

await srv.close();
```

The burst of two is served, the third password reset is refused, and the profile route is untouched
by any of it:

```text
200 200 429
{"message":"Too Many Requests"}
200
200
```

Every client of a route draws on the same bucket. Two callers sending one request each spend two
tokens between them. A WAFv2 `RateBasedStatement` counts each client on its own (see
[Rate limiting](https://yulinsim.dev/services/wafv2/#rate-limiting)), and a stack often carries both.

A route is throttled here only where the settings reaching it name both limits. Naming one alone
leaves the other at the account limit on real AWS. Account limits are outside this simulation, and a
route configured that way is served unthrottled.

`GetStages` answers with the settings a stage was created with. `AWS::ApiGatewayV2::Stage` deploys
both properties as well (see [CloudFormation](#cloudformation)). The three members of `RouteSettings`
that say nothing about throttling, `DetailedMetricsEnabled`, `LoggingLevel` and `DataTraceEnabled`,
are refused by `CreateStage`. They are execution logging, which is a different log from the one
[`AccessLogSettings` writes](#writing-a-stages-access-log). A template carrying one deploys, and the
member it named is recorded on `stack.ignoredProperties`.

## Writing a stage's access log

`AccessLogSettings` sends one line per request to a CloudWatch Logs log group. `DestinationArn` names
the group and `Format` is the line, with `$context` variables substituted from the request that
produced it.

The line is written whether or not an integration ran. A request the stage throttle refused, one a
Lambda authorizer denied, and one with no identity source header all reach the log group, and for
those the access log is the only record of the request.

```typescript sim-apigatewayv2-access-log
/**
 * Recording a simulated HTTP API stage's access log, including a request the
 * stage's throttle refused.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  CreateLogGroupCommand,
  FilterLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const logGroupName = "/aws/vendedlogs/user-api";

await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "users",
    Role: "arn:aws:iam::111111111111:role/UsersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: "ok",
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();
const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "users", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /user/profile",
    Target: `integrations/${IntegrationId}`,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({
    ApiId,
    StageName: "$default",
    AutoDeploy: true,
    DefaultRouteSettings: { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 1 },
    AccessLogSettings: {
      DestinationArn: `arn:aws:logs:us-east-1:888888888888:log-group:${logGroupName}:*`,
      Format:
        "$context.httpMethod $context.path $context.status " +
        "$context.error.message",
    },
  }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "users",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

const srv = await serveSimAws({ simAws });
simAws.clock().freeze();

const profile = srv.localUrl(`${ApiEndpoint}/user/profile`);
await fetch(profile);
await fetch(profile);

const { events } = await simAws
  .logs()
  .filterLogEvents(new FilterLogEventsCommand({ logGroupName }));

const lines = events ?? [];

for (const event of lines) {
  console.log(event.message);
}

await srv.close();
```

The served request and the throttled one are both there. A variable with no value renders as a dash,
which is what `$context.error.message` does for the request the integration answered:

```text
GET /user/profile 200 -
GET /user/profile 429 Too Many Requests
```

The lines go to the log group and nowhere else. An API answering a few hundred requests in one test
file would otherwise bury the suite's own output, so nothing here is forwarded to the console the way
a [Lambda handler's output](https://yulinsim.dev/services/lambda/#capturing-handler-output) is.

A `DestinationArn` naming a log group nothing has created yet is written to anyway, and the group is
made by the first line. `Format` is copied through apart from its `$context` references, so a JSON
format string arrives as JSON.

A WebSocket API stage takes the same settings. See
[The access log of a WebSocket API stage](#the-access-log-of-a-websocket-api-stage).

## Protecting a route with a Cognito user pool

A JWT authorizer verifies a signed token before invoking the integration. Create it with
`CreateAuthorizerCommand`, then set `AuthorizationType: "JWT"` and `AuthorizerId` on the route.

The issuer is a URL. Point it at a [simulated Cognito user pool](https://yulinsim.dev/services/cognito/ "Simulated Cognito docs")
and the pool's own signing key verifies the token. A token from `InitiateAuthCommand` or
`AdminInitiateAuthCommand` reaches the route, and anything else is turned away. The audience is the
app client ids the authorizer admits.

```typescript sim-apigatewayv2-jwt-authorizer
/**
 * Protecting a simulated HTTP API route with a Cognito user pool.
 */

import {
  CreateApiCommand,
  CreateAuthorizerCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AdminCreateUserCommand,
  AdminInitiateAuthCommand,
  AdminSetUserPasswordCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const cognito = simAws.cognitoIdentityProvider();

const pool = await cognito.createUserPool(
  new CreateUserPoolCommand({ PoolName: "myapp-users" }),
);
const UserPoolId = pool.UserPool!.Id!;

const appClient = await cognito.createUserPoolClient(
  new CreateUserPoolClientCommand({
    UserPoolId,
    ClientName: "web",
    ExplicitAuthFlows: ["ALLOW_ADMIN_USER_PASSWORD_AUTH"],
  }),
);
const ClientId = appClient.UserPoolClient!.ClientId!;

await cognito.adminCreateUser(
  new AdminCreateUserCommand({ UserPoolId, Username: "ada" }),
);
await cognito.adminSetUserPassword(
  new AdminSetUserPasswordCommand({
    UserPoolId,
    Username: "ada",
    Password: "Correct-horse-1",
    Permanent: true,
  }),
);

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: `orders for ${
          event.requestContext.authorizer?.jwt?.claims["username"] ?? "nobody"
        }`,
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

const { AuthorizerId } = await apiGateway.createAuthorizer(
  new CreateAuthorizerCommand({
    ApiId,
    Name: "pool-authorizer",
    AuthorizerType: "JWT",
    IdentitySource: ["$request.header.Authorization"],
    JwtConfiguration: {
      Issuer: `https://cognito-idp.us-east-1.amazonaws.com/${UserPoolId}`,
      Audience: [ClientId],
    },
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /orders",
    Target: `integrations/${IntegrationId}`,
    AuthorizationType: "JWT",
    AuthorizerId,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "orders",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

const signedIn = await cognito.adminInitiateAuth(
  new AdminInitiateAuthCommand({
    UserPoolId,
    ClientId,
    AuthFlow: "ADMIN_USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: "ada", PASSWORD: "Correct-horse-1" },
  }),
);
const accessToken = signedIn.AuthenticationResult!.AccessToken!;

const srv = await serveSimAws({ simAws });
const url = srv.localUrl(`${ApiEndpoint}/orders`);

const anonymous = await fetch(url);

console.log(anonymous.status); // 401
console.log(anonymous.headers.get("www-authenticate")); // "Bearer"

const authorized = await fetch(url, {
  headers: { authorization: `Bearer ${accessToken}` },
});

console.log(await authorized.text()); // "orders for ada"

// Advancing the simulation's clock past the token's expiry closes the route
// to the same token, with nothing reissued.
await simAws.clock().advanceBy({ hours: 2 });

const expired = await fetch(url, {
  headers: { authorization: `Bearer ${accessToken}` },
});

console.log(expired.status); // 401

await srv.close();
```

Yulin parses the token, requires `alg` to be `RS256`, resolves `kid` against the issuer's keys and
checks the signature with `node:crypto`. Verification runs in process.

### What a refused request gets back

A token that is missing, unreadable, signed with an unsupported algorithm, signed by an unknown key,
or carrying a claim that fails is answered with a 401, `{"message":"Unauthorized"}` and a
`www-authenticate: Bearer` header. The integration is never invoked. Which check failed stays
undisclosed, here and on real API Gateway. A mismatched audience is the exception. That one carries
`error_description="the token does not have a valid audience"`, the one description AWS publishes.

The claims are checked in the order AWS documents. The issuer comes first, then the audience, then
`exp`, `nbf` and `iat`. There is no allowance for clock skew, and every timestamp comes from the simulation's
clock. `simAws.clock().advanceBy(...)` expires a token that was accepted a moment before.

### Identity source

`IdentitySource` takes one entry, either `$request.header.<name>` or `$request.querystring.<name>`. A
`Bearer` prefix on the value, followed by whitespace, is stripped case-insensitively and is optional.
Anything else is refused by `CreateAuthorizer`. An authorizer looking for the token where no client
puts it refuses every request, for a reason that reads like a signing problem.

### Route scopes, and access tokens versus ID tokens

`AuthorizationScopes` on a route is checked against the token's `scope` claim, split on whitespace.
The check is any-of, so one matching scope is enough. A verified token matching none of them is
answered with a 403 and `{"message":"Forbidden"}`.

```typescript
await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /orders",
    Target: `integrations/${IntegrationId}`,
    AuthorizationType: "JWT",
    AuthorizerId,
    AuthorizationScopes: ["aws.cognito.signin.user.admin"],
  }),
);
```

An ID token passes an authorizer that configures only an audience. `token_use` goes unchecked here, as
it does on real API Gateway. An ID token's `aud` is the app client id, and matches. AWS documents this
and recommends route scopes as the way to tell the two apart. A Cognito ID token has no `scope` claim
at all, so any route scope refuses it.

Sign-in through the user pool API issues one scope, `aws.cognito.signin.user.admin`. Custom scopes
come from a resource server of the pool, on a token from the hosted domain or from [the client
credentials grant](https://yulinsim.dev/services/cognito/#signing-in-an-application).

### The claims the handler receives

An accepted token arrives as `event.requestContext.authorizer.jwt`:

```json
{
  "claims": {
    "sub": "0a1b2c3d-...",
    "iss": "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_abc123",
    "client_id": "1h57kf5cpparf3m47el34md5m9",
    "token_use": "access",
    "scope": "aws.cognito.signin.user.admin",
    "username": "ada",
    "cognito:groups": "[Admins Readers]",
    "exp": "1785675600"
  },
  "scopes": ["aws.cognito.signin.user.admin"]
}
```

Every claim value is a string, whatever type it was signed as. A list claim such as `cognito:groups`
is rendered the way Go prints a slice, so two groups arrive as `[Admins Readers]`, and not as JSON or
a comma-separated list. `scopes` is `null`, not an empty list, when the token carries no `scope` claim.
AWS publishes none of that. All of it is what the real endpoint was observed to send.

A route with `AuthorizationType: "NONE"` has no caller to describe, so `requestContext.authorizer` is
left out of its events entirely.

## Protecting a route with IAM

A route with `AuthorizationType: "AWS_IAM"` requires `execute-api:Invoke` on the request ARN. The
route has no separate authorizer.

The caller comes from the request, through either a SigV4 signature or an `x-sim-aws-caller` header
naming a principal directly. A request offering neither is anonymous, owns no policies, and is
refused. See [callers of HTTP requests](https://yulinsim.dev/services/iam/#callers-of-http-requests) in the IAM docs for how that
resolution works and how to sign a served request.

The ARN a request is authorized against is:

```text
arn:aws:execute-api:<region>:<account>:<apiId>/<stage>/<METHOD>/<path>
```

- The account and region identify the API.
- The stage is the one that served the request, so `$default` for the default stage.
- The method is the one the client sent, upper case. A `GET` reaching a route keyed `ANY /orders`
  gives `GET`.
- The path is the request path without the stage segment or leading slash. `/dev/orders/42` on stage
  `dev` becomes `orders/42`. It uses the requested path, including resolved parameter values. A
  request to the API root produces an ARN ending in `/GET/`.

An identity policy may wildcard any part of that. `<apiId>/*`, `<apiId>/$default/*` and
`<apiId>/*/GET/orders/*` all allow a `GET` of `/orders/42` on the default stage.

```typescript sim-apigatewayv2-iam-authorizer
/**
 * Protecting a simulated HTTP API route with IAM.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::888888888888:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: `orders for ${
          event.requestContext.authorizer?.iam?.userArn ?? "nobody"
        }`,
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /orders/{orderId}",
    Target: `integrations/${IntegrationId}`,
    AuthorizationType: "AWS_IAM",
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "orders",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

// A Role of the API's own Account, allowed to call the orders routes of this
// API on the default stage.
await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "Reporter",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { AWS: "arn:aws:iam::888888888888:root" },
          Action: "sts:AssumeRole",
        },
      ],
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "Reporter",
    PolicyName: "InvokeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: "execute-api:Invoke",
          Resource: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/$default/GET/orders/*`,
        },
      ],
    }),
  }),
);

const srv = await serveSimAws({ simAws });
const url = srv.localUrl(`${ApiEndpoint}/orders/42`);

const anonymous = await fetch(url);

console.log(anonymous.status); // 403
console.log(await anonymous.text()); // '{"message":"Forbidden"}'

const reporter = await fetch(url, {
  headers: { "x-sim-aws-caller": "arn:aws:iam::888888888888:role/Reporter" },
});

console.log(await reporter.text()); // "orders for arn:aws:iam::888888888888:role/Reporter"

await srv.close();
```

### What a refused request gets back

A caller IAM refuses is answered with a 403 and `{"message":"Forbidden"}`, and the integration is
never invoked. An unsigned request gets the same answer. The serving boundary resolves it to an
anonymous caller, and an anonymous caller is allowed nothing. An explicit `Deny` beats an `Allow`, as
it does in any IAM evaluation.

A request whose signature is malformed, or is scoped to another service, never reaches the route. The
serving boundary refuses it first, with `{"Message":"Forbidden"}` and a capital `M`.

### The caller the handler receives

An admitted request carries its caller into the event as `requestContext.authorizer.iam`:

```json
{
  "accessKey": "",
  "accountId": "888888888888",
  "callerId": "arn:aws:iam::888888888888:role/Reporter",
  "cognitoIdentity": null,
  "principalOrgId": null,
  "userArn": "arn:aws:iam::888888888888:role/Reporter",
  "userId": "arn:aws:iam::888888888888:role/Reporter"
}
```

`accountId` and `userArn` come from the resolved principal's ARN. `requestContext.accountId` carries
that Account too, in place of `anonymous`. `accessKey` is the access key a signed request was made
with. `callerId` and `userId` are the unique id simulated IAM holds for the caller, such as `AIDA...`
for a User or `AROA...:<session>` for an assumed-role session. `principalOrgId` is the organization
the caller's Account sits in. The example above names a Role by the `x-sim-aws-caller` header. That
request signs with no access key, and a Role itself carries no session to give a unique id. Its ARN
stands in for both. The block is the same one a Lambda Function URL produces, so
handler code reading it behaves the same behind either.

### Callers from another Account

A principal of another Account is refused, whatever its own Account allows it. A cross-Account request
needs an Allow from the resource side as well, and an HTTP API has nowhere to put one. An HTTP API has
no resource policy at all, where a REST API does. Real AWS behaves the same way.

The way through, here and on AWS, is for that principal to assume a Role in the API's Account through
STS and sign with the session credentials. The request is then made by a principal of the API's own
Account.

## Protecting a route with a Lambda authorizer

A Lambda `REQUEST` authorizer invokes a function before the integration. Create it with
`AuthorizerType: "REQUEST"`, then configure the route with `AuthorizationType: "CUSTOM"` and the
authorizer ID.

`IdentitySource` lists values required before invoking the authorizer. Each entry is
`$request.header.<name>` or `$request.querystring.<name>`. A missing value returns 401 without running
the function.

`EnableSimpleResponses: true` asks the function for `{ isAuthorized, context }`. With it off, the
function answers a `principalId` and an IAM `policyDocument` instead. Either way, the `context` it
returns reaches the integration handler as `event.requestContext.authorizer.lambda`.

```typescript sim-apigatewayv2-lambda-authorizer
/**
 * Protecting a simulated HTTP API route with a Lambda REQUEST authorizer.
 */

import {
  CreateApiCommand,
  CreateAuthorizerCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type {
  SimHttpApiAuthorizerEvent,
  SimPayload2Event,
} from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();

const { FunctionArn: AuthorizerFunctionArn } = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "session-authorizer",
    Role: "arn:aws:iam::888888888888:role/AuthorizerRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimHttpApiAuthorizerEvent) => ({
        isAuthorized: event.identitySource[0] === "session=valid",
        context: { tenant: "acme" },
      })),
    },
  }),
);

const { FunctionArn } = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "account",
    Role: "arn:aws:iam::888888888888:role/AccountRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(event.requestContext.authorizer?.lambda),
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "account", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

const { AuthorizerId } = await apiGateway.createAuthorizer(
  new CreateAuthorizerCommand({
    ApiId,
    Name: "session-cookie",
    AuthorizerType: "REQUEST",
    AuthorizerUri: AuthorizerFunctionArn,
    AuthorizerPayloadFormatVersion: "2.0",
    EnableSimpleResponses: true,
    IdentitySource: ["$request.header.cookie"],
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /account",
    Target: `integrations/${IntegrationId}`,
    AuthorizationType: "CUSTOM",
    AuthorizerId,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

// Each function needs its own grant: the integration is invoked under the ARN
// of the route, and the authorizer under an ARN naming the authorizer.
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "account",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "session-authorizer",
    StatementId: "api-gateway-invoke-authorizer",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/authorizers/${AuthorizerId}`,
  }),
);

const srv = await serveSimAws({ simAws });
const url = srv.localUrl(`${ApiEndpoint}/account`);

const refused = await fetch(url, { headers: { cookie: "session=expired" } });

console.log(refused.status); // 403

const admitted = await fetch(url, { headers: { cookie: "session=valid" } });

console.log(await admitted.text()); // '{"tenant":"acme"}'

await srv.close();
```

The authorizer function is invoked once per request reaching the route. Caching starts once the
authorizer is given an `AuthorizerResultTtlInSeconds`, and AWS defaults it off the same way. See
[Caching the authorizer's decision](#caching-the-authorizers-decision).

### The event the authorizer receives

The function is invoked with the payload format 2.0 request event, plus three members of its own,
exported as `SimHttpApiAuthorizerEvent`:

```json
{
  "version": "2.0",
  "type": "REQUEST",
  "routeArn": "arn:aws:execute-api:us-east-1:888888888888:a1b2c3d4e5/$default/GET/account",
  "identitySource": ["session=valid"],
  "routeKey": "GET /account",
  "rawPath": "/account",
  "rawQueryString": "",
  "headers": { "cookie": "session=valid" },
  "requestContext": { "...": "as the integration receives it" }
}
```

`identitySource` carries the values found at the authorizer's identity sources, in the order they were
configured. The expressions that found them stay out of the event. `routeArn` names the route the
request matched, carrying the route key's path template. `GET /orders/{orderId}` is
`<apiId>/<stage>/GET/orders/{orderId}` whichever order was asked for.

There is no `body` and no `isBase64Encoded`. AWS's published example of this event carries neither, and
an authorizer cannot read the request body here or on AWS.

With `AuthorizerPayloadFormatVersion: "1.0"` the event is `SimHttpApiPayload1AuthorizerEvent`:

```json
{
  "version": "1.0",
  "type": "REQUEST",
  "methodArn": "arn:aws:execute-api:us-east-1:888888888888:a1b2c3d4e5/$default/GET/account",
  "identitySource": "session=valid",
  "authorizationToken": "session=valid",
  "resource": "/account",
  "path": "/account",
  "httpMethod": "GET",
  "headers": { "cookie": "session=valid" },
  "queryStringParameters": {},
  "pathParameters": {},
  "stageVariables": {},
  "requestContext": { "...": "as the integration receives it" }
}
```

`identitySource` and `authorizationToken` both hold the identity source values, joined with commas. A
1.0 authorizer always answers with a policy, for the ARN in `methodArn`.

### Answering with a policy

With `EnableSimpleResponses` left off, the function answers a `principalId` and an IAM policy
document, and simulated IAM evaluates it for `execute-api:Invoke` against the route ARN. That is the
same evaluation an [`AWS_IAM` route](#protecting-a-route-with-iam) goes through, with one difference.
The request has no IAM principal behind it, and the returned document is the whole decision.
`principalId` is a name the function chose for the caller, and grants no access.

```typescript
makeLambdaZipFileInput((event: SimHttpApiAuthorizerEvent) => ({
  principalId: "user-1",
  policyDocument: {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: event.identitySource[0] === "session=valid" ? "Allow" : "Deny",
        Action: "execute-api:Invoke",
        Resource: event.routeArn,
      },
    ],
  },
  context: { tenant: "acme" },
}));
```

An explicit `Deny` beats an `Allow`, and a document with no relevant `Allow` refuses the request.

### What a refused request gets back

- A request missing any configured identity source is a 401 and `{"message":"Unauthorized"}`, and the
  authorizer function is never invoked.
- `isAuthorized: false`, or a policy that refuses `execute-api:Invoke` on the route ARN, is a 403 and
  `{"message":"Forbidden"}`.
- Returning `{ "errorMessage": "Unauthorized" }` is a 401. That is the only way the authorizer
  function produces one, and it is read whichever response format the authorizer is configured for.
- A function that throws, returns a shape matching no response format, returns a policy document
  IAM cannot read, or has no invoke permission, is a 500 and `{"message":"Internal Server Error"}`.
  The caller hears no more, the way it hears no detail about a failed integration.

The integration is never invoked in any of these cases.

### The authorizer's invoke permission

The authorizer's function is invoked under
`arn:aws:execute-api:<region>:<account>:<apiId>/authorizers/<authorizerId>`. That is the `SourceArn`
AWS documents for granting API Gateway permission to invoke one. It names no stage and no route. That
is a different grant from the integration's, and a function used for both needs both.

### Caching the authorizer's decision

`AuthorizerResultTtlInSeconds` caches a decision by identity source values. AWS accepts values up to
3,600 seconds. The default of zero disables caching.

The key is the identity source values and nothing else, so one decision covers every route of the API
that uses the authorizer. Adding `$context.routeKey` as an identity source puts the route in the key.
AWS documents that for caching per route.

```typescript sim-apigatewayv2-lambda-authorizer-cache
/**
 * Caching a simulated HTTP API Lambda authorizer's decision.
 */

import {
  CreateApiCommand,
  CreateAuthorizerCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();

// An authorizer counting its own invocations, so the caller can see which
// decision served each request.
const counter = { invocations: 0 };

const { FunctionArn: AuthorizerFunctionArn } = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "session-authorizer",
    Role: "arn:aws:iam::888888888888:role/AuthorizerRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => {
        counter.invocations += 1;

        return { isAuthorized: true, context: { ...counter } };
      }),
    },
  }),
);

const { FunctionArn } = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "account",
    Role: "arn:aws:iam::888888888888:role/AccountRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(event.requestContext.authorizer?.lambda),
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "account", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

const { AuthorizerId } = await apiGateway.createAuthorizer(
  new CreateAuthorizerCommand({
    ApiId,
    Name: "session-cookie",
    AuthorizerType: "REQUEST",
    AuthorizerUri: AuthorizerFunctionArn,
    AuthorizerPayloadFormatVersion: "2.0",
    EnableSimpleResponses: true,
    IdentitySource: ["$request.header.cookie"],
    AuthorizerResultTtlInSeconds: 300,
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /account",
    Target: `integrations/${IntegrationId}`,
    AuthorizationType: "CUSTOM",
    AuthorizerId,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

for (const [FunctionName, SourceArn] of [
  ["account", `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`],
  [
    "session-authorizer",
    `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/authorizers/${AuthorizerId}`,
  ],
]) {
  await lambda.addPermission(
    new AddPermissionCommand({
      FunctionName,
      StatementId: "api-gateway-invoke",
      Action: "lambda:InvokeFunction",
      Principal: "apigateway.amazonaws.com",
      SourceArn,
    }),
  );
}

const srv = await serveSimAws({ simAws });
const url = srv.localUrl(`${ApiEndpoint}/account`);
const call = async (): Promise<unknown> => {
  const response = await fetch(url, { headers: { cookie: "session=valid" } });

  return await response.json();
};

console.log(await call()); // { invocations: 1 }
console.log(await call()); // { invocations: 1 }, held rather than asked again

// Simulated time passing the TTL drops the decision.
await simAws.clock().advanceBy({ minutes: 6 });

console.log(await call()); // { invocations: 2 }

await srv.close();
```

A refusal is held the same way an admission is, so a session the authorizer rejected stays rejected
until the TTL expires. An authorizer that could not answer at all is the exception. A function that
threw, or replied in neither format, is asked again on the next request.

Expiry is checked against the simulation's clock. `simAws.clock().advanceBy(...)` expires a decision
that was being reused a moment before, and no test has to wait.

### The context the handler receives

The `context` the authorizer returned arrives as `event.requestContext.authorizer.lambda`, with its
values as the function returned them and no stringifying on the way. An authorizer that allowed the
request and returned no context leaves `null` there, and the block still says which kind of authorizer
ran.

## The event the handler receives

The handler receives a payload format 2.0 event, exported as `SimPayload2Event`:

```json
{
  "version": "2.0",
  "routeKey": "$default",
  "rawPath": "/orders",
  "rawQueryString": "limit=10",
  "headers": { "host": "...", "x-forwarded-proto": "https" },
  "queryStringParameters": { "limit": "10" },
  "cookies": ["session=abc"],
  "requestContext": {
    "accountId": "anonymous",
    "apiId": "a1b2c3d4e5",
    "domainName": "a1b2c3d4e5.execute-api.eu-west-1.amazonaws.com",
    "domainPrefix": "a1b2c3d4e5",
    "http": {
      "method": "GET",
      "path": "/orders",
      "protocol": "HTTP/1.1",
      "sourceIp": "127.0.0.1",
      "userAgent": "..."
    },
    "requestId": "...",
    "routeKey": "$default",
    "stage": "$default",
    "time": "02/Aug/2026:11:00:00 +0000",
    "timeEpoch": 1785668400000
  },
  "isBase64Encoded": false
}
```

An empty field is left out of the event, as real API Gateway leaves it out. `cookies`,
`queryStringParameters`, `body`, `pathParameters` and `stageVariables` are absent when the request has
nothing for them. `rawQueryString` is the exception and is always present, as an empty string when
there was no query.

Repeated query parameters are joined with commas. Cookies travel in `cookies`, with no `cookie`
header. A body is passed through as text for a text content type and base64-encoded otherwise, with
`isBase64Encoded` saying which happened.

The headers API Gateway sets itself replace whatever the client sent under those names. `host` is the
API's own hostname, in place of the localhost one the request arrived at. `x-forwarded-proto` is
`https`, `x-forwarded-port` is `443`, `x-forwarded-for` and `requestContext.http.sourceIp` are
`127.0.0.1`, and `x-amzn-trace-id` carries an X-Ray-shaped id that no trace exists for.

The stage's variables, when it has any, reach the handler as `event.stageVariables`.

### Payload format 1.0

An integration with `PayloadFormatVersion: "1.0"` sends a `SimHttpApiPayload1Event`. It is close to the
event a REST API sends. The path template is in `resource`, repeated headers and query parameters are
in `multiValueHeaders` and `multiValueQueryStringParameters`, and an empty field is `null`.

`requestContext.authorizer` holds the `claims` and `scopes` of a JWT, both `null` on an open route. A
Lambda authorizer's `principalId` and the members of its context are in the same block. `path` keeps
the base path of an API mapping.

### Making one without an API

A test of the integration handler on its own, with no API in front of it, still has to pass it a
whole event. `httpApiProxyEventFactory` makes one, so such a test says what the request was and
nothing else:

```typescript sim-http-api-proxy-event-factory
/**
 * Making an HTTP API invocation event to call an integration handler with.
 */

import { VariantFactory } from "@kensio/part-factory";

import {
  httpApiProxyEventFactory,
  type SimPayload2Event,
} from "@kensio/yulin/apigatewayv2";

function ordersHandler(event: SimPayload2Event): string {
  return `${event.requestContext.http.method} ${event.pathParameters?.["orderId"] ?? "all"}`;
}

// A request naming only its route: the method and path come from the route key.
const listing = httpApiProxyEventFactory.make({ routeKey: "GET /orders" });

// GET all
console.log(ordersHandler(listing));

// A request to a parameterised route says the concrete path and what the route
// captured from it.
const orderRequestFactory = new VariantFactory(httpApiProxyEventFactory, {
  routeKey: "GET /orders/{orderId}",
});

const order = orderRequestFactory.make({
  rawPath: "/orders/YL-1",
  pathParameters: { orderId: "YL-1" },
});

// GET YL-1
console.log(ordersHandler(order));
```

The defaults describe an unauthorized `GET /` reaching the API's default stage, down to the headers
API Gateway sets itself. The route key and the request agree whichever a test gives. An event for
`rawPath: "/orders"` is one for the `GET /orders` route, and an event for `routeKey: "POST /orders"`
is a POST to `/orders`. A route key whose path is a template captures nothing on its own. An event for
a parameterised route says the concrete path and its `pathParameters` itself, as above.

`requestContext.authorizer` is absent, as it is for a route with no authorizer. Adding it is how a
test describes a request that has been through one: `{ jwt: { claims, scopes } }` for a
[Cognito user pool](#protecting-a-route-with-a-cognito-user-pool), `{ iam: { ... } }` for
[IAM](#protecting-a-route-with-iam), and `{ lambda: { ... } }` for a
[Lambda authorizer](#protecting-a-route-with-a-lambda-authorizer). A Lambda authorizer's own event
is a different shape, `SimHttpApiAuthorizerEvent`, and has no factory.

The [event factories page](https://yulinsim.dev/factories/ "Test factories for AWS event shapes usage docs")
covers what the factories have in common. A Function URL invocation is the same event from a different
endpoint, and has
[its own factory](https://yulinsim.dev/services/lambda/#making-an-invocation-event-without-a-request "Simulated Lambda usage docs").

## The response the handler returns

A result with `statusCode` becomes the HTTP response. `headers` are sent as response headers,
`cookies` become `set-cookie` headers and an omitted body stays empty.

A handler returning anything else produces a 200 whose body is that value as JSON. That includes an
object with no `statusCode` in it. A handler returning `{ body: "hi" }` produces a 200 whose body is
the JSON `{"body":"hi"}` with `content-type: application/json`. Real API Gateway does the same.

A payload format 1.0 handler has to return a `statusCode`. Any other result is a 500. It sends a header
more than once with `multiValueHeaders`.

## Reading an API back

`GetApisCommand`, `GetIntegrationsCommand`, `GetRoutesCommand` and `GetStagesCommand` list the API's
resources. Each command returns all results because pagination is unsupported.

```typescript sim-apigatewayv2-list-resources
/**
 * Listing what a simulated HTTP API has.
 */

import {
  CreateApiCommand,
  CreateStageCommand,
  GetApisCommand,
  GetStagesCommand,
} from "@aws-sdk/client-apigatewayv2";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const apiGateway = simAws.apiGatewayV2();

const { ApiId } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
);

await apiGateway.createStage(
  new CreateStageCommand({
    ApiId,
    StageName: "$default",
    AutoDeploy: true,
    StageVariables: { catalogue: "v2" },
  }),
);

const apis = await apiGateway.getApis(new GetApisCommand({}));

console.log(apis.Items.map((api) => api.Name));

const stages = await apiGateway.getStages(new GetStagesCommand({ ApiId }));

console.log(stages.Items[0]?.StageVariables);
```

## Deleting what an API has

`DeleteRouteCommand`, `DeleteIntegrationCommand` and `DeleteStageCommand` remove one resource. A
deleted route stops matching. Deleting a stage removes its URL while leaving the API's routes
available through other stages.

An integration a route still points at cannot be deleted. That is a `BadRequestException` naming the
routes in the way, as it is on real AWS, and an API comes apart routes first and then the integrations
behind them. Deleting a route leaves its integration in place, since an integration outlives the
routes pointing at it.

```typescript sim-apigatewayv2-delete-resources
/**
 * Deleting a route, an integration and a stage from a simulated HTTP API.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
  DeleteIntegrationCommand,
  DeleteRouteCommand,
  DeleteStageCommand,
  GetIntegrationsCommand,
  GetRoutesCommand,
} from "@aws-sdk/client-apigatewayv2";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const apiGateway = simAws.apiGatewayV2();

const { ApiId } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: "arn:aws:lambda:eu-west-2:111111111111:function:orders",
    PayloadFormatVersion: "2.0",
  }),
);

const { RouteId } = await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /orders",
    Target: `integrations/${IntegrationId}`,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

// The route comes off first, since the integration cannot be deleted while
// anything still targets it.
await apiGateway.deleteRoute(new DeleteRouteCommand({ ApiId, RouteId }));

await apiGateway.deleteIntegration(
  new DeleteIntegrationCommand({ ApiId, IntegrationId }),
);

await apiGateway.deleteStage(
  new DeleteStageCommand({ ApiId, StageName: "dev" }),
);

const routes = await apiGateway.getRoutes(new GetRoutesCommand({ ApiId }));
const integrations = await apiGateway.getIntegrations(
  new GetIntegrationsCommand({ ApiId }),
);

console.log(routes.Items.length, integrations.Items.length);
```

`DeleteApiCommand` deletes the API and all of its resources.

## Changing an API

`UpdateApiCommand` changes the `Name`, `Description`, `DisableExecuteApiEndpoint` and
`CorsConfiguration` it names, and keeps the rest. A `CorsConfiguration` replaces the previous one
whole. `DeleteCorsConfigurationCommand` removes it.

## Answering cross-origin requests

An API with a `CorsConfiguration` answers a browser's preflight request itself and adds the CORS
headers to what an integration returns.

```typescript sim-apigatewayv2-cors
/**
 * Answering a browser's preflight request from a simulated HTTP API.
 */

import {
  CreateApiCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";

import { SimAws } from "@kensio/yulin";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "orders",
    ProtocolType: "HTTP",
    CorsConfiguration: {
      AllowOrigins: ["https://app.example.com"],
      AllowMethods: ["GET", "POST"],
      AllowHeaders: ["authorization", "content-type"],
      MaxAge: 300,
    },
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

const srv = await serveSimAws({ simAws });

const preflight = await fetch(srv.localUrl(`${ApiEndpoint}/orders`), {
  method: "OPTIONS",
  headers: {
    origin: "https://app.example.com",
    "access-control-request-method": "POST",
  },
});

console.log(preflight.status); // 204
console.log(preflight.headers.get("access-control-allow-methods")); // "GET,POST"

await srv.close();
```

An `AllowOrigins` entry is an exact origin, `*`, `https://*` or `http://*`. An origin outside the list
gets the same response without the CORS headers, and the browser refuses it.

The configuration replaces every CORS header the integration returns. An API with no configuration
passes the integration's own headers through.

A route that takes `OPTIONS` takes the preflight as well. That includes a `$default` route and an
`ANY` route. When such a route has an authorizer, the preflight is refused for want of credentials
and the browser never sends the request. Add an `OPTIONS /{proxy+}` route with no authorizer to
answer it, as [AWS advises](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-cors.html).

## Turning the generated endpoint off

`DisableExecuteApiEndpoint: true` stops the generated endpoint serving. That is how an API reachable
only through a custom domain is configured. It takes the generated hostname out of the set of
hostnames the API answers on, and a request to it gets the same 403 any unserved `Host` gets (see
[Which hostnames an API answers on](#which-hostnames-an-api-answers-on)). AWS publishes neither the
status nor the body for that case, so both are what a disabled endpoint was observed to answer.

## Serving an API on a custom domain name

`CreateDomainNameCommand` creates a custom domain. `CreateApiMappingCommand` maps a base path to an
API stage. A domain with no mapping returns 404.

An empty `ApiMappingKey` maps the root of the domain. Every request reaching the domain goes to that
API, with the path as the client sent it. A non-empty key is one or more path segments (`orders`,
`orders/v1`), and those segments come off the front of the path before route selection sees it. A
request to `/orders/pets/6` under the key `orders` matches the route `GET /pets/{petId}`.

The mapping names the stage. A request through a custom domain never goes through stage selection,
so an API whose only stage is `dev` is served at the root of its domain with no `dev` segment in the
path. The generated endpoint still wants that segment.

A WebSocket API can be mapped too. See
[A WebSocket API on a custom domain name](#a-websocket-api-on-a-custom-domain-name).

Where two mappings both match, the longest base path wins. A domain mapping both its root and
`orders` serves `/orders/6` from the `orders` mapping and everything else from the root one.

The base path does not reach the handler. AWS documents `rawPath` in a payload format 2.0 event as
not carrying the API mapping value, and points a handler that needs the whole path at payload format
1.0 and its `path` field. A request to `/orders/pets/6` under the key `orders` reports `/pets/6`, and
a request to `/orders` itself reports `/`. A named stage's own segment behaves the other way and is
reported, so the two are not the same rule.

`requestContext.domainName` is the custom domain and `domainPrefix` is its first label, so a handler
behind `api.example.com` reads `api` where one behind the generated endpoint reads the API id.

```typescript sim-apigatewayv2-custom-domain
/**
 * Serving a simulated HTTP API on a custom domain name and API mapping.
 */

import {
  CreateApiCommand,
  CreateApiMappingCommand,
  CreateDomainNameCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "pets",
    Role: "arn:aws:iam::111111111111:role/PetsRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          rawPath: event.rawPath,
          routeKey: event.routeKey,
          stage: event.requestContext.stage,
          domainName: event.requestContext.domainName,
        }),
      })),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId } = await apiGateway.createApi(
  new CreateApiCommand({ Name: "pets", ProtocolType: "HTTP" }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
    PayloadFormatVersion: "2.0",
  }),
);

await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "GET /pets/{petId}",
    Target: `integrations/${IntegrationId}`,
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "pets",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

await apiGateway.createDomainName(
  new CreateDomainNameCommand({ DomainName: "api.example.test" }),
);

await apiGateway.createApiMapping(
  new CreateApiMappingCommand({
    DomainName: "api.example.test",
    ApiId,
    Stage: "dev",
    ApiMappingKey: "orders",
  }),
);

const srv = await serveSimAws({ simAws });

const response = await fetch(
  srv.localUrl("https://api.example.test/orders/pets/6"),
);

console.log(await response.json());

await srv.close();
```

### The two names a domain has

API Gateway gives the domain a regional endpoint of its own alongside the name it was created with.
`DomainNameConfigurations[0].ApiGatewayDomainName` reports it, in the shape
`d-<id>.execute-api.<region>.amazonaws.com`, and the domain answers there too. That is the published
address. A CloudFront Origin points at it directly, and a Route53 record points the custom domain
name at it.

A record for the custom domain name decides where that name goes, as it does on AWS. A distribution
serving `www.example.com` through an alias record keeps it after an API is given `www.example.com` as
a custom domain, and requests to the domain's regional endpoint carry on reaching the API. Where a
simulated hosted zone holds no record for the custom domain name, the name reaches the domain. That
is how a test that creates only a domain reaches it.

### Which hostnames an API answers on

An API answers on the endpoint API Gateway generated for it and on the domains mapped to it. A
request carrying any other `Host` gets a 403 and `{"message":"Forbidden"}`, before the route's
authorizer runs.

That refusal is what a CloudFront behaviour whose cache key holds `host` produces on real AWS.
Everything in a cache key is forwarded to the origin, and the API is then handed the viewer's
hostname. The 403 carries `x-amzn-errortype: ForbiddenException` and `x-amzn-requestid`. CloudFront's
own refusal to reach an origin carries `apigw-requestid` instead, and those two headers are how the
pair were told apart against real AWS. Simulated CloudFront always sends the Origin's own domain
(see the [CloudFront limitations](https://yulinsim.dev/services/cloudfront/#limitations)), so
reaching this refusal here means calling the API on a hostname of your own. A Route53 CNAME pointing
at the generated endpoint does it.

A custom domain of that hostname makes no difference to it. The record still decides where the name
goes, and a record pointing at the generated endpoint sends the request to an API answering on its
own hostname. Point the record at the domain's regional endpoint to reach the mappings behind it.

### Deleting a domain name and its mappings

`DeleteDomainNameCommand` takes the domain and its mappings away, and its hostname stops resolving.
The APIs it mapped carry on serving their generated endpoints.

`DeleteApiCommand` takes the mappings pointing at the deleted API with it. A base path that used to
reach it answers 404, and the domain keeps whatever else it maps.

## Importing an OpenAPI definition

`ImportApiCommand` takes a serialised OpenAPI 3.0 document and creates the API, one route and one
integration per operation, and one authorizer per security scheme an operation names. The route
key is the operation key uppercased and the path taken unchanged, since OpenAPI path templating is
already API Gateway's path parameter syntax.

An import creates no stage. `CreateStageCommand` or an `AWS::ApiGatewayV2::Stage` is still declared
separately, and an imported API with no stage answers 404.

```typescript sim-apigatewayv2-openapi
/**
 * Creating a simulated HTTP API from an OpenAPI 3 definition.
 */

import {
  CreateStageCommand,
  GetRoutesCommand,
  ImportApiCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimPayload2Event } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimPayload2Event) => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        body: `order ${event.pathParameters?.["orderId"] ?? "none"}`,
      })),
    },
  }),
);

const openApi = {
  openapi: "3.0.1",
  info: { title: "orders", version: "1.0" },
  paths: {
    "/orders/{orderId}": {
      get: {
        // Ignored, as on AWS: HTTP APIs do no request validation.
        responses: { "200": { description: "200 response" } },
        "x-amazon-apigateway-integration": {
          type: "aws_proxy",
          httpMethod: "POST",
          uri:
            `arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/` +
            `${FunctionArn}/invocations`,
          payloadFormatVersion: "2.0",
        },
      },
    },
  },
};

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.importApi(
  new ImportApiCommand({ Body: JSON.stringify(openApi) }),
);

const routes = await apiGateway.getRoutes(new GetRoutesCommand({ ApiId }));

console.log(routes.Items[0]?.RouteKey); // "GET /orders/{orderId}"

// An import creates no stage, so the API answers 404 until one is created.
await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "orders",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*/*`,
  }),
);

const srv = await serveSimAws({ simAws });

const response = await fetch(srv.localUrl(`${ApiEndpoint}/orders/42`));

console.log(await response.text()); // "order 42"

await srv.close();
```

The API is named by `info.title`. `uri` is read as either the long
`arn:aws:apigateway:<region>:lambda:path/2015-03-31/functions/<function-arn>/invocations` form above
or as the bare function ARN.

An integration of type `http_proxy` forwards to the URL in its `uri`. Its `httpMethod` is the method
the endpoint is called with, and is required.

### Members that are ignored

AWS sorts what an import finds into three categories, and the third is valid OpenAPI that HTTP APIs
leave unsupported. AWS ignores it silently, and so does this: `requestBody`, the content schemas under
`responses`, `components.schemas`, and an operation's `parameters`, `summary`, `description` and
`tags`. HTTP APIs perform no request validation, so a request whose body contradicts a declared
schema still reaches the handler.

Everything else the document carries and this simulation cannot apply is refused, naming the JSON
pointer of the member, such as
`#/paths/~1orders~1{orderId}/get/x-amazon-apigateway-integration/payloadFormatVersion`.

### A shared integration or authorizer

An operation's `x-amazon-apigateway-integration` may be a reference into
`components.x-amazon-apigateway-integrations`:

```json
{
  "get": {
    "x-amazon-apigateway-integration": {
      "$ref": "#/components/x-amazon-apigateway-integrations/orders"
    }
  }
}
```

The referenced definition is created once and shared by every operation naming it. A `$ref` anywhere
else is refused, naming the pointer it holds.

### Protecting an imported route

A security scheme of type `oauth2` carrying an `x-amazon-apigateway-authorizer` with `type: "jwt"`
becomes a JWT authorizer. The scheme key is the authorizer's name, one authorizer is created per
scheme, and an operation naming it gets `AuthorizationType: "JWT"` with the requirement's scope list
as its `AuthorizationScopes`. An operation with no `security` is open.

```json
{
  "components": {
    "securitySchemes": {
      "pool-authorizer": {
        "type": "oauth2",
        "x-amazon-apigateway-authorizer": {
          "type": "jwt",
          "identitySource": "$request.header.Authorization",
          "jwtConfiguration": {
            "issuer": "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_abc",
            "audience": ["3n4b5..."]
          }
        }
      }
    }
  }
}
```

A security scheme of type `apiKey` carrying an `x-amazon-apigateway-authorizer` with
`type: "request"` becomes a Lambda `REQUEST` authorizer, and an operation naming it gets
`AuthorizationType: "CUSTOM"`. The scheme's own `name` and `in` are read by AWS for the OpenAPI
document to be valid, and `identitySource` is what decides where the values come from, here as there.

```json
{
  "components": {
    "securitySchemes": {
      "session-authorizer": {
        "type": "apiKey",
        "name": "cookie",
        "in": "header",
        "x-amazon-apigateway-authorizer": {
          "type": "request",
          "identitySource": "$request.header.cookie",
          "authorizerUri": "arn:aws:lambda:us-east-1:111111111111:function:session-authorizer",
          "authorizerPayloadFormatVersion": "2.0",
          "enableSimpleResponses": true,
          "authorizerResultTtlInSeconds": 300
        }
      }
    }
  }
}
```

A scheme whose type and whose authorizer disagree, such as a `jwt` authorizer under `apiKey`, is
refused naming the extension's own `type`.

`identitySource` is the comma-separated string a document writes. A JWT authorizer takes one entry
and a value carrying more is refused, as more than one `IdentitySource` is on `CreateAuthorizer`. A
`REQUEST` authorizer takes every entry the string names, and requires a request to carry all of them.

## WebSocket APIs

`CreateApiCommand` with a `ProtocolType` of `WEBSOCKET` creates a WebSocket API. It has a `wss://`
endpoint and needs a `RouteSelectionExpression`. Integrations, routes and stages are made with the
same commands as an HTTP API's.

`SimAwsHttp.connectWebSocket` connects a client to the API in the same process. The promise it
returns resolves once the `$connect` route has accepted the client.

```typescript sim-apigatewayv2-web-socket
/**
 * Sending a message through a simulated WebSocket API to a Lambda function.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimWebSocketEvent } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "chat",
    Role: "arn:aws:iam::111111111111:role/ChatRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimWebSocketEvent) => {
        const { routeKey, eventType, connectionId } = event.requestContext;
        console.log(routeKey, eventType, connectionId);

        return { statusCode: 200 };
      }),
    },
  }),
);

const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
  }),
);

for (const RouteKey of ["$connect", "sendMessage", "$disconnect"]) {
  await apiGateway.createRoute(
    new CreateRouteCommand({
      ApiId,
      RouteKey,
      Target: `integrations/${IntegrationId}`,
    }),
  );
}

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "chat",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*`,
  }),
);

const http = new SimAwsHttp({ simAws });
const socket = await http.connectWebSocket(`${ApiEndpoint}/dev`);

await socket.send(JSON.stringify({ action: "sendMessage", text: "hello" }));
await socket.close();
```

The URL names the stage in its path. `connectWebSocket` also takes `headers` and `protocols` for the
upgrade request. `send` resolves when the route's function has finished. `close` resolves when the
`$disconnect` function has. The socket collects what the API sends it in `socket.messages`, and
`socket.connectionId` is the id the handler sees in its events.

### Which route a message takes

The route selection expression is evaluated against each message, and the result is looked up among
the route keys. These are the results for the message
`{"service":"chat","action":"join","data":{"room":"room1234"}}`.

| Expression                                           | Result      |
| ---------------------------------------------------- | ----------- |
| `$request.body.action`                               | `join`      |
| `${request.body.action}`                             | `join`      |
| `${request.body.service}/${request.body.action}`     | `chat/join` |
| `${request.body.action}-${request.body.invalidPath}` | `join-`     |
| `action`                                             | `action`    |
| `\$default`                                          | `$default`  |

A message goes to `$default` when it is not JSON or when no route has the key. With no `$default`
route, the client is sent an error and stays connected.

### Replying with a route response

A route is one-way until it has a route response. `CreateRouteResponse` with the key `$default` makes
it two-way, and the `body` its function returns is then sent to the client. The function can also
[post to the connection](#sending-messages-to-clients), on a route of either kind.

A `MOCK` integration takes a message without a function. This API has one behind its `ping` route.

```typescript sim-apigatewayv2-web-socket-route-response
/**
 * Replying to a WebSocket client with what a route's function returns.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateRouteResponseCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const apiGateway = simAws.apiGatewayV2();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "status",
    Role: "arn:aws:iam::111111111111:role/StatusRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => ({
        statusCode: 200,
        body: "online",
      })),
    },
  }),
);

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);
await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "status",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*`,
  }),
);

const lambda = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
  }),
);
const { RouteId } = await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "status",
    Target: `integrations/${lambda.IntegrationId}`,
  }),
);
await apiGateway.createRouteResponse(
  new CreateRouteResponseCommand({
    ApiId,
    RouteId,
    RouteResponseKey: "$default",
  }),
);

const mock = await apiGateway.createIntegration(
  new CreateIntegrationCommand({ ApiId, IntegrationType: "MOCK" }),
);
await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "ping",
    Target: `integrations/${mock.IntegrationId}`,
  }),
);
await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
  `${ApiEndpoint}/dev`,
);
await socket.send(JSON.stringify({ action: "status" }));
await socket.send(JSON.stringify({ action: "ping" }));

console.log(socket.messages); // ["online"]
```

The body is sent whatever the `statusCode` is. A result with no `statusCode`, a body that is not a
string or a body over the [message size limit](#connection-and-message-limits) sends the client an
`Internal server error` message. A result with no body sends nothing.

A mock integration always succeeds, and it accepts the client when it is behind `$connect`.

### Accepting and refusing a connection

An API with no `$connect` route accepts every client. When there is one, its function runs first and
the connection opens only if it returns a `statusCode` in the 200s. Otherwise `connectWebSocket`
rejects with a `SimAwsWebSocketRefused` carrying the `statusCode` and `body` of the response.

| Cause                                                 | Status              |
| ----------------------------------------------------- | ------------------- |
| The function returned an error status                 | The one it returned |
| The function threw, or returned no `statusCode`       | 502                 |
| The function is missing, or the API may not invoke it | 500                 |
| The stage's throttle refused the connection           | 429                 |
| The URL reaches no stage, or the endpoint is disabled | 403                 |
| The route's authorization refused the client          | 401, 403 or 500     |

A client offering subprotocols expects one back. The `$connect` function accepts one by returning it
in a `Sec-WebSocket-Protocol` header, and `socket.protocol` then has it.

### Authorizing clients with a Lambda function

A `REQUEST` authorizer decides who may connect. Its function runs before the `$connect` function and
returns a `principalId`, an IAM policy and an optional `context`. The policy has to allow
`execute-api:Invoke` on the event's `methodArn`, which ends in `/<stage>/$connect`.

This authorizer reads a token from the query string, because a browser cannot set headers on a
WebSocket.

```typescript sim-apigatewayv2-web-socket-authorizer
/**
 * Admitting a WebSocket client with a good token, and refusing the others.
 */

import {
  CreateApiCommand,
  CreateAuthorizerCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type {
  SimWebSocketAuthorizerEvent,
  SimWebSocketEvent,
} from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimAwsHttp, SimAwsWebSocketRefused } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();
const apiGateway = simAws.apiGatewayV2();

const authorizer = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "chat-authorizer",
    Role: "arn:aws:iam::111111111111:role/ChatRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimWebSocketAuthorizerEvent) => ({
        principalId: "user-1",
        policyDocument: {
          Version: "2012-10-17",
          Statement: [
            {
              Effect:
                event.queryStringParameters["token"] === "good-token"
                  ? "Allow"
                  : "Deny",
              Action: "execute-api:Invoke",
              Resource: event.methodArn,
            },
          ],
        },
        context: { room: "lobby" },
      })),
    },
  }),
);
const chat = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "chat",
    Role: "arn:aws:iam::111111111111:role/ChatRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimWebSocketEvent) => {
        console.log(event.requestContext.authorizer);
        // { room: "lobby", principalId: "user-1" }

        return { statusCode: 200 };
      }),
    },
  }),
);

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);
const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: chat.FunctionArn,
  }),
);
const { AuthorizerId } = await apiGateway.createAuthorizer(
  new CreateAuthorizerCommand({
    ApiId,
    Name: "token",
    AuthorizerType: "REQUEST",
    AuthorizerUri: authorizer.FunctionArn,
    IdentitySource: ["route.request.querystring.token"],
  }),
);
await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "$connect",
    Target: `integrations/${IntegrationId}`,
    AuthorizationType: "CUSTOM",
    AuthorizerId,
  }),
);
await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

const apiArn = `arn:aws:execute-api:us-east-1:888888888888:${ApiId}`;
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "chat-authorizer",
    StatementId: "authorizer-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `${apiArn}/authorizers/${AuthorizerId}`,
  }),
);
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "chat",
    StatementId: "connect-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `${apiArn}/*/$connect`,
  }),
);

const http = new SimAwsHttp({ simAws });

const socket = await http.connectWebSocket(
  `${ApiEndpoint}/dev?token=good-token`,
);
console.log(socket.isOpen);
// true

try {
  await http.connectWebSocket(`${ApiEndpoint}/dev?token=other`);
} catch (error) {
  if (error instanceof SimAwsWebSocketRefused) {
    console.log(error.statusCode);
    // 403
  }
}
```

The function runs once for each connection, and AWS caches no result for a WebSocket API. Every
event of the connection has the `context` and `principalId` in `requestContext.authorizer`, with each
value as a string.

An identity source is `route.request.header.<name>`, `route.request.querystring.<name>` or
`stageVariables.<name>`. A client missing any of them, or sending an empty value, is refused before the
function is invoked.

| Cause                                                                     | Status |
| ------------------------------------------------------------------------- | ------ |
| An identity source is missing                                             | 401    |
| The function failed with the message `Unauthorized`                       | 401    |
| The policy denies the route, or does not allow it                         | 403    |
| The function threw, is missing, or the API may not invoke it              | 500    |
| The result has no `principalId` or readable policy, or a nested `context` | 500    |

Only `$connect` takes authorization. `CreateRoute` refuses an authorizer on any other route.

### Authorizing clients with IAM

A `$connect` route with an `AuthorizationType` of `AWS_IAM` opens for a signed caller whose policies
allow `execute-api:Invoke` on `<api-id>/<stage>/$connect`. The caller has to belong to the API's own
Account. A client signs the headers of the upgrade request, or connects to a presigned `wss://` URL as
a browser has to. In a test, the `x-sim-aws-caller` header names a caller without a signature. See
[Signed requests](https://yulinsim.dev/services/iam/#signed-requests).

An unsigned client is refused with a 403 and the message `Missing Authentication Token`. A caller
without permission gets a 403 naming the caller, the action and the route. The events of an admitted
client have the caller's `userArn`, `accountId` and `accessKey` in `requestContext.identity`.

### Connecting from a browser or another process

`serveSimAws` accepts WebSocket connections for the APIs in the simulation. A browser, the `WebSocket`
in Node.js and `wscat` can all connect. The server needs the [`ws`](https://github.com/websockets/ws)
package in your project (an optional peer dependency, loaded for the first client that connects).

```bash
npm install --save-dev ws
```

`srv.localUrl` turns the URL of a stage into the `ws://` URL to connect to.

```typescript sim-apigatewayv2-web-socket-localhost
/**
 * Connecting to a simulated WebSocket API served on localhost.
 */

import {
  CreateApiCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";

import { SimAws } from "@kensio/yulin";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);
await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

const srv = await serveSimAws({ simAws, port: 8787 });
const url = srv.localUrl(`${ApiEndpoint}/dev`);

console.log(url.href);
// ws://<api-id>.execute-api.us-east-1.sim-aws.localhost:8787/dev

const socket = new WebSocket(url);
socket.addEventListener("open", () => {
  socket.send(JSON.stringify({ action: "sendMessage", text: "hello" }));
});
socket.addEventListener("message", ({ data }) => {
  // This API has no route for the message, and the client is told so.
  console.log(data); // {"message":"Forbidden", ...}
  socket.close();
});
socket.addEventListener("close", () => {
  void srv.close();
});
```

These connections and the in-process ones run the same routes, with the same permissions and events. A
message posted through `@connections` reaches either kind of client.

A refused client gets an HTTP error in place of the upgrade, with the status and body described in
[Accepting and refusing a connection](#accepting-and-refusing-a-connection). Browsers hide both from
the page and report a failed connection. `wscat` prints the status.

A client that sends a binary message is disconnected with code 1003, as it is on AWS. `srv.close()`
closes every client with code 1001 and runs the `$disconnect` route for each.

### Connection and message limits

API Gateway closes a connection in these cases, and the `$disconnect` route runs for each.

| Cause                                                 | Close code |
| ----------------------------------------------------- | ---------- |
| No message in either direction for 10 minutes         | 1001       |
| The connection has been open for 2 hours              | 1001       |
| The client sent a message over 128 KB (131,072 bytes) | 1009       |

The two time limits run on the simulation's clock. A test advances the clock to reach them.

```typescript
await simAws.clock().advanceBy({ minutes: 10 });

console.log(socket.closed); // { code: 1001, reason: "Going away" }
```

A message from the client, a posted message and a route's reply all start the 10 minutes again. The 2
hours never start again. A served connection has the same limits, in real time until a test moves the
clock.

### The permission for each route

Each route needs its own permission to invoke its function. The source ARN is
`arn:aws:execute-api:<region>:<account>:<api-id>/<stage>/<route-key>`. A permission for
`<api-id>/*$connect`, the form CDK writes, allows the `$connect` route on every stage. An authorizer's
function needs one for `<api-id>/authorizers/<authorizer-id>`.

### Sending messages to clients

A handler sends to a client with an `ApiGatewayManagementApiClient`. The client's `endpoint` names
the API and the stage, and the event has both in `requestContext`. `PostToConnection` sends a
message, `GetConnection` describes the connection, and `DeleteConnection` closes it and runs the
`$disconnect` route.

This handler keeps the id of every connected client in DynamoDB. It confirms each message to the
client that sent it, and passes the message on to all the others.

```typescript sim-apigatewayv2-web-socket-broadcast
/**
 * Replying to a WebSocket client and broadcasting to the others.
 */

import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  CreateTableCommand,
  DeleteItemCommand,
  DynamoDBClient,
  paginateScan,
  PutItemCommand,
} from "@aws-sdk/client-dynamodb";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimWebSocketEvent } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimSdk } from "@kensio/yulin/sdk";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const simSdk = new SimSdk({ simAws });
simSdk.intercept(DynamoDBClient);
simSdk.intercept(ApiGatewayManagementApiClient);

const TableName = "connections";
const dynamoDb = new DynamoDBClient({ region: "us-east-1" });

const handler = async (
  event: SimWebSocketEvent,
): Promise<{ statusCode: number }> => {
  const { connectionId, domainName, routeKey, stage } = event.requestContext;
  const Key = { connectionId: { S: connectionId } };

  if (routeKey === "$connect") {
    await dynamoDb.send(new PutItemCommand({ TableName, Item: Key }));
  } else if (routeKey === "$disconnect") {
    await dynamoDb.send(new DeleteItemCommand({ TableName, Key }));
  } else if ("body" in event) {
    const management = new ApiGatewayManagementApiClient({
      region: "us-east-1",
      endpoint: `https://${domainName}/${stage}`,
    });
    const pages = paginateScan({ client: dynamoDb }, { TableName });

    for await (const { Items = [] } of pages) {
      for (const { connectionId: item } of Items) {
        const Data = item?.S === connectionId ? "sent" : event.body;

        await management.send(
          new PostToConnectionCommand({ ConnectionId: item?.S, Data }),
        );
      }
    }
  }

  return { statusCode: 200 };
};

await simAws.dynamoDb().createTable(
  new CreateTableCommand({
    TableName,
    AttributeDefinitions: [
      { AttributeName: "connectionId", AttributeType: "S" },
    ],
    KeySchema: [{ AttributeName: "connectionId", KeyType: "HASH" }],
    BillingMode: "PAY_PER_REQUEST",
  }),
);

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ChatRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { Service: "lambda.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      ],
    }),
  }),
);

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "chat",
    Role: Role.Arn,
    Code: { ZipFile: makeLambdaZipFileInput(handler) },
  }),
);

const apiGateway = simAws.apiGatewayV2();
const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);
const apiArn = `arn:aws:execute-api:us-east-1:${simAws.defaultAccountId}:${ApiId}`;

// The function's role can post to this API's connections and use the table.
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "ChatRole",
    PolicyName: "chat",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: "execute-api:ManageConnections",
          Resource: `${apiArn}/dev/POST/@connections/*`,
        },
        {
          Effect: "Allow",
          Action: ["dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:Scan"],
          Resource: "arn:aws:dynamodb:us-east-1:*:table/connections",
        },
      ],
    }),
  }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
  }),
);

for (const RouteKey of ["$connect", "$disconnect", "$default"]) {
  await apiGateway.createRoute(
    new CreateRouteCommand({
      ApiId,
      RouteKey,
      Target: `integrations/${IntegrationId}`,
    }),
  );
}

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);
await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "chat",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `${apiArn}/*`,
  }),
);

const http = new SimAwsHttp({ simAws });
const sender = await http.connectWebSocket(`${ApiEndpoint}/dev`);
const reader = await http.connectWebSocket(`${ApiEndpoint}/dev`);

await sender.send("hello everyone");

console.log(sender.messages); // ["sent"]
console.log(reader.messages); // ["hello everyone"]
```

A connection that has closed answers with a `GoneException` (status 410), and so does an id that
never existed. A client is connected once its `$connect` function has returned. Posting to
it from inside that function gets a `GoneException` too. A message over 128 KB is refused with a
`PayloadTooLargeException` (status 413).

The same operations are served over HTTP. A SigV4-signed `POST`, `GET` or `DELETE` to
`/<stage>/@connections/<connection-id>` on the API's endpoint does what the SDK command does. The
connection id ends in `=`. URL-encode it in the path. A function whose package
[bundles the SDK](https://yulinsim.dev/services/lambda/#function-code-that-bundles-the-sdk) reaches
the API this way as well.

### The permission to manage connections

The caller needs `execute-api:ManageConnections`. Without it, the request fails with a
`ForbiddenException` (status 403) whose message names the caller and the resource. The resource is
`arn:aws:execute-api:<region>:<account>:<api-id>/<stage>/<method>/@connections/{connectionId}`, where
`{connectionId}` is literal text. AWS's own error messages name the resource in that form.

A policy ending in `/@connections/*` matches every connection. CDK's `grantManagementApiAccess`
writes `<api-id>/<stage>/*/@connections/*`. A policy naming one connection id matches nothing.

The endpoint decides which API is managed, whatever account and region the client is configured for.
A caller from another account is refused, because a WebSocket API has no resource policy to admit it
with. It can assume a role in the API's account.

### A WebSocket API on a custom domain name

`CreateApiMapping` maps a stage of a WebSocket API to a
[custom domain name](#serving-an-api-on-a-custom-domain-name), at the root or under a base path. A
client connects to that path with no stage name after it.

```typescript
await apiGateway.createDomainName(
  new CreateDomainNameCommand({ DomainName: "chat.example.com" }),
);
await apiGateway.createApiMapping(
  new CreateApiMappingCommand({
    DomainName: "chat.example.com",
    ApiId,
    Stage: "dev",
    ApiMappingKey: "live",
  }),
);

const socket = await http.connectWebSocket("wss://chat.example.com/live");
```

The `@connections` API is served there too. The `endpoint` of a management client for this API is
`https://chat.example.com/live`. Events have the custom domain name in `requestContext.domainName`, and
no base path. A handler using a base path has to add it to the endpoint.

A domain mapped to a WebSocket API serves no HTTP API, and `CreateApiMapping` refuses to mix them. The
base path of a WebSocket API is one path segment. A client connecting to any other path of the domain
is refused with a 403.

### The access log of a WebSocket API stage

A stage's [`AccessLogSettings`](#writing-a-stages-access-log) write one line for each client that asks to
connect, each message and each disconnection. The lines are written for events with no route, and for
clients and messages that were refused.

```typescript
await apiGateway.createStage(
  new CreateStageCommand({
    ApiId,
    StageName: "dev",
    AutoDeploy: true,
    AccessLogSettings: {
      DestinationArn: "arn:aws:logs:us-east-1:888888888888:log-group:chat",
      Format:
        "$context.connectionId $context.eventType $context.routeKey $context.status",
    },
  }),
);
```

`$context.eventType` is `CONNECT`, `MESSAGE` or `DISCONNECT`. These variables have a value:

- `apiId`, `stage`, `domainName`, `routeKey`, `eventType`, `connectionId`, `connectedAt` and `messageId`
- `requestId`, `extendedRequestId`, `requestTime`, `requestTimeEpoch` and `status`
- `identity.sourceIp`, `identity.userAgent`, and the members naming the caller on an `AWS_IAM` route
- `authorizer.principalId` and `authorizer.<property>` from a Lambda authorizer
- `integrationStatus` and `integration.status`, both the status the function returned
- `integration.integrationStatus`, the status Lambda answered the invocation with
- `integrationLatency`, `integration.latency`, `integration.error`, `error.message` and
  `error.messageString`

## CloudFormation

[Simulated CloudFormation](https://yulinsim.dev/services/cloudformation/ "Simulated CloudFormation docs") deploys
`AWS::ApiGatewayV2::Api`, `AWS::ApiGatewayV2::Authorizer`, `AWS::ApiGatewayV2::Integration`,
`AWS::ApiGatewayV2::Route`, `AWS::ApiGatewayV2::Stage`, `AWS::ApiGatewayV2::DomainName` and
`AWS::ApiGatewayV2::ApiMapping`. A synthesized or hand-written template produces an API that serves
requests.

`Ref` and `Fn::GetAtt` return what real CloudFormation returns for each type:

| Resource type | `Ref`              | `Fn::GetAtt`                                                  |
| ------------- | ------------------ | ------------------------------------------------------------- |
| `Api`         | the API id         | `ApiId`, `ApiEndpoint`, `ExecuteApiArn`                       |
| `Authorizer`  | the authorizer id  | `AuthorizerId`                                                |
| `Integration` | the integration id | `IntegrationId`                                               |
| `Route`       | the route id       | `RouteId`                                                     |
| `Stage`       | the stage name     | none, as AWS documents none                                   |
| `DomainName`  | the domain name    | `RegionalDomainName`, `RegionalHostedZoneId`, `DomainNameArn` |
| `ApiMapping`  | the mapping id     | `ApiMappingId`                                                |

`Fn::GetAtt: ["Api", "ApiEndpoint"]` is the generated endpoint with no trailing slash and no stage
segment, on the real `amazonaws.com` hostname. CDK's `httpApi.url` is built from `AWS::URLSuffix`
instead, which resolves to the local `sim-aws.localhost` form. Both reach the same served API.
`ExecuteApiArn` is `arn:aws:execute-api:<region>:<account>:<api-id>`. AWS documents the attribute as an
ARN and gives no example, and that form is inferred.

An integration's `IntegrationUri` is accepted as the bare Lambda function ARN CDK emits, and as the
`arn:aws:apigateway:<region>:lambda:path/2015-03-31/functions/<function-arn>/invocations` form. A
route's `Target` is the `integrations/<integration-id>` string, which CDK builds with `Fn::Join` over
a `Ref` to the integration.

```typescript sim-apigatewayv2-cloudformation
/**
 * Deploying a simulated HTTP API from a CloudFormation template.
 */

import { SimAws } from "@kensio/yulin";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: {
    Resources: {
      HandlerRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          RoleName: "orders-role",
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
      Handler: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: "orders",
          Role: { "Fn::GetAtt": ["HandlerRole", "Arn"] },
          Handler: "index.handler",
          Runtime: "nodejs20.x",
          Code: {
            ZipFile:
              "exports.handler = async () => ({ statusCode: 200, body: 'orders' });",
          },
        },
      },
      HandlerPermission: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          Action: "lambda:InvokeFunction",
          FunctionName: { "Fn::GetAtt": ["Handler", "Arn"] },
          Principal: "apigateway.amazonaws.com",
          SourceArn: {
            "Fn::Join": [
              "",
              [
                "arn:aws:execute-api:",
                { Ref: "AWS::Region" },
                ":",
                { Ref: "AWS::AccountId" },
                ":",
                { Ref: "Api" },
                "/*/*",
              ],
            ],
          },
        },
      },
      Api: {
        Type: "AWS::ApiGatewayV2::Api",
        Properties: { Name: "orders", ProtocolType: "HTTP" },
      },
      Stage: {
        Type: "AWS::ApiGatewayV2::Stage",
        Properties: {
          ApiId: { Ref: "Api" },
          StageName: "$default",
          AutoDeploy: true,
        },
      },
      Integration: {
        Type: "AWS::ApiGatewayV2::Integration",
        Properties: {
          ApiId: { Ref: "Api" },
          IntegrationType: "AWS_PROXY",
          IntegrationUri: { "Fn::GetAtt": ["Handler", "Arn"] },
          PayloadFormatVersion: "2.0",
        },
      },
      Route: {
        Type: "AWS::ApiGatewayV2::Route",
        Properties: {
          ApiId: { Ref: "Api" },
          RouteKey: "GET /orders",
          AuthorizationType: "NONE",
          Target: {
            "Fn::Join": ["", ["integrations/", { Ref: "Integration" }]],
          },
        },
      },
    },
    Outputs: {
      ApiEndpoint: { Value: { "Fn::GetAtt": ["Api", "ApiEndpoint"] } },
    },
  },
});

await stack.waitForDeployComplete();

// https://<api-id>.execute-api.us-east-1.amazonaws.com
const apiEndpoint = stack.output("ApiEndpoint");

const srv = await serveSimAws({ simAws });

const response = await fetch(srv.localUrl(`${apiEndpoint}/orders`));

console.log(response.status);
// 200

console.log(await response.text());
// "orders"

await srv.close();
```

Every property outside the simulated set is left out of what is created and recorded in
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without),
naming the Resource type, the logical id and the ones this can act on instead. The API, authorizer,
integration, route or stage is created either way. The stack deploys, and the record says which of its
parts behaves differently to the template. The simulated properties are:

- `Api`: `Name`, `ProtocolType`, `Description`, `DisableExecuteApiEndpoint`, `CorsConfiguration`,
  `Body`, `FailOnWarnings`, and `RouteSelectionExpression` on a WebSocket API
- `Authorizer`: `ApiId`, `Name`, `AuthorizerType`, `IdentitySource`, `JwtConfiguration`,
  `AuthorizerUri`, `AuthorizerPayloadFormatVersion`, `EnableSimpleResponses`,
  `AuthorizerResultTtlInSeconds`. The last three are simulated on an HTTP API only
- `Integration`: `ApiId`, `IntegrationType`, `IntegrationUri`, `PayloadFormatVersion`, `Description`,
  and `IntegrationMethod` and `ConnectionType` on an `HTTP_PROXY` integration or a WebSocket API
- `Route`: `ApiId`, `RouteKey`, `Target`, `AuthorizationType`, `AuthorizerId`, `AuthorizationScopes`,
  and `RouteResponseSelectionExpression` on a WebSocket API
- `RouteResponse`: `ApiId`, `RouteId`, `RouteResponseKey`
- `Stage`: `ApiId`, `StageName`, `AutoDeploy`, `StageVariables`, `Description`,
  `DefaultRouteSettings`, `RouteSettings` and `AccessLogSettings`

CDK's `HttpIamAuthorizer` deploys too. It emits no `AWS::ApiGatewayV2::Authorizer` and no
`AuthorizerId`, only `AuthorizationType: "AWS_IAM"` on the `Route`, and the deployed route then
requires IAM authorization when it is served.

CDK's `HttpJwtAuthorizer` and `HttpUserPoolAuthorizer` both deploy. `HttpUserPoolAuthorizer` builds
its issuer from `Fn::GetAtt <UserPool>.ProviderURL`, which resolves to the same string the pool's
tokens name as their issuer. A CDK-declared authorizer and a CDK-deployed pool agree, with no
configuration to write. Pass the app client explicitly through `userPoolClients`, because otherwise the
authorizer adds a client of its own with CDK's defaults, and those emit the OAuth properties
[simulated Cognito refuses](https://yulinsim.dev/services/cognito/#limitations).

An `Authorizer` with `AuthorizerType: "REQUEST"` deploys as a Lambda authorizer, and a `Route` with
`AuthorizationType: "CUSTOM"` and a `Ref` to it is decided by that authorizer's function.
`AuthorizerUri` is read the same way an integration's URI is. The bare function ARN and the
`arn:aws:apigateway:<region>:lambda:path/2015-03-31/functions/<function-arn>/invocations` form both
work. The `AWS::Lambda::Permission` alongside it needs a `SourceArn` of
`arn:aws:execute-api:<region>:<account>:<api-id>/authorizers/<authorizer-id>`. That is what CDK
writes, and what the authorizer is invoked under. A function used both as an integration and as an
authorizer needs two permissions, as it does on AWS.

CDK's `HttpLambdaAuthorizer` deploys. It takes payload format 1.0 by default, and 2.0 with
`responseTypes: [HttpLambdaResponseType.SIMPLE]`:

```typescript
const authorizer = new HttpLambdaAuthorizer("SessionAuthorizer", authorizerFn, {
  responseTypes: [HttpLambdaResponseType.SIMPLE],
  identitySource: ["$request.header.cookie"],
});

httpApi.addRoutes({
  path: "/account",
  methods: [HttpMethod.GET],
  integration: new HttpLambdaIntegration("Account", accountFn),
  authorizer,
});
```

A `Route` with `AuthorizationType: "JWT"` or `"CUSTOM"` whose `AuthorizerId` resolves to something
other than an authorizer of that API, or to one of the other kind, fails the stack, naming both.

`Api.Body` carries an OpenAPI document as an inline JSON object. CloudFormation resolves `Ref` and
`Fn::GetAtt` inside it as it does anywhere else, and an operation's integration URI can be an
`Fn::GetAtt` on a function the same stack deploys. The document goes through the same `ImportApi`
translator an SDK caller reaches, so the two produce the same API.

```yaml
Api:
  Type: AWS::ApiGatewayV2::Api
  Properties:
    Body:
      openapi: "3.0.1"
      info: { title: orders, version: "1.0" }
      paths:
        /orders/{orderId}:
          get:
            x-amazon-apigateway-integration:
              type: aws_proxy
              httpMethod: POST
              uri: !GetAtt Handler.Arn
              payloadFormatVersion: "2.0"
```

`Name` and `ProtocolType` are both optional alongside a `Body`, as AWS documents. A `ProtocolType`
of `WEBSOCKET` has the API skipped, and a `Name` that is present names the API in place of the
document's `info.title`. `Description`, `DisableExecuteApiEndpoint` and `CorsConfiguration` are applied
to the API once the document is imported.

A template combining an `Api` with a `Body` and a separate `Route`, `Integration` or `Authorizer`
Resource for that same API fails the stack, naming both logical IDs. The document already declares
the API's parts, and which of the two AWS would keep is unestablished.

An `Api` carrying a `Policy` property is refused with its own message, in place of the generic one.
AWS has no such property on this Resource type, because these APIs have no resource policy. A template
carrying one was written for a REST API.

### A WebSocket API from a template

An `Api` with a `ProtocolType` of `WEBSOCKET` deploys with its integrations, routes and stages. It needs
a `RouteSelectionExpression`, and its `ApiEndpoint` is a `wss://` URL.

```typescript sim-apigatewayv2-web-socket-cloudformation
/**
 * Deploying a simulated WebSocket API from a CloudFormation template.
 */

import { SimAws } from "@kensio/yulin";
import type { SimWebSocketEvent } from "@kensio/yulin/apigatewayv2";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const ApiId = { Ref: "Chat" };
const Target = { "Fn::Join": ["/", ["integrations", { Ref: "Integration" }]] };

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "chat-stack",
  template: {
    Resources: {
      Handler: {
        Type: "AWS::Lambda::Function",
        Properties: { Role: "arn:aws:iam::111111111111:role/ChatRole" },
      },
      HandlerPermission: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          Action: "lambda:InvokeFunction",
          FunctionName: { Ref: "Handler" },
          Principal: "apigateway.amazonaws.com",
          SourceArn: {
            "Fn::Join": [
              "",
              [{ "Fn::GetAtt": ["Chat", "ExecuteApiArn"] }, "/*"],
            ],
          },
        },
      },
      Chat: {
        Type: "AWS::ApiGatewayV2::Api",
        Properties: {
          Name: "chat",
          ProtocolType: "WEBSOCKET",
          RouteSelectionExpression: "$request.body.action",
        },
      },
      Integration: {
        Type: "AWS::ApiGatewayV2::Integration",
        Properties: {
          ApiId,
          IntegrationType: "AWS_PROXY",
          IntegrationUri: { "Fn::GetAtt": ["Handler", "Arn"] },
        },
      },
      ConnectRoute: {
        Type: "AWS::ApiGatewayV2::Route",
        Properties: { ApiId, RouteKey: "$connect", Target },
      },
      SendMessageRoute: {
        Type: "AWS::ApiGatewayV2::Route",
        Properties: { ApiId, RouteKey: "sendMessage", Target },
      },
      Stage: {
        Type: "AWS::ApiGatewayV2::Stage",
        Properties: { ApiId, StageName: "dev", AutoDeploy: true },
      },
    },
    Outputs: {
      Endpoint: { Value: { "Fn::GetAtt": ["Chat", "ApiEndpoint"] } },
    },
  },
  bindings: [
    {
      logicalId: "Handler",
      handler: (event: SimWebSocketEvent): { statusCode: number } => {
        console.log(event.requestContext.routeKey);

        return { statusCode: 200 };
      },
    },
  ],
});
await stack.waitForDeployComplete();

const endpoint = stack.outputs.get("Endpoint")?.value as string;
const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
  `${endpoint}/dev`,
);
await socket.send(JSON.stringify({ action: "sendMessage" }));
// "$connect"
// "sendMessage"
```

CDK's `WebSocketApi` and `WebSocketStage` deploy, with `WebSocketLambdaIntegration` behind each route.
The Lambda permissions CDK writes let API Gateway invoke the functions, and the policy
`stage.grantManagementApiAccess(fn)` writes lets a function reply through `@connections`.

```typescript
const api = new WebSocketApi(this, "Chat", {
  connectRouteOptions: {
    integration: new WebSocketLambdaIntegration("Connect", connectFn),
  },
});
api.addRoute("sendMessage", {
  integration: new WebSocketLambdaIntegration("SendMessage", sendFn),
});

const stage = new WebSocketStage(this, "Dev", {
  webSocketApi: api,
  stageName: "dev",
  autoDeploy: true,
});
stage.grantManagementApiAccess(sendFn);
```

Pass `stage.url` to `connectWebSocket` or `srv.localUrl`, and `stage.callbackUrl` to an `ApiGatewayManagementApiClient` as
its `endpoint`. Both use the local `sim-aws.localhost` hostname.

CDK's `WebSocketLambdaAuthorizer` and `WebSocketIamAuthorizer` both deploy, passed as the `authorizer` of
`connectRouteOptions`.

If a `$connect` route is skipped, the API refuses every client with a 501 whose body gives the reason. An
API declared with no `$connect` route accepts everyone, and a skipped route may have been the one
authorizing them. Calling `CreateRoute` with a `$connect` route after the deployment opens the API again.
A message for any other skipped route goes to `$default`, if the API has one.

A route with `returnResponse: true` sends its function's `body` to the client. CDK's
`WebSocketMockIntegration` deploys a route with no function. Its `requestTemplates` and
`templateSelectionExpression` are recorded on `stack.ignoredProperties`. The `domainMapping` and
`accessLogSettings` of a `WebSocketStage` both deploy.

### Resources a template deploys without

A Resource asking for something this simulation lacks is skipped, and the rest of the stack deploys.
`stack.skippedResources` lists each one with a `skippedReason`. These are skipped.

- `AWS::ApiGatewayV2::Deployment`, `VpcLink` and the WebSocket-only `Model` and
  `IntegrationResponse`.
- An `Api` with a `Body` and a `ProtocolType` of `WEBSOCKET`, or with a `Body` holding a member
  `ImportApi` does not simulate.
- An `Integration` with an `IntegrationSubtype`.
- On an HTTP API, an `Integration` of any type but `AWS_PROXY` and `HTTP_PROXY`.
- An `AWS_PROXY` integration whose `IntegrationUri` names no Lambda function.
- An `HTTP_PROXY` integration through a VPC link, or with a stage variable in its `IntegrationUri`.
- An `Authorizer` with an identity source that is not simulated.
- A `Stage` with neither `AutoDeploy: true` nor a `DeploymentId`. AWS deploys nothing to such a stage.
- On a WebSocket API, an `Integration` of any type but `AWS_PROXY` and `MOCK`, and a `Stage` named
  `$default`.
- On a WebSocket API, a `Route` with `ApiKeyRequired: true` or with no `Target`.
- Any Resource naming a skipped one as its API, integration, authorizer, stage or domain name.

A route behind a skipped authorizer is skipped with it. A request to that route is answered with a 404
here, and the route is never served without its authorizer.

A `Stage` with a `DeploymentId` is created as if it had `AutoDeploy: true`, and the property is
recorded on `stack.ignoredProperties`. The stage serves the API as it stands when a request arrives.
On AWS it serves the snapshot its Deployment took. The two differ for a route the Deployment does not
depend on.

A Resource AWS would refuse as well, such as a route with a malformed `RouteKey`, fails the stack.

### A custom domain from a template

`AWS::ApiGatewayV2::DomainName` creates the domain and `AWS::ApiGatewayV2::ApiMapping` points a base
path of it at an API and a stage, the pair CDK's `apigatewayv2.DomainName` synthesizes. The mapping
needs its stage to exist, and CDK gives it an explicit `DependsOn` for that, because the `Stage`
property carries the stage's name rather than a `Ref` CloudFormation could take an order from. A
hand-written template wanting the same order writes that `DependsOn` itself.

`Fn::GetAtt: ["Domain", "RegionalDomainName"]` answers with the `d-<id>.execute-api.<region>.amazonaws.com`
endpoint API Gateway issued the domain (see [The two names a domain has](#the-two-names-a-domain-has)).
A CloudFront Origin or a Route53 alias record built on it reaches the API behind the domain. That is
the stack shape a cache policy keying on `host` needs, since the generated endpoint refuses a
forwarded viewer hostname (see [Which hostnames an API answers on](#which-hostnames-an-api-answers-on)).

`RegionalHostedZoneId` answers with one fixed value for every Region, the way a load balancer's
`CanonicalHostedZoneID` does. Nothing resolves through it, and an alias record reaches the domain by
the endpoint name it points at.

## Authorization

Every command is authorized by simulated IAM. API Gateway is unusual in what it asks for. The action
is the HTTP method of the underlying REST call, not a name matching the SDK operation, and the
resource is the request path, where other services name an ARN. Creating a route on API
`a1b2c3d4e5` asks whether the caller may `apigateway:POST` on
`arn:aws:apigateway:<region>::/apis/a1b2c3d4e5/routes`. Those ARNs carry no Account id, as API Gateway
control-plane ARNs leave the Account segment empty.

A policy written the way policies for other services are written matches no request here, as it
matches none on real AWS.

## SDK interception

An `ApiGatewayV2Client` can be intercepted, so application code that builds its own client reaches
the simulation without being given one. An intercepted `ApiGatewayManagementApiClient` needs an
`endpoint` naming the WebSocket API it manages, as it does on AWS. See the
[SDK interception docs](https://yulinsim.dev/sdk/ "Simulated AWS SDK interception docs").

## Available functionality

- `CreateApi`, `GetApi`, `GetApis` and `DeleteApi`, with the API id, the generated endpoint, and the
  Account and Region scoping a real API has
- `UpdateApi` for an API's name, description, `DisableExecuteApiEndpoint` and `CorsConfiguration`
- `CorsConfiguration` and `DeleteCorsConfiguration`, with preflight requests answered by the endpoint
  and the CORS headers of an integration's response replaced
- `CreateIntegration`, `GetIntegrations` and `DeleteIntegration` for an `AWS_PROXY` integration
  naming a Lambda function, with an integration a route still targets refused, never deleted
- `HTTP_PROXY` integrations forwarding a request to a host the simulation serves, with the route's path
  parameters in the integration URI
- `CreateRoute`, `GetRoutes` and `DeleteRoute`, with route keys parsed and validated at creation,
  requests matched to a route by method, literal segment, `{name}` parameter, `{proxy+}` parameter
  and `$default`, and a deleted route no longer matching anything
- Path parameters captured by the matched route, reaching the handler as `event.pathParameters`
- `CreateAuthorizer`, `GetAuthorizers` and `DeleteAuthorizer` for a JWT authorizer, and routes
  protected by one with `AuthorizationType: "JWT"` and `AuthorizationScopes`
- Real RS256 verification of a token against the keys its issuer publishes, with the claims checked
  against the simulation's clock, and the accepted claims reaching the handler as
  `event.requestContext.authorizer.jwt`
- Routes protected with `AuthorizationType: "AWS_IAM"`, evaluating `execute-api:Invoke` against the
  `execute-api` ARN of the route being called, for a caller resolved from a SigV4 signature or an
  `x-sim-aws-caller` header, and reaching the handler as `event.requestContext.authorizer.iam`
- `CreateAuthorizer`, `GetAuthorizers` and `DeleteAuthorizer` for a Lambda `REQUEST` authorizer, and
  routes protected by one with `AuthorizationType: "CUSTOM"`, invoking the authorizer's function with
  the payload format 2.0 authorizer event, reading a simple response or an IAM policy response, and
  passing the returned context to the handler as `event.requestContext.authorizer.lambda`
- `AuthorizerResultTtlInSeconds`, holding a decision against the identity source values it was made
  for and expiring it against the simulation's clock, with `$context.routeKey` as an identity source
  to hold one per route
- `CreateStage`, `GetStages` and `DeleteStage` for the `$default` stage and for named stages served
  under their own path segment, including stage variables
- `DefaultRouteSettings` and `RouteSettings` throttling, with a token bucket per route refilling
  against the simulated clock and a 429 for the requests past it
- `AccessLogSettings`, writing one line per request to the log group `DestinationArn` names, with the
  `Format` string's `$context` variables substituted, including for a request the throttle or an
  authorizer refused before any integration ran
- Serving the generated endpoint through `serveSimAws`, invoking the integrated function with a
  payload format 2.0 event and turning its result back into an HTTP response
- The invoke permission of an integration's function and of an authorizer's, each evaluated against
  that function's resource policy with its own `AWS:SourceArn`
- An integration URI or `AuthorizerUri` ending in a published version number or an alias name, read
  at each request so a route follows its alias, with the invoke permission decided against the
  qualified resource
- `CreateDomainName`, `GetDomainName`, `GetDomainNames` and `DeleteDomainName`, with the domain
  answering on its own hostname through `serveSimAws` and the name unique across every simulated
  Account and Region
- `CreateApiMapping`, `GetApiMapping`, `GetApiMappings` and `DeleteApiMapping`, serving an API at the
  root of a domain or under a base path, with the longest matching base path winning and the
  mappings of a deleted API going with it
- A 403 with `x-amzn-errortype: ForbiddenException` for a request carrying a `Host` the API neither
  generated nor has mapped
- `DisableExecuteApiEndpoint`, refusing requests to the generated endpoint
- `ImportApi` for an OpenAPI 3.0 document, taking `x-amazon-apigateway-cors` and creating one route and one integration per operation and
  one JWT or Lambda `REQUEST` authorizer per security scheme an operation names
- Deployment of `AWS::ApiGatewayV2::Api`, `Authorizer`, `Integration`, `Route`,
  `RouteResponse`, `Stage`, `DomainName` and `ApiMapping` from a CloudFormation template, including one synthesized by CDK from an `HttpApi` or a `WebSocketApi`,
  and an `Api` declared as an OpenAPI document through `Body`
- Authorization of every command by simulated IAM, against the HTTP method and resource path real
  API Gateway uses
- WebSocket APIs with `$connect`, `$disconnect`, `$default` and custom routes, each invoking a Lambda
  function with the event AWS sends it, and route selection expressions evaluated against each message
- `CreateRouteResponse`, `GetRouteResponses` and `DeleteRouteResponse`, sending a function's `body` back
  to a WebSocket client, and `MOCK` integrations on WebSocket routes
- The 10 minute idle timeout, 2 hour connection duration and 128 KB message size of a WebSocket API,
  the first two timed by the simulation's clock
- Custom domain names and stage access logs for WebSocket APIs
- Lambda `REQUEST` authorizers and `AWS_IAM` authorization on the `$connect` route of a WebSocket API,
  deciding once for each connection
- `SimAwsHttp.connectWebSocket`, connecting an in-process client to a WebSocket API
- WebSocket connections to `serveSimAws` from a browser or any other client, with subprotocols
  negotiated and binary messages answered with close code 1003
- `PostToConnection`, `GetConnection` and `DeleteConnection` on the `@connections` management API,
  through the SDK or a signed HTTP request, authorized with `execute-api:ManageConnections`
- SDK interception of an `ApiGatewayV2Client` and an `ApiGatewayManagementApiClient`

## Limitations

Current documented limitations:

- `$default` is the only route response key, as it is on AWS. `ModelSelectionExpression`,
  `ResponseModels` and `ResponseParameters` are refused.
- The failures of a two-way route in [Replying with a route response](#replying-with-a-route-response)
  are inferred. AWS documents the reply alone.
- A `MOCK` integration ignores its request templates and answers with status 200. On AWS, the template
  decides the status. A mock integration behind a two-way route sends nothing, because its message would
  come from an `IntegrationResponse`.
- The `@connections` management API has no rate limit. It never answers with `LimitExceededException`.
- The 32 KB limit on one WebSocket frame is not simulated.
- AWS documents the connection and message limits in minutes, hours and KB. The exact byte count, the
  close reasons `Going away` and `Message too big`, and the message of a `PayloadTooLargeException` are
  inferred. A message over the limit posted to a closed connection gets a `GoneException`. AWS does not
  say which of the two errors comes first.
- A message that closes its connection for its size has no line in the access log. The disconnection has
  one. Calls to `@connections` have none.
- AWS documents that a WebSocket API takes no multi-level base path and shares no domain with an HTTP or
  REST API. The `BadRequestException` for each is inferred.
- The values of `$context.status`, `$context.integration.error` and `$context.error.message` in a WebSocket
  access log are inferred. `status` is 200 for any event that was not refused and did not fail.
  `$context.error.responseType` is a dash.
- `DeleteConnection` waits for the `$disconnect` function to finish. The client is told the connection
  closed with code 1000 and the reason `Connection Closed Normally`. Both are inferred,
  because AWS leaves them undocumented.
- `LastActiveAt` is when a message last went over the connection in either direction. That is inferred
  too.
- A WebSocket API cannot be imported from an OpenAPI document through `Body`.
- The local server speaks `ws://` only. A client that sends several messages has its functions started
  in the order the messages arrived, and one can finish before an earlier one.
- `srv.close()` waits up to a second for WebSocket clients to close and `$disconnect` functions to finish.
  Any client still connected is then cut off.
- The reason sent with close code 1003, `Binary messages are not supported`, is inferred. AWS documents
  the code alone. A binary message is not routed, and no function sees it.
- A WebSocket API takes `MOCK` integrations and `AWS_PROXY` integrations with a Lambda function. `AWS`,
  `HTTP` and `HTTP_PROXY` integrations are refused by name. So are VPC links, mapping templates, integration
  responses, models and API keys.
- A WebSocket API authorizer with a `context` identity source is refused, and a template's is skipped.
  The API then [refuses every client](#a-websocket-api-from-a-template).
- The statuses and messages for a client that authorization refuses, and the `authorizer` member on
  message and `$disconnect` events, follow what two other emulator projects measured on AWS
  ([floci](https://github.com/floci-io/floci/issues/11598) and
  [ministack](https://github.com/ministackorg/ministack/pull/1975)). AWS documents the 401 and the 403
  alone. A refusal has no headers of its own here, because none were recorded.
- Some WebSocket authorization behaviour is inferred. That covers the caller's members in
  `requestContext.identity`, the 500 for a deleted authorizer, the 500 for a `context` value that is not a
  string, number or boolean, and the message for a caller from another Account.
- `requestContext.authorizer.integrationLatency` is not simulated.
- `AuthorizerPayloadFormatVersion`, `EnableSimpleResponses` and `AuthorizerResultTtlInSeconds` are refused
  on a WebSocket API authorizer. A template's authorizer is created without them.
- A route selection expression reads members (`.name` and `['name']`) and array elements (`[0]`) of
  `$request.body`. Any other JSON path step is refused.
- AWS does not document how a route selection expression writes an object. It is written as JSON here,
  and a `null` as an empty string. Both are inferred.
- The error a client is sent for a message is
  `{"message":"Forbidden","connectionId":"...","requestId":"..."}`, with `Internal server error` for a
  function that failed and `Too Many Requests` for a throttled route. The bodies are inferred. So are
  the statuses in [Accepting and refusing a connection](#accepting-and-refusing-a-connection).
- A `$default` stage is refused on a WebSocket API, and a template's is skipped. The URL of a WebSocket
  API always names its stage. AWS documents no such refusal, and this one is inferred.
- Deleting a WebSocket API or its stage leaves open connections open.
- A client that closes with no status code is reported to `$disconnect` as 1005. A `$disconnect`
  function that fails has no effect on the client.
- Two of the route selection rules, and the place of the method comparison in the order, are observed
  rather than published by AWS. See [Which route serves a request](#which-route-serves-a-request).
- A route path naming the same parameter twice, such as `GET /pets/{id}/toys/{id}`, is refused. This
  is stricter than AWS is known to be. It was refused because only one of the two captures could
  reach the handler, and not because real API Gateway was seen to refuse it.
- Deployments are outside the simulation, so `CreateStage` requires `AutoDeploy: true`. A stage
  without it serves whichever Deployment it was given, which on real AWS is nothing until one is
  created. A template's stage with a `DeploymentId` is
  [created as one that deploys itself](#resources-a-template-deploys-without).
- Any option `CreateStage` takes and this one lacks is refused. `RouteSettings` and
  `DefaultRouteSettings` are taken, and only their throttling members are read.
  `DetailedMetricsEnabled`, `LoggingLevel` and `DataTraceEnabled` are refused by name. Those three
  are execution logging, which is a different log from the access log and is not simulated.
- An access log `DestinationArn` has to name a CloudWatch Logs log group. A Kinesis Data Firehose
  delivery stream, which a REST API stage may name, is refused.
- The access log variables carrying a value on an HTTP API are `accountId`, `apiId`, `domainName`, `domainPrefix`,
  `stage`, `routeKey`, `httpMethod`, `path`, `protocol`, `requestId`, `extendedRequestId`,
  `requestTime`, `requestTimeEpoch`, `status`, `responseLength`, `responseLatency`,
  `identity.sourceIp`, `identity.userAgent`, `integrationStatus`, `integrationLatency`,
  `integrationErrorMessage`, `authorizer.error`, `error.message`, `error.messageString`,
  `customDomain.basePathMatched`, the `integration.*` aliases, and `authorizer.claims.<property>` and
  `authorizer.<property>` from the route's authorizer. Anything else AWS documents renders as a dash.
- `responseLatency` and `integrationLatency` are simulated milliseconds, so a test holding the clock
  still logs zero rather than however long the process took.
- The access log stream is named for the hour it was written in, dated from the simulation's clock.
  Real API Gateway appends an identifier this simulation has no counterpart for, so a test should
  filter the log group rather than name the stream.
- `AWS_PROXY` and `HTTP_PROXY` are the only integration types of an HTTP API. AWS service integrations are outside
  the simulation.
- The URI of an `AWS_PROXY` integration must name a Lambda function ARN, written
  either as that ARN or as the
  `arn:aws:apigateway:<region>:lambda:path/2015-03-31/functions/<function-arn>/invocations` form.
  Both reach the same function, and `GetIntegrations` answers with the URI as it was written, as AWS
  does. A version or alias qualifier on the end is kept and resolved at each request (see
  [Routing to a published version or an alias](#routing-to-a-published-version-or-an-alias)).
- An `HTTP_PROXY` integration reaches only hosts the simulation serves. A request to any other host is
  a 503, and so is one whose URI names a path parameter the route does not have. Both are inferred.
- An `HTTP_PROXY` integration is reached over the internet on AWS. A private integration through a VPC
  link is refused, as is an `IntegrationUri` naming a stage variable. `RequestParameters`,
  `ResponseParameters`, `TlsConfig` and `TimeoutInMillis` are refused by name.
- AWS documents a `$default` route as sending the full request path to an `HTTP_PROXY` integration.
  Leaving a named stage's segment off that path is inferred, as is joining it onto a path the
  integration URI already has.
- An `HTTP_PROXY` integration removes the connection headers RFC 9110 has an intermediary remove, and
  `Proxy-Authorization` and `Proxy-Authenticate`. AWS does not publish which headers it removes.
- A request that has been through 10 `HTTP_PROXY` integrations is taken to be in a loop and answered
  with a 503. AWS publishes no such limit. An integration there times out after 30 seconds at most.
- No forwarding headers, such as `Forwarded` or `Via`, are added to a request an `HTTP_PROXY`
  integration sends. AWS does not publish which ones it adds.
- An `HTTP_PROXY` endpoint called with `GET` or `HEAD` is sent no body, even where the client sent one.
- A signed request forwarded by an `HTTP_PROXY` integration carries its `authorization` header. The
  signature covers the API's own host, and a simulated endpoint refuses it with a 403.
- `$context.integrationStatus` is a dash for an `HTTP_PROXY` integration. AWS documents it for Lambda
  proxy integrations. The status the endpoint answered with is `$context.integration.status`.
- AWS publishes one example of each payload format 1.0 event an HTTP API sends. Three parts are
  inferred. A `$default` route's `resource` is `$default`. A Lambda authorizer's `principalId` and
  context are in `requestContext.authorizer` directly, as a REST API has them. A handler result with
  no `statusCode` is a 500.
- A repeated request header reaches `multiValueHeaders` as one joined value, where real API Gateway
  lists each one.
- `AuthorizationScopes` on an `AWS_IAM` or `CUSTOM` route is refused. This is stricter than AWS, which
  documents route scopes as meaningful only for `JWT` and ignores them here. Accepting one would let a
  test assert on a scope restriction no code applies. An `AWS::ApiGatewayV2::Route` carrying one is
  created without it, and the property is recorded.
- The method and path segments of the ARN an `AWS_IAM` route is authorized against are inferred
  rather than documented, and the two callers of that ARN builder fill them differently. This one
  names the request's own method and path, while the integration's invoke permission names the route
  key template. AWS documents one format for both. See
  [Protecting a route with IAM](#protecting-a-route-with-iam).
- A `*` in a policy resource is uniformly greedy here, so it crosses `/` boundaries. AWS distinguishes
  `*` from `*/*` in some ARN path positions. That makes the simulator more permissive than AWS for a
  policy relying on the distinction.
- `execute-api:Invoke` and `execute-api:ManageConnections` are the only `execute-api` actions
  evaluated. A policy can name `execute-api:InvalidateCache`, and nothing asks about it.
- `accessKey` in the `iam` block is empty for a caller named by the `x-sim-aws-caller` header.
  `callerId` and `userId` carry the caller ARN for a caller simulated IAM has no record of, where real
  AWS always has a unique id. `cognitoIdentity` is always null.
- A request signed for another service is refused by the serving boundary before route matching, even
  on a `NONE` route, where real API Gateway would ignore the signature. That boundary answers
  `{"Message":"Forbidden"}` with a capital `M`, unlike the API's own refusals.
- An unsigned request to an `AWS_IAM` route is a 403 rather than the 403 with an
  `x-amzn-ErrorType` of `IncompleteSignatureException` real API Gateway was observed to send. The
  simulator resolves such a request to an anonymous caller and refuses it by ordinary IAM evaluation.
- HTTP API resource policies are outside the simulation, because AWS has none. A caller from another
  Account is therefore always refused, since a cross-Account request needs an Allow from the resource
  side. Assume a Role in the API's Account instead. That is the route through on AWS as well.
- `AuthorizerPayloadFormatVersion` is required on a `REQUEST` authorizer, as AWS documents.
  `EnableSimpleResponses` is refused with `1.0`, which AWS documents as answering with a policy.
- A `REQUEST` authorizer's event carries no `body` and no `isBase64Encoded`. AWS's published example
  of that event carries neither, so an authorizer cannot read the request body.
- An authorizer function that throws is a 500 rather than a 401. Real Lambda turns a thrown error
  into a payload carrying `errorMessage`, and simulated Lambda rejects with the error itself, so
  returning `{ "errorMessage": "Unauthorized" }` is how an authorizer asks for a 401 here.
- `AuthorizerCredentialsArn` is refused on `CreateAuthorizer`, as is `authorizerCredentials` in an
  imported document. On an `AWS::ApiGatewayV2::Authorizer` it is recorded instead, and the authorizer
  is created without it. It names a Role API Gateway assumes to invoke the authorizer, and the
  function's own resource policy is the whole decision here.
- `AuthorizerResultTtlInSeconds` is accepted between 0 and 3600, the range AWS accepts, and is refused
  on an authorizer with no `IdentitySource`, since the held decision would have no key.
- A held decision is the whole answer. A policy response is re-evaluated per route only on a cache
  miss. That is what AWS's own warning about caching describes, and `$context.routeKey` as an identity
  source is the documented way to separate routes.
- An authorizer that could not answer at all, by throwing or by replying in neither format, is never
  held. There is no answer to hold, and the next request asks the function again.
- A `REQUEST` authorizer with no `IdentitySource` is invoked for every request. The `identitySource`
  its function is sent is empty, which is inferred.
- A `REQUEST` authorizer's identity source is `$request.header.<name>`,
  `$request.querystring.<name>` or `$context.routeKey`. The rest of `$context` and all of
  `$stageVariables`, which a `REQUEST` authorizer may also name on AWS, are refused, with nowhere to
  read them from. A JWT authorizer takes one identity source naming something the client sent, so
  `$context.routeKey` is refused for it, and a second source is refused outright.
- An identity source with an empty name after its prefix is refused, and so is one whose header name is
  invalid as an HTTP field name. Each would find no value on any request, and an invalid header name
  would fail at request time, far from the command that configured it.
- `JwtConfiguration.Audience` is required. AWS documents no behaviour for an authorizer with an empty
  audience list. This may be stricter than AWS, in the direction that cannot quietly admit an app
  client.
- A token with no `exp` claim is refused. Real Cognito always sets one, and admitting a token with no
  expiry is the divergence worth failing on.
- `token_use` goes unchecked, as it does on real API Gateway. An ID token passes an authorizer that
  configures only an audience. See
  [Route scopes, and access tokens versus ID tokens](#route-scopes-and-access-tokens-versus-id-tokens).
- A token invalidated by `GlobalSignOut` still passes. Real API Gateway knows nothing about the pool's
  issued tokens, so consulting them here would refuse a token AWS would accept.
- The pool's JWKS is read in process rather than fetched. A pool's published OpenID configuration
  names the localhost origin it is served from while its tokens name the real AWS URL. A discovery
  client would reject its own issuer's tokens.
- One signing key per issuer, no key rotation and no JWKS caching. Real Cognito publishes two keys
  and rotates between them, so code assuming a single entry passes here and is still wrong on AWS.
- The 403 body for an unmet route scope, the string rendering of claim values, and `scopes` being
  `null` rather than `[]` are all what the real endpoint was observed to send. AWS publishes none of
  them. Only the one `error_description` AWS documents is ever sent, and every other refusal names the
  scheme and nothing else. AWS publishes no layout for the `www-authenticate` parameters around that
  description either, so they are comma-separated as RFC 6750 writes them.
- Deleting an authorizer a route still points at leaves that route refusing every request. What real
  API Gateway does with such a route is unestablished. It stays closed here.
- The method and path segments of the source ARN are inferred rather than documented. See
  [Granting the API permission to invoke the function](#granting-the-api-permission-to-invoke-the-function).
- An integration `CredentialsArn`, the IAM Role alternative to a resource policy grant, is refused
  by `CreateIntegration`. A permission on the function is the only way to admit the invocation.
- `UpdateApi` is the only `Update*` command. A route, integration or stage is changed by deleting it and creating it
  again. `DeleteApi` deletes everything under the API, as it does on AWS.
- A domain name's `DomainNameConfigurations` are recorded and never applied. A simulated request
  arrives over plain HTTP on localhost, so a certificate and a TLS security policy have nothing to
  decide, and the record is where a test checks the domain got the certificate its stack meant to
  give it. `EndpointType: "EDGE"` is refused, since an edge-optimized custom domain is a REST API
  feature. `MutualTlsAuthentication` and `Tags` are refused by name.
- A domain's `RegionalHostedZoneId` is one fixed value for every Region, where AWS publishes a
  different id per Region. Resolution ignores it.
- A domain created without a `DomainNameConfigurations` entry is reported with one holding only the
  endpoint it was issued. Real API Gateway needs a certificate for a regional domain, so it always
  has an entry to report that in.
- `AWS::ApiGatewayV2::DomainName` records `RoutingMode`, `MutualTlsAuthentication` and `Tags` rather
  than applying them, and records the `DomainNameConfigurations` members it does not read. Routing
  rules are a second way to reach an API that nothing here models, and a simulated request carries no
  client certificate to check.
- `requestContext.http.path` drops a mapped base path alongside `rawPath`. AWS documents the
  `rawPath` half and shows the two fields carrying the same value, and publishes nothing about
  `http.path` under an API mapping on its own.
- `ApiMappingKey` is reported as an empty string for a mapping serving the root of its domain. What
  real API Gateway reports for that field is unestablished.
- An API mapping and the API it names are in one Account and Region, as they are on AWS. A domain
  name is unique across every simulated Account and Region, and across simulated Cognito's hosted
  domains too, since a public hostname is unique across the whole of AWS rather than within one
  service.
- Deleting a domain name deletes its mappings without asking, as deleting an API does. Whether real
  API Gateway refuses either is unestablished.
- No paging. `MaxResults` and `NextToken` are refused, never ignored, and every list command answers
  in full.
- `Tags` is refused, as is the `RouteKey`/`Target` quick-create shorthand on
  `CreateApi`. Anything else the real commands accept and this one lacks is refused by name rather
  than dropped.
- AWS documents which CORS headers an API sends and leaves some of the exchange unpublished. A
  preflight the endpoint answers has status 204 here. `AllowMethods` and `AllowHeaders` are sent as
  configured, whatever the preflight asked for. A refusal of the endpoint's own (such as a 401, 403,
  404 or 429) carries no CORS headers. All three are inferred.
- `AllowCredentials: true` is accepted alongside an `AllowOrigins` of `*`. CDK refuses the pair before
  it reaches AWS, and what API Gateway does with it is unestablished. A browser rejects the response.
- A preflight the endpoint answers writes no access log line.
- A `CorsConfiguration` member AWS does not have is refused by the commands and by an import. On
  `AWS::ApiGatewayV2::Api` it is recorded, and the API is created without it. A `MaxAge` outside -1 to
  86400 seconds goes the same way. The range is in the API's service model.
- Only OpenAPI 3.0.x is imported. A `swagger: "2.0"` document and an `openapi: "3.1.0"` one are both
  refused by version, and only JSON is parsed, not YAML.
- `FailOnWarnings` is honoured only in its strict sense. Everything an import cannot apply is refused
  outright, with no warning, so `true` is accepted and has no further effect and `false` is refused by
  name. What AWS defaults the property to is unestablished, and no code here relies on a default.
- `Basepath` on `ImportApi`, `BasePath` on `AWS::ApiGatewayV2::Api` and `servers` in the document are
  all refused. A base path changes the path every route matches on, which belongs with custom domain
  names.
- `ReimportApi` is outside the simulation. Delete the API and import
  again.
- An imported `operationId` is dropped. AWS maps it to the route's
  `OperationName`, and no command here takes one.
- A `trace` operation, a path item `$ref`, `x-amazon-apigateway-any-method` and a document-level
  `security` are each refused by name. None of the four is established for HTTP APIs by the research
  behind this, so each is refused, and never turned into a route the API may lack on AWS.
- An operation carrying more than one security requirement is refused, as is a requirement naming
  more than one scheme. A route has one authorizer.
- Anything other than an `oauth2` scheme with an explicit `jwtConfiguration.issuer` is refused. That
  includes `openIdConnect`, where AWS reads the issuer out of the discovery document at
  `openIdConnectUrl`. Nothing here is fetched over HTTP, and taking the URL as the issuer would
  mismatch every token's `iss` and answer a silent 401.
- `integrationMethod`, `integrationSubtype`, `requestParameters`, `credentials`, `tlsConfig`,
  `responseTransferMode`, `connectionId` and `connectionType` in an
  imported integration are all refused by name, as their `AWS::ApiGatewayV2::Integration`
  counterparts are.
- A referenced `x-amazon-apigateway-integrations` definition becomes one shared integration, so two
  operations naming it produce one entry in `GetIntegrations`. Whether AWS shares one or creates one
  per use is unestablished. This is what a reusable definition reads as.
- A `Name` on an `AWS::ApiGatewayV2::Api` with a `Body` names the API rather than the document's
  `info.title`. Which of the two AWS takes when both are present is unestablished, and it affects only
  the name `GetApi` reports.
- A terminal `{proxy+}` in an imported path reaches `CreateRoute` unchanged. Greedy segments are
  established for route keys, and not for OpenAPI path templating.
- `AWS::ApiGatewayV2::Api` records `BodyS3Location` rather than reading it. The API is created with no
  routes at all. Reading a document out of a simulated S3 bucket adds a fetch path and nothing about
  OpenAPI.
- `AWS::ApiGatewayV2::Api` refuses `Policy` with a message of its own saying an HTTP API has no
  resource policy. The real Resource type has no such property. A template carrying one was written
  for a REST API, not against a gap here.
- A stack update replaces a changed resource of these types rather than updating it in place, as it
  does for any other type. See the [CloudFormation limitations](https://yulinsim.dev/services/cloudformation/#limitations).
- Usage plans and API keys are outside the simulation. Stage and route
  throttling is simulated (see [Throttling a stage and a route](#throttling-a-stage-and-a-route)).
  The account-level rate and burst limits are not. A stage that names no limit throttles nothing,
  and a settings entry naming one limit alone leaves that route unthrottled.
- The response an API Gateway endpoint returns itself uses a lower-case `message` field, as a real
  HTTP API does. A Lambda Function URL uses `Message` for the same thing, so the two cannot be
  swapped.
