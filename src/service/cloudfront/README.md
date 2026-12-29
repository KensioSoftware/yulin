# Simulated CloudFront implementation

Sim CloudFront usage docs: [`../../../docs/services/cloudfront/README.md`](../../../docs/services/cloudfront/README.md)

This directory contains the simulated CloudFront service implementation.

The implementation focuses on behaviour that is useful for isolated tests and local development. It
does not try to reproduce every CloudFront feature, but it should emulate supported behaviour
consistently enough that application code can interact with it through familiar AWS SDK commands and
HTTP requests.

## Entry points

- `sim-cloudfront.ts` is the main in-memory service object. It owns simulated CloudFront resources
  for one account/region scope.
- `index.ts` exports the public CloudFront simulator API for `@kensio/yulin/cloudfront`.
- `globals.ts` provides optional CloudFront Function global types for users who want them.

## Command handling

AWS SDK-style operations are implemented under `command/`.

Each supported command has its own directory containing:

- command input/output typing
- a handler that applies AWS-like validation and state changes
- tests for the simulated command behaviour

It's important that nothing under `src/` imports from the real AWS SDK packages. Otherwise, users
would have to install all AWS SDKs to be able to use Yulin. Instead, we define interfaces that have
a similar shape to the real AWS SDK types. The tests use the real AWS SDK classes to confirm that
those shapes fit the real AWS SDK types.

Current command areas include:

- `create-distribution/`
- `get-distribution/`
- `update-distribution/`
- `delete-distribution/`
- `create-function/`
- `delete-function/`

## Key value stores

`key-value-store/` holds the store model and the collaborators the commands share.

The store is reached through two different AWS SDK clients, so it is reached two ways here. The
CloudFront client owns the resource, and its five commands are under `command/key-value-store/`,
grouped behind `SimCfKeyValueStoreCommands` and reached as `simCloudFront.keyValueStores()`. The key
value store client owns the data, and its six commands are under `command/key-value-store-data/`,
behind `SimCloudFrontKeyValueStoreApi` and reached as `simAws.cloudFrontKeyValueStore()`. Both work
on the same `SimCloudFrontKeyValueStoreRegistry`, the way both AWS clients work on one store. This
mirrors how sim DynamoDB Streams is a second API over sim DynamoDB's state rather than a service of
its own.

`DescribeKeyValueStore` is a command name both clients have, answering with different things. They
do not collide because SDK interception resolves the router by the client's AWS service before it
looks up the command name.

`SimCfKeyValueStoreAccess` is what every command is given: the registry, IAM and the clock. Its
`authorizedByName` resolves a store and authorizes the action on the store's ARN, and authorizes
against the store wildcard first when the name resolves to nothing, so an unauthorized caller cannot
learn which names exist.

`SimCfKeyValueStoreUsers` decides whether a store can be deleted.
`SimCffKeyValueStoreUsers` under `cff/kvs/` is what answers, by reading the Function map live. It
stays an interface because the delete command has no business knowing about Functions, and because a
standalone `SimCloudFront` with no Functions has nothing to ask.

### Reading a store from a Function

`cff/kvs/` holds what a Function reaches a store through. `cffCloudFrontModule` builds the `cf` a
Function sees, closed over that Function's own store, and `CffKvsHandle` is what `cf.kvs()` returns.
The handle is read-only: a Function can never write to a store, so there is deliberately no method
for it.

The two kinds of Function reach `cf` differently, which is the whole difficulty here. Source code
runs in a `vm` context, so `cf` goes in as a context global and `cffSourceWithoutCloudFrontImport`
rewrites `import cf from "cloudfront"` into a binding to it: a `vm.Script` is not a module, so the
import would otherwise be a syntax error. A Function given as a function reference is an ordinary
closure with no sandbox, so `simCffCloudFrontGlobal` holds its module in an `AsyncLocalStorage` store
for the length of the invocation and a global `cf` accessor resolves to it. The store follows the
invocation across await points, which matters because reading a key value store is awaited, and it
is what keeps two concurrently running Functions reading their own stores. This mirrors
`SimProcessEnvironment`, which does the same thing for a Lambda or ECS handler's `process.env`.

