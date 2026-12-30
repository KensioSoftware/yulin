# Simulated API Gateway v2 implementation

This directory contains the simulated API Gateway v2 service implementation.

HTTP APIs and WebSocket APIs are simulated. The service exists so a Node.js handler that runs behind
an API can be tested with the request or message a client sends.

## Entry points

- `sim-api-gateway-v2.ts` is the main in-memory service object for one account/region scope.
- `sim-api-gateway-v2-commands.ts` holds the command areas and the state they share, so the facade
  is state plus delegation.
- `index.ts` exports the public API for `@kensio/yulin/apigatewayv2`.

The facade is available from account/region containers, for example `simAws.apiGatewayV2()`,
`simAws.account("...").region("...").apiGatewayV2()`.

## The API is the aggregate root

`api/sim-http-api.ts` holds the stored simulated resource, and owns the stores for everything under
it:

```text
SimHttpApi
├── SimHttpApiAuthorizerStore    authorizers, keyed by allocated id
├── SimHttpApiIntegrationStore   integrations, keyed by allocated id
├── SimHttpApiRouteStore         routes, keyed by route key
└── SimHttpApiStageStore         stages, keyed by stage name
```

Authorizers, routes, integrations and stages are all addressed by `ApiId` on real AWS and none of
them outlives the API, so they live on the API rather than in service-level maps that would have to
carry the `ApiId` alongside them. Deleting an API therefore deletes everything under it by
construction.

The API also carries the `SimHttpApiJwtIssuerKeys` port its authorizers verify against, for the same
reason: a served request finds the API and nothing else.

A custom domain name is the one thing under this service that the API does not own.
`domain/sim-http-api-domain-name.ts` holds it, and owns its API mappings for the reason the API owns
its routes. A mapping is addressed by domain on real AWS and none of them outlives the domain.

```text
SimHttpApiDomainName
└── SimApiMappingStore        API mappings, keyed by allocated id
    └── SimApiMapping         a base path, an API id and a stage
        └── SimApiMappingKey  the base path, as segments
```

The domain and the APIs it maps live in one Account and Region, as they do on AWS, which is why a
mapping names an API id and nothing more.

Deleting one of them is `DeleteRoute`, `DeleteIntegration` or `DeleteStage`, each taking its own
resource out of the store holding it. `SimHttpApi.assertIntegrationDeletable` is the one rule
crossing two of those stores: an integration a route still targets is refused, as it is on real AWS,
so it lives on the API rather than in the command that asks.

## WebSocket APIs

`websocket/` holds what a WebSocket API does differently. `SimWebSocketApi` and `SimHttpApi` both
extend `api/sim-api-gateway-v2-api.ts`, which owns the authorizers, integrations and stages. One
`SimHttpApiStore` holds both, because an API id is unique across the two protocols.

```text
SimWebSocketApi
├── SimHttpApiAuthorizerStore
├── SimHttpApiIntegrationStore
├── SimHttpApiStageStore
├── SimWebSocketRouteStore                routes, keyed by route key
├── SimWebSocketRouteSelectionExpression  the route key a message asks for
└── SimWebSocketConnectionStore           open connections, keyed by connection id
```

A `SimWebSocketRoute` holds its one route response, because `$default` is the only key AWS has for one.

The commands in `command/` authorize the caller and then hand over to `websocket/command/` for a
WebSocket API.

`websocket/serve/sim-web-socket-endpoint.ts` answers a client connecting, sending a message and
closing. It knows nothing of the transport. A transport passes in the upgrade request and gives a
`SimWebSocketClient`, the two callbacks a connection sends to and closes. There are two transports, and
`SimAwsWebSocketRequestRouter` routes and authenticates the upgrade request for both:

- `src/serve/http/web-socket/` is the in-process one, behind `SimAwsHttp.connectWebSocket`.
- `src/serve/http/local-server/web-socket/` is the local server's. The `ws` package checks the
  handshake and speaks the protocol. `SimLocalWebSocketSession` runs `$connect` from its `verifyClient`
  hook, after the handshake is checked and before the upgrade is answered. A post can reach a
  connection before `ws` has a socket for it, and `SimLocalWebSocketClient` holds it until then.

`ws` is an optional peer dependency. `sim-ws-module.ts` loads it for the first upgrade request, and
describes the parts of it used here in types of its own. The published types never mention `ws`.

`SimWebSocketAddressResolver` finds the API and stage a URL reaches, on the generated endpoint or
through an API mapping. Connections and the management API both go through it.

`SimWebSocketConnectionLimits` keeps one task per open connection on the background scheduler, due at
the nearer of the two time limits. A message only moves `lastActiveAt`. The task reads that when it
runs, and goes back on the clock if the connection has time left.

`SimWebSocketAccessLog` describes an event and its outcome, and `serve/sim-stage-access-log-writer.ts`
writes the line for either protocol.

`websocket/serve/auth/` authorizes a client before the `$connect` function runs.
`SimWebSocketConnectAuthorizer` picks the IAM or the Lambda authorizer from the route. Each answers
with a refusal or a `SimWebSocketAdmission`. The connection keeps the admission, and the event
builder copies it into every later event. `SimWebSocketAuthorizerResponse` reads what an authorizer's
function returned, and refuses the client for any answer it cannot read. `SimWebSocketAuthorizer`
extends `SimHttpApiAuthorizer` so one store, one invoke permission check and one CloudFormation
adapter cover both protocols.

`websocket/management/` is the `@connections` management API. `SimWebSocketManagement` finds the API
from the endpoint a request addressed, authorizes `execute-api:ManageConnections` in the Account that
owns the API, and then looks the connection up. Two callers reach it:

- `SimWebSocketManagementSdkCommandRouter` reads the endpoint from the intercepted client. It is
  registered by environment in `resolveSimSdkCommandRouter`, because the endpoint decides the Account
  and Region.
- `SimWebSocketManagementController` reads `@connections/{connection_id}` from the path of a request. A
  served request comes through `SimExecuteApiController`. A request from an SDK bundled into function
  code comes through `SimLambdaExecuteApiOutbound`, which passes no caller, and the execution Role
  applies.