Reading a store is asynchronous, so `SimCloudFrontFunction.handleViewerRequest` and
`handleViewerResponse` return promises and `SimCffApplicator` awaits them. A synchronous handler
still works unchanged: awaiting a plain value is what makes both shapes the same.

These enforce the `IfMatch` ETag. The data API requires it on every write and CloudFront refuses a
stale one.

The main `SimCloudFront` class owns the Distribution, Function and response headers policy maps
and nothing else. The key value store registry is owned by `SimCloudFrontCommands` instead, because
the facade never reads it.
`SimCloudFrontCommands` holds the collaborators every command shares (IAM, the registry, the Origin
resolvers, the background scheduler) and builds the handlers, so the facade stays state plus
delegation.

## Distribution model

Distribution state lives under `Distribution/`.

A simulated Distribution tracks the parts of CloudFront configuration that are needed at request
time, including:

- Distribution ID and domain names
- alternate domain names
- Origins
- Cache Behaviors
- CloudFront Function associations
- the default root object
- custom error responses
- whether the Distribution is enabled

The `Distribution/configurator/` classes translate AWS-style `DistributionConfig` input into the
internal Distribution model.

### Updating and deleting

CloudFront takes a whole `DistributionConfig` on an update rather than a patch, so
`UpdateDistribution` applies it as a replacement: `replaceConfiguration` on the Distribution drops
everything derived from the previous config, and the same configurators then apply the new one from
scratch. The alternate domain names are resynchronized in the registry around that, so a name the
update drops is free for another Distribution.

`assertSimCfDistributionDeletable` holds the rule that CloudFront will not delete a Distribution
that is still serving. Deleting also deregisters the Distribution from `SimCloudFrontRegistry`,
which is what actually stops it serving: request routing reads the registry rather than one
Account's own Distribution map.

A Distribution takes a new ETag from each update. `assertSimCfIfMatch` compares it with the
`IfMatch` of a write, for Distributions and Functions alike. A Distribution is `InProgress` until the
background scheduler deploys it, and `assertSimCfDistributionDeletable` refuses it until then.

`SimCfDistributionReads` holds `GetDistributionConfig` and `ListDistributions`. `simCfPage` takes one
page from a listing for every command that pages.

### Function versions

A `SimCloudFrontFunction` holds a `SimCffVersion` in `DEVELOPMENT` and one in `LIVE`. Each has its
own code, config, ETag and key value store. `update` replaces the first and `publish` copies it to
the second, and a Distribution runs `LIVE`. `DeleteFunction` asks `simCfDistributionsUsingFunction`
for the Distributions running a Function before it removes one. The CloudFormation deleter skips
that question, because a Stack update here replaces a Function that CloudFormation changes in place.

### Default root object and custom error responses

`SimCloudFrontCustomErrorConfigurator` refuses configuration CloudFront refuses: an `ErrorCode`
outside the set CloudFront supports, and a `ResponsePagePath` or `ResponseCode` given without the
other. A rule with neither only configures error caching, which nothing here caches, so it is
accepted and left out of the internal model. `DefaultRootObject` beginning with a forward slash is
refused for the same reason: in real CloudFront it answers the Distribution root with a 403, so a
Distribution carrying one is not worth creating.

`SimCfCustomErrorResponder` under `controller/error/` puts the rule's page in place of the Origin's
error. The page is fetched as a request of its own, through the Behavior its own path matches. A
Distribution can keep its error pages on an Origin of their own, away from the content that failed,
as CloudFront does.

An S3 Origin reads that page through `SimCfS3OriginSigner` like any other Object. A page behind an
origin access control is read as the CloudFront service principal for that Distribution, and the
Bucket policy CDK writes for one covers it. A page the Bucket does not hold is a different matter.
That policy grants `s3:GetObject` and no `s3:ListBucket`. The read is refused, and the refusal
reaches the viewer as a 403 in place of the Origin's own error. A Bucket the site's build was never
loaded into answers exactly this way.

### Viewer certificates

`distribution/viewer-certificate/` holds the checks CloudFront applies to a Distribution's ACM
certificate. They run before any Distribution state is allocated, because CloudFront rejects the
whole request.

`SimCloudFrontViewerCertificateValidator` rejects, all as `InvalidViewerCertificate`:

- a certificate outside `us-east-1`, which is the gotcha worth simulating: nothing else in a stack
  cares which Region the certificate is in, so the mistake only surfaces at deploy time;
- an ARN that resolves to no certificate;
- a certificate that is not `ISSUED`;
- alternate domain names the certificate does not cover.

`SimCloudFrontAliasCoverage` owns the last of those. A wildcard covers exactly one label, as in AWS:
`*.a.test` covers `www.a.test` but neither `a.test` nor `deep.www.a.test`.

The CloudFront API and CloudFormation capitalise this property differently, so both spellings are
accepted: `ACMCertificateArn`/`SSLSupportMethod` from the API, and
`AcmCertificateArn`/`SslSupportMethod` from `AWS::CloudFront::Distribution`.

Certificates are resolved through `SimAcmRegistry`, so a standalone `SimCloudFront` with no
registry checks nothing.

### Web ACLs

`web-acl/` holds what a Distribution's `WebACLId` means. `SimCfWebAclResolver` finds the web ACL an
ARN names, in the Account and Region the ARN carries, through that scope's simulated WAFv2.
`makeSimCfWebAclResolver` builds one over a `SimAws`. A standalone `SimCloudFront` has none, and
refuses any `WebACLId` for want of anywhere to find the web ACL.

`SimCfDistributionWebAcl` refuses a `DistributionConfig` naming a web ACL nothing created, and one
naming a `REGIONAL` scope web ACL, both as `InvalidWebACLId`. The check runs at create and at
update, before anything is applied, the way a missing response headers policy is refused.

## Request routing and handling

HTTP request behaviour is split across a few directories:

- `controller/` coordinates request handling for served CloudFront traffic.
  `controller/root-object/` substitutes the default root object for a request to the Distribution
  root, before Behavior resolution so that everything downstream sees the object being served.
  `controller/error/` replaces an Origin error with the Distribution's response page, after the
  Origin fetch. The response page is fetched through the same Behavior resolution and Origin
  fetching as any other request, so it can come from an Origin of its own.
  `controller/response-headers/` applies the Behavior's response headers policy, after the custom
  error response and before the viewer-response event. That ordering is CloudFront's own. An error
  page carries the policy's headers, and a viewer-response function that runs sees them in its event
  and can change them.
  The pipeline runs neither viewer-response applicator once the Origin has answered 400 or higher.
  CloudFront restricts both kinds of edge function that way. The status the pipeline reads is the
  Origin's, taken before the custom error response can replace it.
  `controller/web-acl/` puts the request through the Distribution's web ACL, first of all the stages
  and before Behavior resolution. CloudFront asks WAF ahead of every content-handling stage. A
  blocked request is answered with the web ACL's 403, and no Behavior, viewer-request function or
  Origin sees it. An allowing rule's custom request handling headers are added to the request that
  carries on.
  `controller/refusal/` holds the admission stage. It runs the web ACL guard, substitutes the default
  root object, resolves the Behavior and refuses a method the Behavior does not allow. Every request
  that gets past it has a Behavior and is one the Origin may see. A disabled Distribution is turned
  away before that stage.
  `controller/edge-headers/` writes the headers CloudFront adds. `Via`, `X-Amz-Cf-Id` and
  `X-Forwarded-For` go on every Origin request, and the first two go on every response. The
  `CloudFront-` headers go on only where one of the Behavior's policies lists them. They are written
  before the cache key is computed because a cache policy can key on them. `SimCfViewer` carries the
  viewer's address and the request ID through the pipeline.