The resource authorized ends in the literal text `@connections/{connectionId}`. AWS documents no such
form. It is taken from the resource in AWS's own access denied messages, quoted in
[aws/aws-cdk#18410](https://github.com/aws/aws-cdk/issues/18410).

## Matching a request

`api/sim-http-api-match.ts` is the entry point: the stage first, then the route, then the integration
behind that route.

`SimHttpApiMatcher.matchInStage` is the entry point for a request whose stage is already settled.
That is how a request through a custom domain arrives. The API mapping names the stage, and its base
path is what comes off the front of the path. Route selection is the same either way.

The stage goes first because a named stage is a path segment the routes know nothing about, so
`/dev/pets/6` served from stage `dev` reaches route selection as the path `/pets/6`.
`api/stage/sim-http-api-stage-selector.ts` takes that segment off, or falls back to the `$default`
stage, which is served at the root and keeps the whole path.

Routes are then matched by `api/route/`:

```text
SimHttpApiRouteKey            $default, or a method and a path
├── SimHttpApiRouteMethod     GET, ANY and friends, and how specific each is
├── SimHttpApiRoutePath       the segments, and matching a request path against them
│   ├── SimHttpApiLiteralSegment    pets
│   ├── SimHttpApiVariableSegment   {petId}
│   └── SimHttpApiGreedySegment     {proxy+}
└── SimHttpApiRouteRank       which of two matching routes wins
```

Three things are worth knowing here:

- Segments are matched one at a time rather than compiled to a regex. Selection has to compare two
  routes at the segment where they first differ, and a character count gives the wrong answer:
  `GET /a/{b}/ccccc` has more literal characters than `GET /a/b/{c}` and is less specific where it
  matters. `SimCloudFrontPathPattern` counts characters for the same reason CloudFront can, which is
  that it has no segments and no captures.
- Each kind of segment is its own small class answering the same questions, so matching is a loop
  rather than a switch. This is also what keeps the code inside the repo's complexity and file-size
  limits, and what absorbs `noUncheckedIndexedAccess` on the segment arrays.
- The whole precedence rule is in `SimHttpApiRouteRank.compareTo`, in one place, with the parts AWS
  documents and the parts that are only observed marked separately.

A route is stored under its route key signature, which is the key with parameter names erased. That
is the identity real API Gateway gives a route: `GET /pets/{id}` and `GET /pets/{petId}` are one
route, and creating the second is a conflict.

## Authorizing a request

`api/authorizer/` holds the two kinds of authorizer an API stores, and everything the JWT one's
decision needs:

```text
SimHttpApiAuthorizer             an id, a name, and which kind it is
├── SimHttpApiJwtAuthorizer      which token a route asks for, and who signed it
│   ├── SimHttpApiIdentitySource which header or query parameter carries the token
│   ├── SimHttpApiJwtConfiguration  the issuer trusted and the audiences accepted
│   └── SimHttpApiJwtVerification   the ordered checks, answering an authorization
│       ├── SimHttpApiJwtClaimChecks the issuer, the audience, then the time claims
│       └── SimHttpApiJwtClaims      the claims as the handler receives them
└── SimHttpApiRequestAuthorizer  which function decides, and what it needs first
    ├── SimHttpApiIdentitySources   the sources a request has to carry, as a list
    │   ├── SimHttpApiHeaderIdentitySource       one request header
    │   ├── SimHttpApiQueryStringIdentitySource  one query string parameter
    │   └── SimHttpApiRouteKeyIdentitySource     the route that matched
    └── SimHttpApiAuthorizerResultCache  the decisions already made
```

The two share an id, a name and nothing else, which is why the base is abstract rather than a class
with optional members: a JWT authorizer holds configuration and no function, a `REQUEST` authorizer
holds a function and no configuration, and neither reads the other's half. A route names one by id,
and `CreateRoute` refuses a route whose authorization type and authorizer disagree, since such a
route is refused by AWS and could only be served here by guessing which half applied.

`SimHttpApiIdentitySources` is a list because a `REQUEST` authorizer takes several, while a JWT
authorizer takes exactly one and `SimHttpApiJwtAuthorizerInput` is where that single-source rule
lives. Each kind of source is its own small class answering the same question, in `identity/`, for
the reason the route path segments are: `$context.routeKey` reads the matched route rather than the
request, so a single class would carry a flag per form and a branch per flag.
`SimHttpApiIdentitySourceParser` reads an expression into one of them, and has two entry points: a
JWT authorizer parses with `requestSource`, since it reads the token the client sent and a route key
is not one.

`SimHttpApiAuthorizerResultCache` is what `AuthorizerResultTtlInSeconds` configures, and it belongs
to the authorizer because it outlives one request and one server the way the authorizer does. It
holds no clock: the caller passes the instant it is asking about, so expiry follows the simulation's
clock and a test advances time rather than waiting. Its key is the identity source values and
nothing else, which is why one decision covers every route of the API using the authorizer until
`$context.routeKey` is added as a source.

The token parsing and RS256 verification itself is `src/util/jwt/`, which knows nothing about API
Gateway. It is real verification against the issuer's published JWK, with `node:crypto`: nothing is
stubbed, and no verification library is imported.

An authorizer names its issuer by URL and nothing else, because a JWT authorizer accepts any OIDC
issuer. `SimHttpApiJwtIssuerKeys` is the port that turns that URL into keys, and
`SimCognitoHttpApiJwtIssuerKeys` is the adapter over `SimCognitoUserPoolRegistry`, in the same shape
as `SimAcmDnsRecords` and `SimRoute53AcmDnsRecords`. A standalone `SimApiGatewayV2` gets
`SimHttpApiNoJwtIssuerKeys`, where every issuer publishes nothing, so a JWT route stays closed rather
than admitting a token it could not check.

Nothing is fetched over HTTP, deliberately. `SimCognitoOpenIdConfiguration` publishes an `issuer`
naming the localhost origin it is served from, while a token's `iss` names the real AWS URL, so an
OIDC-conformant discovery client would reject its own pool's tokens. Resolving in process compares
`pool.issuerUrl` against the token's `iss`, and both come from the same getter.

`SimHttpApiAuthorization` is what a decision answers with: `SimHttpApiAdmitted`, carrying whatever the
event needs to describe the caller, or `SimHttpApiRefused`, which is a 401 for everything up to and
including claim validation, a 403 for an unmet route scope, an IAM refusal or a Lambda authorizer
that said no, and a 500 for a Lambda authorizer that could not answer at all.

The other kind of route authorization is `AWS_IAM`, which has nothing under `api/authorizer/` at all:
it configures nothing on the API, so there is nothing to store. It lives entirely in `serve/auth/`,
because it is decided from the request rather than from anything the API holds.

`registry/sim-http-api-registry.ts` is the one thing outside that tree. A served request carries the
API id and the region in its hostname, but not the Account, so the registry maps an id to the
Account that owns it. Ids are allocated there, which is what makes them unique across every Account
and Region of one simulated AWS.

`registry/sim-http-api-domain-registry.ts` is the same hop for custom domains, and it does one more
job. A request to a custom domain carries a hostname and nothing saying it is an API Gateway
hostname at all, so the registry implements `SimAwsServiceHosts` and answers simulated DNS about the
names it holds. `SimCognitoDomainRegistry` does the same for a user pool domain, and the two are
asked at different points of resolution. A hosted-zone record for a custom domain name outranks the
API Gateway claim, the way the custom domain name is reached through a record on AWS, and
`SimAwsScopedServiceRegistries` says which claims a record outranks by which of the two
`SimAwsAnyServiceHosts` it gathers them into.

A domain holds two hostnames, and the registry indexes both. One is the name the domain was created
with. The other is the `d-<id>.execute-api.<region>` endpoint API Gateway issued it, built by
`domain/sim-http-api-domain-endpoint.ts` and read back there by `SimRoute53ServiceTargetResolver`.
That endpoint has the shape of an API's own endpoint (the `d-` prefix is what separates them), and
the resolver reads it ahead of that one.

## Command handling

`command/` holds one directory per resource area, each with the structural command types
(`*.command.ts`) and the handler class for that area. `command/sim-http-api-access.ts` is the shared
step every command naming an API goes through: authorize first, then look the API up, so a caller
with no permission is told so rather than told the API does not exist.

`command/api/sim-http-api-import-commands.ts` is the odd one out: `ImportApi` creates an API and then
everything under it, so it drives the other command classes rather than the stores. It authorizes
once, against the API collection `CreateApi` addresses, because an import is one request and there is
no API id to name anything under yet. A document it refuses part way through leaves no API behind,
which is the error category AWS describes.

`command/sim-api-gateway-v2-unsimulated-input.ts` refuses the inputs this simulation does not model.
It works from an allow-list of the options each command accepts, so an option nobody thought about
is refused rather than silently dropped.

`command/authorizer/` is the one area whose input reading is split by kind. `CreateAuthorizer` takes
one input describing either kind of authorizer, so `simHttpApiAuthorizerInput` picks the reader for
the type asked for, and each reader states what its own kind requires and refuses what belongs to
the other. The command handler itself then knows only that an authorizer came back.

### IAM

API Gateway is unusual in what it asks IAM. The action is the HTTP method of the underlying REST
call, `apigateway:POST` and friends, not a name matching the SDK operation, and the resource is the
request path rather than an ARN naming a resource type. So `CreateRoute` on API `a1b2c3d4e5` asks
whether the caller may `apigateway:POST` on `arn:aws:apigateway:<region>::/apis/a1b2c3d4e5/routes`.
Those ARNs carry no Account id, which is not an omission: API Gateway control-plane ARNs leave the
Account segment empty. `command/authorize/sim-api-gateway-v2-authorizer.ts` is where that mapping
lives.

## Importing an OpenAPI document

`openapi/` turns an OpenAPI 3.0 document into the routes, integrations and authorizers of an API that
already exists. Two entry points reach it, `ImportApi` and an `AWS::ApiGatewayV2::Api` `Body`, and
they differ only in how the document arrives: CloudFormation serialises the inline JSON object it
resolved and calls `importApi`, so there is one translator and one set of refusals.

Nothing here restates a rule a command already states. Route key grammar, payload format, integration
URIs and issuer validation are all met by going through `CreateRoute`, `CreateIntegration` and
`CreateAuthorizer`, and `SimHttpApiOpenApiCommand` gives whatever one of them refuses the pointer of
the member that produced the input. A conflict, such as the one two paths whose parameters differ
only by name produce, is passed on as it is.

```text
SimHttpApiOpenApiDocument         the root, and the version check
├── SimHttpApiOpenApiValue        one value at a pointer, and the shapes it can be
│   └── SimHttpApiOpenApiObject   the members under one object
├── SimHttpApiOpenApiPointer      RFC 6901 pointers, built up as the readers descend
├── SimHttpApiOpenApiPaths        the path map
│   └── SimHttpApiOpenApiPathItem the keys within one path
│       └── SimHttpApiOpenApiOperation  one operation's integration and security
├── SimHttpApiOpenApiIntegrations       the integration behind each operation
│   ├── SimHttpApiOpenApiIntegrationReferences  the one $ref form, created once
│   └── SimHttpApiOpenApiIntegration            the extension object
└── SimHttpApiOpenApiSecuritySchemes    scheme to authorizer, created once
    └── SimHttpApiOpenApiSecurityScheme one scheme
```

The decomposition is not decoration. The refusal surface is most of the work here, and a single
document reader would not survive the `max-lines` or `complexity` lint rules.

Most of an OpenAPI document is ignored, which is what AWS does with it. `requestBody`, the content
schemas under `responses` and `components.schemas` are valid OpenAPI that HTTP APIs do not support,
so there is no JSON Schema to understand and no `$ref` to resolve across schema trees. The one
reference form that must resolve is the single-level local one into
`components.x-amazon-apigateway-integrations`.

`cfn/sim-cfn-http-api-imports.ts` is the CloudFormation side of the same rule: an `Api` declaring the
API as a document creates its own routes, so a sibling Resource creating another one on that API
fails the stack rather than deploying a template written two ways at once.

## Serving

`serve/` turns a localhost HTTP request into a Lambda invocation or a request to an HTTP endpoint:

1. `sim-http-api-serving.ts` settles what serves the request, and the service target says which of
   the two ways in it came by. An `executeApi` target is the endpoint API Gateway generated. The
   request hostname has to be that endpoint's own, and any other `Host` gets a 403 before a route is
   looked at, which is also what `DisableExecuteApiEndpoint` produces. An `apiGatewayDomain` target
   is a custom domain, where the request path picks the API mapping and the mapping names the API
   and the stage. `sim-api-gateway-v2-router.ts` is the lookup under both: the API from the
   registry, the domain from the domain registry, and
   the integrated function from the integration's ARN. The function is looked up in the Account and
   Region its own ARN names, which need not be the API's, and the router hands back that Account's
   IAM alongside the function. A version or alias qualifier on the ARN is resolved here, once per
   request, by `SimLambda.getSimFunctionTarget`, which is what every simulated service delivering to
   a qualified function ARN goes through. That is what lets a route follow an alias after
   `UpdateAlias` moves it. A qualified URI gives the router two things. One is the version to
   invoke. The other is the resource the invoke permission is decided against. For an alias the two
   differ, and the permission belongs to the alias.
2. `serve/auth/sim-http-api-route-authorizer.ts` asks whether the client may have the matched route.
   This comes first, before the integration is even looked up: a request presenting no credentials is
   refused whether or not the integration behind the route would have worked. It settles which kind
   of authorization the route asks for and hands the decision to the one that makes it:

   ```text
   SimHttpApiRouteAuthorizer
   ├── NONE     admits everyone, with no caller to describe
   ├── JWT      SimHttpApiJwtRouteAuthorizer, over the API's own authorizers
   ├── AWS_IAM  SimHttpApiIamRouteAuthorizer, evaluating execute-api:Invoke
   └── CUSTOM   SimHttpApiRequestRouteAuthorizer, invoking a Lambda function
   ```

   The `CUSTOM` one is the reason this step is asynchronous: it invokes a function and waits for it.
   `SimHttpApiRequestRouteAuthorizer` itself only settles what the request carries and hands the
   rest to two collaborators: `SimHttpApiAuthorizerDecisions` reuses a decision already made for
   those identity source values, and `SimHttpApiAuthorizerInvocation` asks the function when there
   is none to reuse. Which answers are held is the whole of the first: a refusal is held the way an
   admission is, and an authorizer that could not answer at all is not held, since there is no
   answer to hold. Three more collaborators split the invocation, since none of them is small:
   `SimHttpApiAuthorizerEventBuilder` builds the event, over the shared payload 2.0 builder;
   `SimHttpApiAuthorizerResponse` reads whichever of the two answer shapes came back; and
   `SimHttpApiAuthorizerPolicy` puts a returned policy document to IAM, evaluating it as the only
   policy in the decision, since there is no IAM principal behind it to gather policies for.

   The IAM one asks the API's own Account, which the router resolves, and supplies no resource
   policies, because an HTTP API has none. That is also what makes a caller from another Account
   always refused: a cross-Account request needs an Allow from the resource side. The resource is the
   `execute-api` ARN of the request, built by `api/sim-http-api-execute-api-arn.ts` from the concrete
   method and path rather than from the route key.

3. `serve/auth/sim-http-api-invoke-authorizer.ts` asks whether the API may invoke a function at all.
   The decision itself belongs to Lambda and is made by
   `src/service/lambda/command/authorize/sim-lambda-service-invoke-authorizer.ts`, which every
   simulated service invoking a function goes through. This supplies the part API Gateway knows: the
   service principal `apigateway.amazonaws.com`, `AWS:SourceArn` from
   `api/sim-http-api-execute-api-arn.ts`, and the API's own Account as `AWS:SourceAccount`, which is
   the Account the source ARN names rather than the one owning the function. A URI ending in a
   version or an alias is decided against that resource and its own policy. An integration on
   `orders:live` needs a grant made on `live`. A function with no matching permission answers 500
   and is never invoked, as it is on real AWS. Both an integration's
   function and an authorizer's go through this, under different ARNs: the route for one,
   `<apiId>/authorizers/<authorizerId>` for the other. That ARN builder carries the reasoning for
   what the method and path segments of the ARN hold, since neither is documented by AWS.
4. `sim-http-api-integration-invocation.ts` invokes the integrated function and turns its result into
   the response. `sim-http-api-endpoint.ts` describes the API, the matched route and the stage as a
   `SimPayload2Endpoint`, including what the route captured from the path. `requestPath` on that
   endpoint is what the event reports as `rawPath`, and it is where an API mapping's base path has
   already come off: AWS documents `rawPath` as not carrying the mapping value, unlike a named
   stage's own segment. An integration whose target is a `SimHttpApiHttpTarget` goes to
   `sim-http-api-http-proxy.ts` instead. `sim-http-api-http-proxy-request.ts` builds the outgoing
   request, and `SimAwsHttp` serves it in process, the way sim CloudFront reaches a custom Origin. A
   host simulated Route53 does not resolve is a 503. So is a request that has been through 10
   integrations, counted in `sim-http-api-http-proxy-depth.ts`, because an integration can name its
   own API. Steps 3 and 5 are for a Lambda function.
5. `src/serve/payload-2/` builds the payload format 2.0 event and turns the handler's result back
   into an HTTP response. That machinery is shared with Lambda Function URLs, which speak the same
   format. An integration taking payload format
   1.0 goes through `payload-1/` instead, which adds what an HTTP API says about itself to the event
   `src/serve/payload-1/` builds for a REST API.
6. `sim-api-gateway-v2-error-response.ts` answers the cases where there is nothing to proxy to, and
   `sim-http-api-refusal-response.ts` maps a route authorization refusal onto one of them. The field
   is lower-case `message`, which is what an HTTP API uses; a Function URL uses `Message` for the
   same thing.

### Cross-origin requests

`SimHttpApiCors` decides which CORS headers a request's origin gets. A preflight reaches it only when
no route takes the request. The serving resolver looks for a route first, because a `$default` or
`ANY` route takes `OPTIONS` along with everything else. The serve pipeline applies the headers to a
response that came from an integration, and leaves a response of the endpoint's own alone.

## Invocation events without a request

`factory/http-api-proxy-event.factory.ts` exports `httpApiProxyEventFactory`, which makes the same
events for a test that calls an integration handler directly rather than serving it.

Only the endpoint style lives here. The factory is `src/serve/payload-2/sim-payload-2-event.factory.ts`,
shared with Lambda Function URLs, and this service supplies what an HTTP API calls itself: the API
id, the `execute-api` hostname, the default stage, and the route key. The route key is the one place
the two styles differ by more than a constant, because an HTTP API's names the method and the path,
so it is read both ways: a request settles the route key it would have matched, and a route key
settles the request, except where its path is a template, which captures nothing on its own.

## CloudFormation

`cfn/` creates the seven `AWS::ApiGatewayV2::*` Resource types this simulation deploys, one directory
per area, each with a creator and a properties reader:

```text
cfn/
├── sim-cfn-api-gateway-v2-resource-factory.ts   switches on the bare type name
├── sim-cfn-api-gateway-v2-skipping-factory.ts   skips what is not simulated
├── sim-cfn-api-gateway-v2-property-parser.ts    the allow-list of properties
├── sim-cfn-api-gateway-v2-property-values.ts    the value shapes each may take
├── sim-cfn-api-lookup.ts                        finds an API of either protocol
├── sim-cfn-http-api-template.factory.ts         the HTTP API template tests deploy
├── sim-cfn-web-socket-api-template.factory.ts   the WebSocket API template tests deploy
├── sim-cfn-http-api-imports.ts                 which APIs a Body declared
├── api/         Api, and the Body an imported one carries
├── authorizer/  Authorizer
├── domain/      DomainName and ApiMapping
├── integration/ Integration, and the two IntegrationUri forms
├── route/       Route and RouteResponse
└── stage/       Stage
```

`domain/` holds two types rather than one, because a mapping is addressed by the domain holding it
and neither is a part of an API. That is also why the resource deleter reaches both directly instead
of through `SimCfnHttpApiPartDeleter`, which finds an API from a Resource's `ApiId` first.

Every creator goes through the ordinary command, so a template is held to the same rules an SDK
caller is, and the refusals above apply to a deployed Resource as well. Each properties reader states
the properties its type simulates and records every other one against the Resource.

A command refuses with `SimApiGatewayV2Unsimulated` where AWS would have accepted the input, and with
`SimApiGatewayV2BadRequest` where AWS refuses it too. An SDK caller sees a `BadRequestException` for
both. `SimApiGatewayV2SkippingCfnResourceFactory` skips a Resource refused with the first, and the
second fails the Stack. A new refusal has to pick the right one of the two.

A `Ref` to a skipped Resource resolves to its logical ID. `requireNoSkippedReference` finds a Resource
holding one before any command runs, and skips that Resource as well. A route whose authorizer was
skipped is left out this way, and is never served open.

The same creators deploy a WebSocket API, and the commands tell the protocols apart. The readers for a
route, an integration and a stage ask `simCfnWebSocketApi` which protocol their `ApiId` has, because the
two simulate different properties.

An API with no `$connect` route accepts every client. When a `$connect` route is skipped, the skipping
factory calls `SimWebSocketApi.refuseClients`, and `SimWebSocketEndpoint` refuses clients until the API
has a `$connect` route.

The CloudFormation-facing `Ref` and `Fn::GetAtt` values live in
`src/service/cloudformation/resource/cfn/apigatewayv2/` instead, beside the other services' adapters,
so the simulated API, route, integration and stage objects stay service-focused.

## What is deliberately refused

Each of these is refused by name rather than accepted and ignored, because an API that looked
configured to the request that configured it and unconfigured to everything else is the failure this
simulation exists to avoid:

- a `WEBSOCKET` protocol type beside a `Body`, and the `RouteKey`/`Target` quick-create shorthand
- authorization on a WebSocket API route other than `$connect`, and a `JWT` authorizer on a WebSocket
  API, both with AWS's own message
- a custom domain name mapped to APIs of both protocols, and a WebSocket API under a base path of more
  than one segment
- a client of a WebSocket API whose `$connect` route a template could not deploy
- `Tags`, and a `CorsConfiguration` member AWS does not have
- an integration type other than `AWS_PROXY` and `HTTP_PROXY` (`MOCK` on a WebSocket API), and an `AWS_PROXY` integration URI
  that is not a Lambda function ARN, with or without a version or alias qualifier
- a VPC link or a stage variable in an `HTTP_PROXY` integration, and payload format `2.0` on one
- a malformed route key, refused at `CreateRoute`, which is where real API Gateway refuses it
- an `AuthorizerId` or `AuthorizationScopes` on a route that has no use for either, and an
  `AuthorizerId` naming an authorizer of the kind the route's authorization type does not take
- a `Policy` on `AWS::ApiGatewayV2::Api`, with a message of its own: AWS has no such property, since
  an HTTP API has no resource policy
- an option belonging to the other kind of authorizer, such as an `AuthorizerUri` on a `JWT`
  authorizer or a `JwtConfiguration` on a `REQUEST` one
- an unstated `PayloadFormatVersion` or `AuthorizerPayloadFormatVersion`, and `EnableSimpleResponses`
  on an authorizer taking payload format `1.0`
- an `AuthorizerResultTtlInSeconds` outside the range AWS accepts, and one set on an authorizer
  with no `IdentitySource`, since there would be nothing to key the held decision on
- an `AuthorizerCredentialsArn`, since the function's own resource policy is the whole decision
- more than one `IdentitySource` on a `JWT` authorizer, `$context.routeKey` on a `JWT` one, and an
  identity source naming none of the three forms read here
- a stage name that is neither `$default` nor something a URL path segment could hold, and a stage
  without `AutoDeploy: true`, since Deployments are not simulated and such a stage serves nothing on
  real AWS
- a `DomainNameConfigurations` entry with an `EndpointType` other than `REGIONAL`, and a
  `MutualTlsAuthentication`, since an edge-optimized domain is a REST API feature and nothing here
  speaks TLS
- an `ApiMappingKey` with a leading or trailing slash, or an empty segment inside it, since trimming
  one would serve a base path the command was never given
- `MaxResults`/`NextToken`, since every list command answers in full
- an OpenAPI document that is not 3.0.x, and every member of one this simulation cannot apply, each
  refused with the JSON pointer of the member rather than dropped
- `FailOnWarnings: false`, since everything an import cannot apply is refused rather than warned
  about, which is what `true` asks for

See [docs/services/apigatewayv2/README.md](../../../docs/services/apigatewayv2/README.md) for the
user-facing limitations.