- `router/` resolves an incoming `Request` to a simulated Distribution by CloudFront hostname or
  alternate domain name.
- `resolver/` chooses the Cache Behavior for a request path. The first listed pattern that matches
  wins, and the default Behavior is the one with no pattern.
- `controller/content/` answers a request from the Distribution's cache or from the Origin, and is
  where the custom error responder and the Origin stage now sit.
- `origin/` adapts CloudFront Origin requests/responses. `origin/s3/` reads a sim S3 Bucket through
  that Bucket's own GetObject command, while `origin/custom/` turns the Origin request back into an
  HTTP request and sends it into the wider simulated environment.

  Who an S3 Origin reads as is worked out per request by `SimCfS3OriginSigner`: as the CloudFront
  service principal where the origin access control signs, and anonymously otherwise, which is the
  unsigned request real CloudFront sends to the S3 REST endpoint. Either way the Bucket policy
  decides what the Distribution can serve. That is why `SimCloudFrontS3OriginResolver` answers with
  the Bucket and the sim S3 holding it rather than a bare `SimS3Bucket`: the read goes through that
  scope's command. A denial becomes a 403 from the Origin, which the Distribution's custom error
  response for 403 can then replace.

When a sim AWS is served on localhost, CloudFront requests are routed through this layer to find the
right sim Distribution, Origin and Behavior.

## Caching

`cache/` holds the cache itself, and `SimCfContentStage` under `controller/content/` is what the
pipeline asks. The stage reads the key first. A hit is answered there. `SimCfCacheFiller` runs the
Origin stage for everything else and stores what it answers. Which of the two origin events run on that miss is the
Origin stage's own business, since an `origin-request` function answering with a response of its own
leaves the Origin unread and nothing for `origin-response` to run on.

`simCfCacheableRequest` decides whether a request has a key at all, and answers with the policy
beside it. Four things leave a request without a key. Caching may be off for the `SimAws`. The
Behavior may have no cache settings here. Its `cachePolicyId` may resolve to no policy this
simulation holds, or it may name no policy and carry no `ForwardedValues` either. The policy it resolves to may have a `MaxTTL` of zero, which counts as caching nothing.
That is the `MaxTTL` `CachingDisabled` carries, and it keeps that Behavior reading the Origin every
time. And the method may be outside the Behavior's `cachedMethods`.

`simCfCacheEntryKey` builds the key from the request path, the query strings, headers and cookies
the policy names, the normalized `Accept-Encoding` where the policy enables gzip or brotli, the
request method and the edge. The parts go through `jsonStringify`, so that a value carrying a
separator cannot collide with another key. The method is in the key because a HEAD response carries
no body.

`SimCfDistributionCache` on the Distribution holds the bytes of a response. A body can be read once
and two viewers each need one, so storing hands back a new Response built from what was stored, and
the pipeline carries on with that. A status HTTP gives no body is rebuilt without one.

`simCfCacheTtlSec` settles how long an entry lives. It reads the Origin's `Cache-Control` through
`simCfCacheControl`, preferring `s-maxage` to `max-age` and `max-age` to `Expires`, and holds the
answer between the policy's `MinTTL` and `MaxTTL`. An Origin that asked for nothing gets the greater
of `MinTTL` and `DefaultTTL`. `no-store`, `no-cache` and `private` are respected where `MinTTL` is
zero. Where it is higher the floor overrides them, and the AWS
[expiration documentation](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)
carries a warning about that under its table.

`simCfHttpDateInstant` reads the `Expires` header, and takes only the three date formats RFC 9110
allows. `Date.parse` reads far more, including `12/31/2099` and `0`, and an HTTP cache treats both
as an object that expired already. asctime states no zone and HTTP reads it as GMT, so it is
rewritten with the zone spelled out before it is parsed.

A `SimCfCacheEntry` records the instant it was stored, off the Distribution's clock, and a
`SimCfCacheLifetime`. The lifetime is the TTL and two stale windows after it, one for
`stale-while-revalidate` and one for a failing Origin. `simCfContentLifetime` works it out and
answers with none where the response is not to be held. The policy's `MaxTTL` bounds both windows.

An expired entry stays in the cache until something replaces it, because the Origin has to be asked
about it. `SimCfContentStage` serves one inside its `stale-while-revalidate` window and schedules the
refresh on the background scheduler. Any other goes to `SimCfCacheFiller`, which sends the entry's
own `ETag` and `Last-Modified` as conditions. A 304 stores the entry's body again under the 304's
headers. A 5xx is answered from the entry through `simCfStaleStandIn`, and the entry then serves
alone for the error's `ErrorCachingMinTTL`. A Behavior forwarding cookies sends no conditions, as
CloudFront sends none.

`simCfViewerConditionResponse` compares what the cache answered with the viewer's own conditional
headers. It also compares an answer to a revalidation, whose request carried the entry's conditions in
place of the viewer's. Any other answer from the Origin has been compared there.

`SimCfLegacyCacheSettings` under `cache-policy/` holds a Behavior's `ForwardedValues` as the cache
policy it amounts to. The rest of the caching code reads that policy like any other.

`simCfRequestEdge` reads `x-sim-aws-cloudfront-edge` and takes it off the request, at the top of the
pipeline before the web ACL. The name follows the `x-sim-aws-*` convention. The header is
deliberately outside `simAwsControlHeaderNames`, whose members the HTTP boundary strips before a
controller sees them. This one has to survive as far as CloudFront.

The response headers policy is applied after the content stage. A policy change therefore takes
effect on entries already stored.

`simCfErrorCacheTtlSec` holds the two lists of error statuses CloudFront caches, and gives an error
its TTL. An entry keeps the Origin's status beside the response, because a custom error page can be
served under another one and the viewer-response event is skipped on the Origin's.

Caching is on. `SimCloudFrontRegistry` holds the flag, one registry per `SimAws` across every
Account and Region, and `SimCloudFront.configureCaching` is how a test turns it off.

## Invalidations

`invalidation/` holds an invalidation and the collection a Distribution keeps them in.
`command/invalidation/` holds the three commands, grouped as `SimCfInvalidationCommands` the way the
Function commands are. `SimCfInvalidationAccess` resolves the Distribution each one names. It
authorizes the action against the Distribution's ARN before it reads the Distribution map, and the
ARN is built from the ID the caller gave. An unauthorized caller therefore learns nothing about
which Distribution IDs exist.

`SimCfDistributionCache.clearPaths` clears the entries. It reads the path back out of each key with
`simCfCacheEntryKeyPath`. Matching a batch is then one pass over the keys, and the entry map needs
no second index from path to entry. The edge in the key is ignored, because an invalidation reaches
every point of presence.

`SimCfCacheFiller` notes the cache's `clearedCount` before it reads the Origin. An answer whose key a
later batch named is passed on without being stored.

The entries go as the invalidation is created, and the invalidation reaches `Completed` on the
background scheduler afterwards. Clearing on completion would leave a test waiting on the simulator
before it could ask for the path again.

`SimCfInvalidations` hangs off the Distribution, alongside the cache, and outlives a configuration
update. Its `inProgressCount` is what `simCloudFrontDistributionView` reports as
`InProgressInvalidationBatches`. The invalidations are held in creation order, and the listing
reverses them.

A `CallerReference` is looked up on that same collection. The paths are compared in the order they
were sent, each one read the way `simCfInvalidationPath` reads it. `*` and `/*` are therefore one
batch.

## CloudFront Functions

Sim CloudFront Function support lives under `cff/`.

Important pieces include:

- `sim-cloudfront-function.ts`, the simulated CloudFront Function resource
- `adapter/`, which converts between native Fetch API `Request`/`Response` objects and CloudFront
  Function event shapes.
- `function-code-input/`, which supports function code input handling.

CloudFront Functions are represented as JavaScript handlers and can be associated with viewer
request and viewer response events on cache Behaviors.

## Response headers policies

`response-headers-policy/` holds the policy model. A `SimCloudFrontResponseHeadersPolicy` is a name,
an ID, the headers to add and remove, the security headers list, an optional Server-Timing header and
an optional `SimCloudFrontResponseHeadersPolicyCors`. Removal happens first, so a header in both ends
up present with the policy's value. Each added header, including a security header, carries an
`Override` deciding whether it replaces one the Origin sent; CORS has one `originOverride` for the
whole section instead, matching CloudFront's own schema.

`SimCloudFrontResponseHeadersPolicyCors` is its own class because applying it needs the viewer
request, not just the response: CloudFront reflects the request's `Origin` header against the
configured allow list rather than sending the list itself, so `apply()` takes the header's value and
adds nothing when it names no allowed Origin, the same as CloudFront answering none rather than a
mismatched one.

Policies are stored on `SimCloudFront` and found by ID, which is what a Behavior's
`responseHeadersPolicyId` names. There is no CreateResponseHeadersPolicy command, so
`cfn/response-headers-policy/` is the only thing that makes one. Its config reader models every
section: `CustomHeadersConfig` and `RemoveHeadersConfig` as before, `SecurityHeadersConfig` as one
header per sub-section, `ServerTimingHeadersConfig` as a fixed header once `Enabled` (not sampled, so
a test does not depend on chance), and `CorsConfig` into the CORS model above.

A lookup miss at request time is `SimCloudFrontNoSuchResponseHeadersPolicy` rather than a
pass-through. In practice this is defence in depth rather than the common path: `ResponseHeadersPolicyId` is checked eagerly too, by `SimCfBehaviorPolicies` when the Distribution is
created or updated, so a Behavior naming an ID nothing created — commonly a managed policy ID, which
names a policy AWS owns rather than one a template creates — fails there as
`SimCloudFrontInvalidResponseHeadersPolicyId`, the same as real CloudFront refuses the whole
CreateDistribution/UpdateDistribution rather than deploying and failing the first request that needs
it.

## Cache policies

`cache-policy/` holds the model and its registry, laid out the same way as the response headers
policies above. A `SimCloudFrontCachePolicy` is a name, an ID, an optional comment, three TTLs and a
`SimCloudFrontCacheKey`. `sim-cf-managed-cache-policies.ts` builds CloudFront's seven managed
policies under the IDs AWS publishes, each with the TTLs and the cache key AWS publishes beside the
ID, and the registry keeps them in their own namespace, so a template may create a policy of its own
under a managed name. There is no CreateCachePolicy command, so `cfn/cache-policy/` is the only
thing that makes one.

`sim-cf-cache-key.ts` holds the three sections of `ParametersInCacheKeyAndForwardedToOrigin` and the
two `EnableAcceptEncoding` flags, along with the behaviour set each section may name.
`HeadersConfig` is the narrow one, taking `none` and `whitelist` where the other two also take
`allExcept` and `all`.

`cfn/cache-policy/` reads that half of the Resource. `sim-cfn-cf-cache-policy-section.ts` holds the
field names and the behaviour set each of the three sections takes, and `cfn/policy/` holds the
reader they share with the origin request policy sections. `sim-cfn-cf-cache-policy-config.ts` reads
the TTLs, giving one the template left out the default CloudFront applies, including the two cases
where a long `MinTTL` raises the `DefaultTTL` and a long `DefaultTTL` raises the `MaxTTL`.

`cache/` reads the policy on every request. See the Caching section below.

`SimCfBehaviorPolicies` asks `SimCfBehaviorResponseHeadersPolicy`, `SimCfBehaviorCachePolicy` and
`SimCfBehaviorOriginRequestPolicy` about one Behavior. A `CachePolicyId` naming nothing is
`SimCloudFrontNoSuchCachePolicy`, which is what real CloudFront answers, and it comes at creation
and update time as the response headers policy refusal does.

## Origin request policies

`origin-request-policy/` holds the model and its registry, laid out the same way as the cache
policies above. A `SimCloudFrontOriginRequestPolicy` is a name, an ID, an optional comment and a
`SimCfOriginRequestForwarding`. `sim-cf-managed-origin-request-policies.ts` builds CloudFront's
eight managed policies under the IDs AWS publishes, each with the three sections AWS publishes
beside the ID, and the registry keeps them in their own namespace. There is no
CreateOriginRequestPolicy command, so `cfn/origin-request-policy/` is the only thing that makes one.

`sim-cf-origin-request-forwarding.ts` holds the three sections of `OriginRequestPolicyConfig` and
the behaviour set each one may name. `HeadersConfig` is the wide one here, taking `allViewer` and
`allViewerAndWhitelistCloudFront` on top of the four a cache key section takes.

`cfn/policy/sim-cfn-cf-policy-section.ts` reads one `<name>Config` section for both policy kinds.
The two write the same fields and differ only in the behaviours each section offers, so
`cfn/cache-policy/` and `cfn/origin-request-policy/` each hand it their own three specs. An absent
section comes out as `none`, and a behaviour outside the set for its section fails the Stack, naming
the Resource.

`sim-cf-forwarded-to-origin.ts` is what an Origin fetch reads. A `SimCfForwardedToOrigin` holds the
Behavior's cache key and its forwarding together, and answers whether one header, cookie or query
string travels. CloudFront sends the union of the two, since an Origin has to be able to answer for
the key its response was stored under. `sim-cf-behavior-forwarded.ts` resolves that pair from a
Behavior's two policy IDs, per request, as `cache/` resolves the cache policy.

`SimCloudFrontCustomOrigin` holds the two registries and resolves the pair on every fetch, and
`simCfCustomOriginRequest` narrows the request to it. A Behavior naming neither policy carries
neither, which is what real CloudFront does with one. The narrowing does not reach
`SimCloudFrontS3Origin`, which reads its Bucket through GetObject and builds no request to narrow.

`SimCfBehaviorOriginRequestPolicy` refuses an `OriginRequestPolicyId` naming nothing with
`SimCloudFrontNoSuchOriginRequestPolicy`, at creation and update time as the cache policy refusal
comes.

## Origin access controls

`origin-access-control/` holds the model and its registry, laid out the same way as the response
headers policies above. A `SimCloudFrontOriginAccessControl` is a name, an ID, an optional
description, an origin type and a signing behaviour. The origin type is `s3` or `lambda`, the two
CloudFront signs for that are modelled here; MediaStore and MediaPackage V2 are refused by name in
`cfn/origin-access-control/` rather than stored as something the simulator would then treat like one
of the two. The signing protocol is fixed at `sigv4`, the only one CloudFront offers. There is no
CreateOriginAccessControl command, so a template is the only thing that makes one.

`SimCloudFrontOriginConfigurator` resolves an Origin's `OriginAccessControlId` through the registry
when the Distribution is created, and stores the result on the `SimCloudFrontS3Origin` or
`SimCloudFrontCustomOrigin`. An ID nothing created is `SimCloudFrontInvalidOriginAccessControl`, as
CloudFront refuses the whole CreateDistribution, and so is an origin type that does not match the
Origin it was named on: `assertSimCfOacOriginType` checks that in both directions, since an origin
access control for a Bucket signs nothing a Function URL will admit.
`SimCfBehaviorPolicies` resolves a Behavior's `ResponseHeadersPolicyId`, `CachePolicyId` and
`OriginRequestPolicyId` the same eager way, for the same reason: CloudFront checks them all at
creation rather than when a request arrives.

`SimCfS3OriginSigner` reads the stored origin access control on every Origin fetch. One whose
`signs` getter is true makes the read a request from the `cloudfront.amazonaws.com` service
principal, carrying the Distribution's ARN as `aws:SourceArn` and its Account as
`aws:SourceAccount`, which is the pair a Bucket policy written for an origin access control is
conditioned on. A `never` signing behaviour reads anonymously, as an Origin with none does.

`SimCfCustomOriginSigner` is the same idea for a custom Origin, and says the same three things a
different way. A custom Origin request leaves CloudFront over the simulated HTTP boundary, so it
carries them as the `x-sim-aws-caller` and `x-sim-aws-source-arn`/`x-sim-aws-source-account` control
headers, which is how anything else calling into simulated AWS in process states who it is. That is
what an `AWS_IAM` Function URL evaluates its permissions for `cloudfront.amazonaws.com` against, so
a template omitting one answers 403 rather than being admitted anyway. An origin access control
takes two of them, `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction`, as every Function URL
caller does, and `SimLambdaUrlAuthorizer` requires both. The headers are stripped at
the boundary, so the function's event shows the request its viewer sent.

A viewer's own control headers are dropped from the Origin request before the Origin's are applied,
so who the Origin request is from is the Origin's decision and never the viewer's. The HTTP boundary
has already stripped them from a request that arrived that way, and a request handed straight to the
controller in process has not, so `simCfCustomOriginRequest` strips them rather than relying on
where the request came from.

That resolution is per request rather than per Origin because an Origin does not know its
Distribution until one fetches through it. Deciding it earlier would be wrong anyway: in a CDK stack
the Bucket policy is created after the Distribution, since it names the Distribution's ARN.

## Cross-service integration

CloudFront often depends on other simulated services.

The key integration points are:

- `SimCloudFrontRegistry`, which records Distribution ownership and alternate domain routing
  information across the broader simulated AWS instance.
- S3 Origin resolution, which lets CloudFront Distributions fetch from simulated S3 buckets and S3
  website Origins. `makeSimCfS3OriginResolver` resolves an Origin domain to the Bucket in the
  Account and Region that own it, which need not be where the Distribution was created: real
  CloudFront checks neither ownership nor existence at CreateDistribution, and what a Distribution
  may read is the Bucket policy's business.
- `SimCfCustomOriginDispatcher`, which resolves a custom Origin domain through simulated Route53 and
  serves the request over the same in-process HTTP entry point as a request arriving on localhost.
  CloudFront therefore needs no per-service knowledge: an HTTP API endpoint, a Lambda Function URL
  and a hosted-zone record pointing at either all reach their service the same way. A standalone
  `SimCloudFront` has no dispatcher, and refuses a custom Origin rather than reaching the network.
- `SimAcmRegistry`, which resolves the ACM Certificate a Distribution's viewer certificate ARN
  names, wherever in the simulated AWS instance it lives.
- `SimCfWebAclResolver`, which reaches the simulated WAFv2 holding the `CLOUDFRONT` scope web ACL a
  Distribution names, and hands the request to `SimWafV2.evaluateRequest` for a decision.

A standalone `SimCloudFront` instance can be used directly, but full CloudFront routing is usually
most useful through `SimAws`, where CloudFront, S3, and the shared registry are wired together.

## Tests as implementation guides

The colocated `*.iso.test.ts` and `*.loc.test.ts` files are useful references when changing
CloudFront internals. They show the expected simulator behaviour for routing, Distribution
configuration, request handling, CloudFront Functions, and S3 Origin integration.

The `.iso.test.ts` suffix is for isolated "unit" tests which do no real networking (but might access
the local filesystem). The isolated tests can be low-level and focused on a single class, or
high-level and exercise the coordination between multiple classes. What distinguishes isolated tests
is that they do not perform real network.

The `.loc.test.ts` suffix is for local integration tests which do real networking on localhost.
These tend to be higher-level and exercise the simulated system as a whole by making requests to it
on localhost. Note that the local tests and system under test are all still in a single process
together so that it's possible to step through the local tests in the debugger.
