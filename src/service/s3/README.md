# Simulated S3 implementation

Sim S3 usage docs: [`../../../docs/services/s3/README.md`](../../../docs/services/s3/README.md)

This directory contains the simulated S3 service implementation.

The implementation focuses on S3 behaviour that is useful for isolated tests, local development, and
cross-service simulations. It does not try to implement all of S3, but supported behaviours should
be similar to those in the real AWS. User application code can interact with the simulator through
familiar AWS SDK command shapes, CloudFormation resources, and local HTTP requests.

## Entry points

- `sim-s3.ts` is the main in-memory S3 service object for one account/region scope. It holds the
  simulator-only controls, the members with no AWS equivalent. The endpoint and website URLs, the
  Bucket lookups, the filesystem mounts, `configureMaxKeysPerPage` and `close` are all here.
- `sim-s3-operations.ts` holds the AWS operations, one delegation per SDK Command. `SimS3` extends
  it. A caller reaches both kinds on the one service object.
- `index.ts` exports the public S3 simulator API for `@kensio/yulin/s3`.
- `sim-s3-global-registry.ts` records Bucket ownership across account/region scopes inside one
  simulated AWS instance.
- `Bucket/` contains the simulated Bucket model, Bucket-name validation, name-availability checks,
  static website configuration, and the event notification configuration.
- `bucket/versioning/` contains the version history a Bucket keeps, and the configuration deciding
  whether it keeps one.
- `bucket/lock/` contains Object Lock, the retention periods and legal holds that hold a version
  against a delete, and the Bucket configuration putting a default on every new one.
- `notification/` contains event notification delivery: the event, its `Records` serialisation, and
  the destinations S3 pushes to.
- `object/` contains the simulated S3 Object model.
- `storage/` contains pluggable Bucket storage implementations.
- `command/` contains AWS SDK-style command handlers.
- `serve/` contains localhost HTTP routing and object serving, for both the static website endpoint
  and the REST API endpoint that presigned URLs address.
- `cfn/` contains CloudFormation resource support for `AWS::S3::Bucket`.
- `error/` contains AWS-like S3 error classes.

A `SimS3` instance can be used directly for isolated S3-only tests. When accessed through `SimAws`,
S3 is scoped to an account and region, and shares registries needed for cross-region Bucket lookup
and integration with other simulated services.

## Service and Bucket state model

`SimS3` builds a local map of buckets and hands it to the collaborators it constructs:

- the map contains only buckets in that `SimS3` instance's account/region scope
- each Bucket is represented by `SimS3Bucket`
- each Bucket owns its storage implementation and static website configuration

S3 Bucket names are global in AWS, so Yulin models this with `SimS3GlobalRegistry`. The registry
maps a Bucket name to the account/region scope that owns it. The registry is "global" only within a
simulated AWS instance: it is still encapsulated state and can be freely recreated for isolation.

Bucket creation updates both places:

1. the account/region-local Bucket map
2. the shared `SimS3GlobalRegistry`

This lets direct SDK-style operations use local Bucket state while HTTP routing and cross-service
integrations can find a Bucket by name across account/region scopes.

## Command handling

AWS SDK-style operations are implemented under `command/`.

Each supported command has its own directory containing:

- command input/output typing
- a handler that validates input and applies state changes
- tests for expected simulator behaviour

`SimS3Operations` delegates command execution to handlers rather than keeping command logic inline.
For example, `SimS3.putObject()` calls `commands.objects.put()`, which creates a
`PutObjectCommandHandler` with the Bucket map and background scheduler, then calls `handle()`.

Supported command areas currently include:

- `create-Bucket/`
- `list-buckets/`
- `put-bucket-website/`
- `put-bucket-policy/`
- `get-bucket-policy/`
- `delete-bucket-policy/`
- `put-public-access-block/`
- `get-public-access-block/`
- `delete-public-access-block/`
- `put-object/`
- `get-object/`
- `list-objects/`
- `list-objects-v2/`
- `delete-object/`
- `delete-objects/`
- `put-bucket-notification-configuration/`
- `get-bucket-notification-configuration/`
- `put-bucket-versioning/`
- `get-bucket-versioning/`
- `list-object-versions/`
- `put-object-lock-configuration/`
- `get-object-lock-configuration/`
- `put-object-retention/`
- `put-object-legal-hold/`

`SimS3Commands` owns the wiring: every handler is built from the same Bucket map, IAM and background
scheduler, so that construction lives in one place rather than being repeated once per command on
the service facade. It groups the commands into areas, each a small class under `command/`:

- `SimS3BucketCommands` in `command/bucket/`
- `SimS3BucketPolicyCommands` in `command/bucket-policy/`
- `SimS3PublicAccessBlockCommands` in `command/public-access-block/`
- `SimS3ObjectCommands` in `command/object/`
- `SimS3NotificationCommands` in `command/notification/`
- `SimS3VersioningCommands` in `command/versioning/`
- `SimS3ObjectLockCommands` in `command/object-lock/`

An area holds the shared `SimS3BucketCommandState` and hands it to the handler it runs, so adding a
command means adding one method to the area it belongs to. `requireSimS3Bucket` is the shared Bucket lookup
that raises `SimS3NoSuchBucket`, which is what real S3 answers before considering anything else
about a Bucket-scoped request.

Every command takes the same `SimS3RequestOptions` alongside its input: the caller, and the
`sourceArn` and `sourceAccount` a simulated service reaching a Bucket on a resource's behalf
supplies. `simS3ConditionContext` in `command/authorize/` turns the latter two into the
`aws:SourceArn` and `aws:SourceAccount` condition keys every authorizer passes to IAM, which is what
a Bucket policy granting a service principal is usually conditioned on. A request carrying neither
leaves the keys out rather than supplying empty strings, so a statement conditioned on one fails to
match instead of matching an empty value. Sim CloudFront supplies both when an Origin's origin
access control signs the read.

An action with keys of its own passes them as the `conditions` of `simS3AuthorizeAction`.
`sim-s3-tag-conditions.ts` builds `s3:ExistingObjectTag`, `s3:RequestObjectTag` and
`s3:RequestObjectTagKeys`. `sim-s3-write-conditions.ts` builds the keys a write's headers supply.
`simS3AuthorizeWrite` is the decision every write shares, with `s3:PutObjectTagging` asked for beside
`s3:PutObject` where the write carries tags.

`s3:ExistingObjectTag` comes from the Object, and the lookup runs before the decision.
`simS3HoldLookup` in `command/object/` keeps the outcome, including any error, until the caller is
authorized. The operation then uses the Object the decision was made on. A tag change does all of
this inside `writeKey`, in turn with the other writes to the key.

It's important that implementation code under `src/` does not depend on real AWS SDK package
classes. Command types are local structural types with shapes compatible with the AWS SDK. Tests may
use real AWS SDK command classes to prove compatibility.

## Background sequencing

Command handlers use the shared `BackgroundScheduler` before mutating or reading state in places
where real AWS behaviour may involve asynchronous sequencing.

The common pattern is:

1. validate required inputs
2. find or validate existing resources
3. `await background.sequence()`
4. read or mutate simulated state

This gives tests a hook for deterministic sequencing while still allowing the simulator to model
non-instant background work elsewhere in Yulin.

## Bucket creation and name availability

`CreateBucketCommandHandler` is responsible for creating buckets.

The creation flow is:

1. require `input.Bucket`
2. run `background.sequence()`
3. validate the Bucket name with `validateS3BucketName`
4. check global name availability with `SimS3BucketNameAvailability`
5. create a `SimS3Bucket`
6. add it to the local Bucket map
7. register it in `SimS3GlobalRegistry`
8. return an AWS-like output containing `BucketArn`, `Location`, and `$metadata`

Bucket-name availability checks use both the local map and the global registry:

- if the name is already owned by the same account, the simulator throws
  `SimS3BucketAlreadyOwnedByYou`
- if the name is already owned by another account, the simulator throws `SimS3BucketAlreadyExists`
- a defensive local-map check repairs the global registry if local state somehow exists without
  global registration, then throws the owned-by-you error

## Bucket model

`SimS3Bucket` is the core Bucket object. It stores:

- `bucketName`
- the owning account/region scope
- a `SimS3BucketObjects`, holding what the Bucket stores
- a `SimS3BucketWebsite` configuration

Its public methods are small:

- `putObject(object)`
- `getObject(key)`
- `listObjects(prefix?)`
- `deleteObject(key)`
- `deleteObjectVersion(key, versionId)`
- `getVersions()`
- `configureVersioning(versioning)`
- `getMultipartUploads()`
- `configureSimStorage(storage)`
- `configureWebsite(website)`
- `getWebsite()`
- `getWebsiteUrl()`
- `configurePolicy(policy)`
- `getPolicy()`
- `deletePolicy()`
- `configurePublicAccessBlock(publicAccessBlock)`
- `getPublicAccessBlock()`
- `deletePublicAccessBlock()`
- `configureNotifications(notifications)`
- `getNotifications()`
- `configureLifecycle(lifecycle)`
- `getLifecycle()`
- `deleteLifecycle()`

The Bucket resource policy is stored parsed rather than as a JSON string, because that is the shape
sim IAM evaluates. `GetBucketPolicy` serializes it back on the way out, so the string a caller reads
is a normalized form of what was applied rather than the original text.

## What a Bucket stores

`SimS3BucketObjects` holds the storage implementation, the version history, the Object Lock, the
multipart uploads in progress and the lifecycle configuration. The Bucket delegates to it rather than
owning all five, because they are one concern: what is under the Bucket's keys, and what time does to
it. Every read goes through it, and applying lifecycle rules on the way past is what keeps an
untouched Bucket free of the cost of having them. There are two such passes.
`SimS3LifecycleSweep` works on storage, which is where an `Expiration` reaches, and it has to be
asynchronous because storage is. `SimS3NoncurrentSweep` works on the version history, which is where
a `NoncurrentVersionExpiration` and an `ExpiredObjectDeleteMarker` reach, and it is synchronous
because nothing it removes was ever in storage.

## Object versions

`bucket/versioning/` holds the version model. There are four pieces.

`SimS3BucketVersioning` is the configuration, with three states. A Bucket starts unversioned, and one
that has been versioned can be suspended but never taken back, because real S3 has no request for it.

`SimS3ObjectVersion` is one version of one key, which is either an Object or a delete marker.
Modelling the marker as a version holding no Object keeps the ordering in one list, and that ordering
is what decides which version is current. A version also records when it stopped being current,
which `SimS3ObjectVersions.add` writes onto whatever it displaces. A
`NoncurrentVersionExpiration` counts from there rather than from the write, because a version
written a year ago and displaced yesterday has been noncurrent for a day.

`SimS3ObjectVersions` is the history, keyed by Object key with each key's versions newest first. That
is the order `ListObjectVersions` reports them in.

`SimS3BucketVersions` puts the two together and keeps storage in step with them. The invariant it
maintains is that **storage holds the current, undeleted Object under each key and nothing else**.
Writing a delete marker takes the Object out of storage while the history keeps it, and removing a
version puts back whatever the removal left current. Every existing reader of a Bucket, the website
endpoint and the REST endpoint among them, therefore needs no knowledge of versions at all.

That invariant is what makes the noncurrent sweep cheap. A noncurrent version and a bare delete
marker are both outside storage, so `removeExpired` takes them straight out of the history and
leaves storage alone, where `deleteVersion` has to put back whatever the removal left current.
`SimS3Bucket.getVersions()` runs that sweep before handing the history out, which is the one place
every version read goes through.

## Object Lock

`bucket/lock/` holds the Object Lock model, which sits on top of the version model and is meaningless
without it. There are four pieces.

`SimS3ObjectRetention` is a mode and an instant. It answers whether it still holds at an instant of
simulated time and whether it runs at least as long as another one, which is the comparison that
decides whether a `PutObjectRetention` is extending a period or shortening it.

`SimS3ObjectLock` is what one version carries. Every `SimS3ObjectVersion` holds one, empty until
something is put on it, which lets the delete path ask the same question of a locked Bucket and an
unlocked one. It is mutable where the version around it is fixed, because real S3 changes a retention
and a hold through requests of their own against a version that is already there.

`SimS3ObjectLockConfiguration` is the Bucket configuration. Its one job beyond reporting itself back
is `retentionAt(instant)`, which turns a `DefaultRetention` of so many days into the instant a
version written now is held until.

`SimS3BucketObjectLock` is what the Bucket holds. It applies the default to a new version and refuses
a delete of a held one, which are the two places `SimS3BucketObjects` reaches it from. Both take the
instant from the Bucket's clock. That keeps the boundary a pure function of simulated time, crossed
by the clock moving and by nothing else, the same approach lifecycle expiry takes.

`s3:BypassGovernanceRetention` is authorized as a decision of its own in
`SimS3ObjectLockAuthorizer`, alongside the `s3:DeleteObject` the delete already needed, because real
S3 evaluates the two separately. A request that leaves the flag off skips the decision entirely, so
lacking the permission costs a caller who never wanted it nothing.

## Block Public Access

`bucket/public-access/` holds the Block Public Access model. There are two distinct states and
`SimS3PublicAccessBlock` has a named constructor for each. `blockingAll()` is what a Bucket nobody
has configured gets, matching real S3's default for new Buckets. `fromConfiguration(...)` is what a
`PutPublicAccessBlock` call or a `PublicAccessBlockConfiguration` property produces, and it takes
the configuration literally: a setting left out of it is off, because the configuration replaces the
previous one wholesale rather than merging into it.

That second rule is load-bearing. CDK's `BlockPublicAccess.BLOCK_ACLS` sets only `blockPublicAcls`
and `ignorePublicAcls`, leaving `BlockPublicPolicy` out of the synthesized template entirely, and
pairing it with `publicReadAccess` is the standard way to build a public website Bucket. Treating
the omitted setting as enabled refuses that template, which real AWS deploys without complaint; the
CDK BucketDeployment local test exercises exactly this.

Only `BlockPublicPolicy` currently has an effect. `SimS3PublicPolicyGuard` applies it in the
`PutBucketPolicy` handler, after authorization, because the setting refuses a policy the caller is
otherwise entitled to apply. It throws `SimS3AccessDenied`, which is S3 itself refusing the request
rather than sim IAM denying it, so it is deliberately not `SimIamAccessDenied`.

Deciding whether a document is public is split up so each piece stays small:

- `SimS3PublicPolicy` walks the statements and decides the document
- `simS3PrincipalIsWildcard` decides whether a statement's `Principal` names everyone
- `simS3ConditionPinsPrincipal` decides whether a `Condition` ties a wildcard `Principal` to fixed
  values, which is what makes an otherwise public statement non-public in real S3

The determination fails closed throughout: a statement the simulator cannot classify counts as
public, so the policy is refused rather than quietly stored. `aws:SourceIp` is deliberately excluded
from the pinning condition keys because real S3 judges CIDR breadth and the simulator does not.

By keeping storage behind `SimS3BucketStorage`, the Bucket model stays independent of whether
objects live in memory or on the local filesystem.

## Object model and metadata

Objects are represented as `SimS3Object` instances. In normal command flow,
`PutObjectCommandHandler` creates these from `PutObject` command input:

- missing body becomes an empty `Buffer`
- string body is converted with `Buffer.from`
- `Uint8Array` body is converted with `Buffer.from`
- other body types currently throw an error

Metadata is stored separately from the object body. `object/s3-write-metadata.ts` combines:

- `input.Metadata`
- the system metadata request fields, mapped to their lowercase header names by
  `object/s3-system-metadata.ts`

`PutObject` and `CreateMultipartUpload` both go through it, because both are the request that says
what the Object is. `object/s3-write-body.ts` does the same for the body forms an upload can carry,
which `PutObject` and `UploadPart` share.

`GetObjectCommandHandler` returns object bodies as Node `Readable` streams, alongside the Object's
`ETag` and `LastModified`. What S3 was told about the Object comes back in fields of its own
(`ContentType`, `CacheControl` and the rest), and `Metadata` carries the user-defined metadata. One
map of headers is stored, and `SimS3ObjectMetadata` splits it for a read.
`object/s3-system-metadata-read.ts` owns that split, in both directions. The endpoints that serve an
Object read it through GetObject, so they put the fields back under their header names on the way
out.

`object/s3-object-etag.ts` computes an Object's ETag as the MD5 of its body and quotes it for a
response. The digest is what `SimS3Object` holds, computed on demand, because the two surfaces
disagree about the quotes. An SDK response and an HTTP header carry them, and the `eTag` of an Object
event notification record does not.

An Object uploaded in parts is the exception. `simS3MultipartETag` builds
`<md5-of-the-part-md5s>-<partCount>`, and the Object carries that value rather than computing one,
because the part count is a fact about how the bytes arrived that the joined bytes do not record.

`object/s3-system-metadata.ts` holds the list of headers S3 remembers about an Object, pairing the
request field a write sets each one with against the lowercase key it is stored under. Both sides
read that list, so a header cannot be written without being served or served without being writable.
`SimPutObjectCommandInput` declares one field per entry, and the builder indexes the input by those
field names, which makes a missing field a type error rather than a silently dropped header. It also
holds the content type S3 falls back to (`binary/octet-stream`), which a write that names no type
gets.

`object/s3-object-response-headers.ts` is the single mapping from stored metadata to HTTP response
headers, and every path that serves an Object goes through it: the S3 REST endpoint reader, the
static website endpoint and the CloudFront S3 Origin. It returns the system metadata S3 keeps as a
header and hands back on a read, and nothing else, so user-defined metadata does not leak into the
response. Alongside it go `etag` and `last-modified`, which are not metadata but facts about the
stored bytes. Keeping it in one place is what stops the three endpoints disagreeing about what
reading an Object looks like.

The other way these headers reach an Object is a CDK BucketDeployment's `SystemMetadata`, which
builds the metadata record directly. A `PUT` over the S3 REST endpoint is the one write path that
does not cover them all: it reads `content-type` off the request and nothing else.

### Metadata declared about a Bucket rather than an Object

A write says what S3 holds about the one Object it writes, and the Object keeps it.
`bucket/sim-s3-bucket-system-metadata.ts` is the standing statement behind that: what something
publishing into a Bucket reports about the Objects it publishes, kept on the Bucket itself, for
storage that has no Object to keep it on.

`SimS3SystemMetadataDeclaration` is the shape those statements take, and it answers two questions
rather than one. `describes(key)` is what S3 holds about an Object that is there. `wouldDescribe(key)`
is the rule behind it, which is all there is to go on for a file that turns up later. A CDK
BucketDeployment answers the first from the keys it copied and the second from its destination prefix
and its filters; a key prefix declaration answers both the same way, because a prefix is a standing
statement rather than a record of what was published.

Declarations are kept by source rather than appended, so a Stack deployed twice into a running
simulator is the same deployment saying its headers again rather than a second one agreeing with it.
Re-declaring keeps the place in the order the first one took, which is what lets a later deployment
still win where two describe the same Object.

Nothing reads any of this while the Bucket is holding what was deployed. It is read when the storage
under those Objects is replaced by a mounted directory, below.

## Storage implementations

Bucket storage is pluggable through the `SimS3BucketStorage` interface.

### In-memory storage

`MemoryS3BucketStorage` is the default storage for new buckets.

It keeps objects in a `Map<string, SimS3Object>` keyed by object key. It supports:

- exact key lookup
- prefix filtering for list operations
- replacing objects by putting another object with the same key
- removing an object by key, which is a no-op when the key is not stored

This storage is fast, isolated, and appropriate for most tests.

### Filesystem storage

`FilesystemS3BucketStorage` maps simulated S3 objects to files under a local directory. It is useful
for local development scenarios such as serving a static site from a real directory through
simulated S3 and CloudFront.

`SimS3.mountBucketFilesystem(bucketName, directoryPath, options)` is the high-level API for switching
an existing Bucket to filesystem-backed storage.

### Watching a mounted directory

A mount given somewhere to reload, as `{ reload: srv }`, watches the directory as well as serving it.
The pieces are in `mount/`:

- `SimS3MountDirectoryEvents` holds the recursive `fs.watch`. It drops an event naming the directory
  itself, which is macOS replaying the directory's own creation to a watch started moments after it,
  and would otherwise reload the browser on start-up for a build that never happened.
- `SimS3MountWatch` puts those events through `SimWatchSettle`, so a build writing a tree of files is
  one reload, and reloads when they stop.
- `SimS3MountWatches` is the collection, one watch per Bucket, held by `SimS3BucketAccess`. It also
  decides what a `yulin watch` supervisor is told: a watched mount is a held path, so a rebuild
  reloads rather than restarting the process and taking every simulated Bucket, Table and Stack with
  it, while an unwatched one is a reported path as it always was.

A recursive watch holds an open filesystem handle, so `SimS3.stopWatchingMountedDirectories()` is the
way to let it go. A dev process never calls it; a test does. `SimS3.close()` is the same thing under
the name `SimAwsClosing` gives it, which is how `SimAws.close()` reaches these watches without
knowing that S3 is where they live.

Filesystem storage behaviour:

- object keys map to relative file paths under the configured directory
- `putObject` creates parent directories as needed and writes the object body to disk
- `getObject` reads files from disk and creates `SimS3Object` values
- `listObjects` recursively lists allowed files and returns them as objects
- missing files are treated as missing S3 objects
- file extensions are filtered through filesystem safety rules
- path traversal and unsafe directory/object paths are rejected
- `deleteObject` refuses with `SimS3NotImplemented` rather than unlinking the file
- system metadata comes from `object/s3-declared-system-metadata.ts`, because a file carries none of
  it: the extension gives a default `content-type`, the Bucket's own declarations describe the
  Objects the mount replaced, and the mount's `systemMetadata` option declares the rest for the
  Objects under a key prefix, including a `ContentType` that replaces the inferred one

The filesystem implementation includes safety checks to reduce accidental unsafe file access, but it
should still be treated as local-development tooling rather than a sandbox boundary. That is why
deletion is refused: a mounted directory belongs to the user, and unlinking files out of it because
a test called `DeleteObject` is not a safe default. This is a deliberate divergence from real S3 and
is recorded in the [usage docs](../../../docs/services/s3/README.md#filesystem-backed-bucket-storage).

### Inheriting what the Bucket was told

A mount replaces the storage, so the Objects a CDK BucketDeployment put in the Bucket go with it, and
the headers they carried go with them. What the deployment said about them stays behind on the
Bucket, and `SimS3DeclaredSystemMetadata` reads it, so a directory mounted over a deployed Bucket is
served as the Bucket was without the mount restating a word of it. That matters most for
`content-encoding`: a mount that loses it turns a directory of brotli files into bytes no browser can
decode, silently, and the deployment that would have made them work is in the same simulated account.

The Bucket is read on every lookup rather than copied when the mount is set up, because the two
happen in either order. A dev script mounts a directory into a Bucket some other Stack created and
deploys the Stack that describes it afterwards as readily as before, and an inheritance that only
worked one way round would be a worse trap than restating the headers by hand.

Resolution for one key, in order:

1. every inherited declaration that describes the key, meaning the deployments that published it;
2. failing that, the rule behind the key, but only where exactly one declaration claims it. Two
   deployments can publish into one prefix and be told apart only by what their sources hold, and
   serving a page as the other deployment's brotli breaks it in a way declaring nothing does not;
3. then the mount's own declarations, over the top, so it has the last word wherever it wants a
   different answer locally.

The mount is what a local development loop wants different: a year of `cache-control` is what the
deployed site sets and not what a rebuild wants reaching the browser, and a declaration of its own is
how a mount says so. Injected HTML is already served `no-store` by live reload, so the page itself is
never the thing caching holds on to.

## PutObject, GetObject, and the listings

### PutObject

`PutObjectCommandHandler`:

1. requires `Bucket` and `Key`
2. looks up the Bucket in the local account/region Bucket map
3. throws `SimS3NoSuchBucket` if absent
4. sequences background work
5. builds a `SimS3Object`
6. stores it through the Bucket storage abstraction
7. returns the Object's quoted `ETag` alongside AWS-like `$metadata`

### GetObject

`GetObjectCommandHandler`:

1. requires `Bucket` and `Key`
2. looks up the Bucket locally
3. throws `SimS3NoSuchBucket` if absent
4. sequences background work
5. gets the Object from Bucket storage, holding the outcome
6. authorizes `s3:GetObject` against the Object ARN through `GetObjectAuthorizer`, or
   `s3:GetObjectVersion` for a request naming a version, with the Object's tags as condition keys
7. authorizes `s3:ListBucket` against the Bucket ARN if the key holds nothing, and throws
   `SimS3NoSuchKey` once that passes
8. applies any stated condition through `simS3RequireReadPrecondition`
9. resolves any stated `Range` against the size of the stored body
10. returns a readable body stream, metadata, `ETag`, `LastModified`, `ContentLength` and
    `$metadata`, with a `ContentRange` for a read that asked for part of the Object

The second decision is what real S3 makes for a key that is not there. Admitting the absence tells
the caller something a listing would have told it. A caller holding no `s3:ListBucket` is answered
`AccessDenied` for a missing key, and one holding it is answered `NoSuchKey`.
`simS3ReadObjectVersion` answers `undefined` for a key that holds nothing, and
`GetObjectAuthorizer` takes the decision from there. An Object that is there comes back before
any of that, on `s3:GetObject` alone.

Everything reading an Object through the GetObject command inherits this, including the served REST
endpoint, the static website endpoint and a CloudFront S3 Origin. `grantPublicObjectRead` in
`bucket/sim-s3-public-read.fixture.ts` grants the listing alongside the read for that reason.

`simS3ReadObjectRange` in `object/s3-object-range.ts` reads the header. The three forms are
`bytes=<start>-<end>`, `bytes=<start>-` and `bytes=-<suffix>`, and an end past the last byte is
clamped to it. `undefined` comes back for a read that stated no range and for one whose header S3
answers as though it had never been sent (several ranges at once, a unit other than bytes, an end
before its start). A start past the last byte, a suffix of zero and any range of an empty Object
each throw `SimS3InvalidRange`.

The `ETag` is the whole Object's either way. Real S3 identifies the Object a slice came from, and a
client reading in pieces compares the value across them.

### ListObjects

`ListObjectsCommandHandler`:

1. requires `Bucket`
2. looks up the Bucket locally
3. throws `SimS3NoSuchBucket` if absent
4. sequences background work
5. lists objects from storage using optional `Prefix`
6. sorts objects by the UTF-8 bytes of their keys
7. rolls keys up under an optional `Delimiter`
8. applies marker-based pagination
9. returns `Contents`, `CommonPrefixes`, `Name`, `Prefix`, `Delimiter`, `Marker`, `MaxKeys`,
   `IsTruncated`, `NextMarker`, and `$metadata`

### ListObjectsV2

`ListObjectsV2CommandHandler` follows the same steps and shares `ListObjectsAuthorizer` with the
first version, because real S3 authorizes both against `s3:ListBucket` on the Bucket ARN. It differs
in how a caller says where to carry on from and in what the response reports:

1. resumes after the key a `ContinuationToken` stands for, or after `StartAfter` when there is no
   token, since a token in hand means the listing is already under way
2. returns `Contents`, `CommonPrefixes`, `Name`, `Prefix`, `Delimiter`, `MaxKeys`, `KeyCount`,
   `IsTruncated`, `ContinuationToken`, `NextContinuationToken`, `StartAfter`, and `$metadata`

`list-objects-v2/list-objects-v2-continuation-token.ts` encodes the resume key so a token looks
opaque, and refuses one that does not decode back to itself rather than listing from somewhere
arbitrary.

### What the two listings share

`object/s3-object-listing.ts` orders a Bucket's Objects and takes the page a listing asked for, and
`object/s3-object-summary.ts` describes each one. Both versions of the operation go through them, so
they cannot disagree about which keys a page holds or how an Object in one is described.

Every listing of keys orders them with `compareUtf8Texts` from `src/util/text/`, including
`ListObjectVersions` and `ListMultipartUploads`. Resuming after a key uses the same comparison.
JavaScript's `<` compares UTF-16 code units, and puts characters above `U+FFFF` in the wrong place.

A `Delimiter` rolls keys up in the same place. `object/s3-object-listing.ts` turns the ordered keys
into entries, where an entry is either an Object or a common prefix standing in for every key
beneath it, and pages the entries rather than the keys. That is what makes a common prefix count
against `MaxKeys` alongside a key, and it puts the two in one order, so a page can end on either.
Resuming compares against the entry name, which steps a marker over a whole rolled-up prefix instead
of grouping its keys again. `object/s3-common-prefix.ts` describes them for a response.

`object/s3-object-listing-limits.ts` holds the page size, on the shared `SimS3BucketCommandState` so
that both versions see the same one. Real S3 fixes it at a thousand keys with no way to change it;
`SimS3.configureMaxKeysPerPage` exists anyway, because a caller that never continues a listing is a
caller whose pagination has never run, and provoking one honestly would mean storing a thousand and
one Objects first.

`MaxKeys` defaults to `1000`. `NextMarker` is set to the last returned entry only when the result is
truncated. Real S3 sets it only for a listing that carried a `Delimiter`, leaving a caller to use the
last key otherwise. Sim S3 sets it whenever the listing is truncated. Both answer the same key, and
a caller that reads `NextMarker` needs no branch for the delimited case.

### DeleteObject

`DeleteObjectCommandHandler`:

1. requires `Bucket` and `Key`
2. looks up the Bucket locally, throwing `SimS3NoSuchBucket` if absent
3. sequences background work
4. hands the key to `DeleteObjectRemoval`, which takes the key's write queue, authorizes the delete
   through `DeleteObjectAuthorizer`, applies any `IfMatch` to the object it was authorized against,
   removes the object or the named version, and raises the event
5. returns what the removal reported alongside AWS-like `$metadata`

A key that is not stored is not an error. Real S3 deletion is idempotent, so the handler answers the
same way whether or not there was an object to remove.

### DeleteObjects

`DeleteObjectsCommandHandler` handles the batch form:

1. requires `Bucket` and `Delete`
2. reads the request through `DeleteObjectsRequest`, which refuses an empty list or more than 1000
   keys with `SimS3MalformedXml`
3. looks up the Bucket locally, throwing `SimS3NoSuchBucket` if absent
4. sequences background work
5. removes each object through the same `DeleteObjectRemoval`, collecting the result in
   `DeleteObjectsOutcome`
6. returns `Deleted` and `Errors`, omitting `Deleted` when the request asked to be `Quiet`

A batch deletion is not all or nothing. `DeleteObjectsOutcome` turns a `SimIamAccessDenied` into an
`AccessDenied` entry and any other `SimS3Error` into an entry carrying its error name, while the rest
of the batch is still deleted. Anything else is re-raised, so a bug in the simulation cannot arrive
as a per-key AWS error.

## Multipart uploads

Sim S3 usage docs:
[`../../../docs/services/s3/README.md#uploading-an-object-in-parts`](../../../docs/services/s3/README.md#uploading-an-object-in-parts)

`upload/` holds the model. `SimS3MultipartUpload` is one upload in progress, holding its key, the
system metadata it was started with, and its parts under their numbers. `SimS3MultipartUploads` is
the collection a Bucket holds, reached through `bucket.getMultipartUploads()`. A Bucket keeps it
beside its storage. The parts of an unfinished upload are not Objects. Nothing that lists or reads a
Bucket can see them, and only completing the upload puts anything under a key. Parts stay in memory
whatever storage the Bucket uses, since a mounted directory writes whole files.

`upload/sim-s3-completed-upload.ts` turns a completion into the `SimS3Object` to store. It joins the
parts the request names, in the order it names them, and refuses a completion it cannot honour in
full. A part that was never uploaded is `SimS3InvalidPart`, an ETag other than the one it stored is
the same, and a list that does not ascend is `SimS3InvalidPartOrder`. Assembling from whatever
happened to arrive would store an Object silently missing its middle.

`command/multipart/` holds what the six operations share. `SimS3MultipartAccess` is the preamble all
of them run. It finds the Bucket or answers `SimS3NoSuchBucket`, sequences the request, authorizes
it, and finds the upload or answers `SimS3NoSuchUpload`. `SimS3MultipartAuthorizer` authorizes the five
naming an Object as `PutObject` is authorized, against the Object ARN under `s3:PutObject`. A role written to let
a caller put an Object therefore lets it put a large one. `ListMultipartUploads` names no Object and
authorizes `s3:ListBucketMultipartUploads` against the Bucket.

The six handlers live in a directory each, as the other commands do:
`create-multipart-upload/`, `upload-part/`, `complete-multipart-upload/`,
`abort-multipart-upload/`, `list-multipart-uploads/` and `list-parts/`.

Over the served endpoint, S3 states these six in the `?uploads` and `?uploadId` sub-resources.
`serve/api/sim-s3-api-multipart-input.ts` reads their inputs and
`serve/api/sim-s3-api-multipart-output.ts` builds their responses.

## Event notifications

Sim S3 usage docs:
[`../../../docs/services/s3/README.md#event-notifications`](../../../docs/services/s3/README.md#event-notifications)

Notifications are split between the configuration, which is Bucket state, and delivery, which is not.

`bucket/notification/` holds the configuration. `SimS3NotificationConfiguration` is what a Bucket
stores, and `SimS3NotificationFilter` is the object key filter. `SimS3Notification` is one
destination in it, with `SimS3LambdaNotification`, `SimS3QueueNotification` and
`SimS3TopicNotification` as the three kinds.
Everything a configuration is asked, which events reach a destination and whether two of them
conflict, is the same question whatever the destination is, so only the ARN's property name and the
kind of destination it wants differ between the subclasses. Each reads its own entries through
`simS3NotificationProperties`, since the ARN is the only part the destination groups spell
differently.

`SimS3NotificationConfigurationReader` turns a `PutBucketNotificationConfiguration` request into a
configuration, refusing everything it cannot honour before anything is stored, so a refused request
leaves the previous configuration alone. What is left in the reader is the two rules that are about
the configuration as a whole, `simS3AssertNotificationIdsAreUnique` and
`simS3AssertNoNotificationOverlap`, and both look across the destination groups rather than within
one, as real S3 does.

Two rules in there are worth knowing about:

- `simS3ExpandNotificationEvent` expands a configured event type into the concrete events the
  simulator can raise. Everything works on expanded sets rather than on the configured strings,
  because the overlap rule is about event sets: real S3 refuses `s3:ObjectCreated:*` alongside
  `s3:ObjectCreated:Put` on the same filter, and comparing the two as strings would accept it.
- `simS3AssertNoNotificationOverlap` applies that rule. Two configurations conflict when their event
  sets intersect and their filters could both match a key, which needs both the prefixes and the
  suffixes to overlap. That is why `images` with `.jpg` alongside `images` with `.png` is accepted,
  as it is on real S3.

`notification/` holds delivery. The pieces are small on purpose:

- `SimS3ObjectNotifier` is what the Object commands call. It is held in `SimS3BucketCommandState`, so
  one notifier is shared across the commands of a scope and the sequence numbers and delivery ceiling
  see every event.
- `SimS3ObjectEventBuilder` turns something that happened to an Object into a `SimS3ObjectEvent`,
  which is destination-agnostic. `simS3EventRecordsDocument` serialises one into the `Records`
  document, and `simS3EventBridgeEntry` into the entry S3 puts on the default event bus.
- `SimS3NotificationSchedule` consults the Bucket's configuration and schedules delivery on the
  background scheduler. The event is built only once something wants it, because building one hashes
  the Object's bytes.
- `SimS3NotificationDispatcher` offers one event to one destination and records what came of it.
  Everything a destination raises is caught, because a rejected background task would fail an
  unrelated `backgroundTasksComplete()` and real S3 never reports a delivery failure to the caller
  who wrote the Object. `SimS3NotificationCeiling` is the exception: it is counted outside the guard
  so a notification loop surfaces as a named error rather than as a hung test.

`notification/destination/` is the port. `SimS3NotificationDestination` owns both `validate` and
`deliver`, because configuration-time validation and delivery-time re-check are the same
per-destination question asked twice, as real S3 asks it.
`SimS3ServiceNotificationDestinations` answers with the destination of the kind a configuration was
declared for, rather than reading the ARN to decide: a queue ARN under `LambdaFunctionConfigurations`
then reaches the Lambda destination and is refused for not being a function, instead of quietly
being delivered to as a queue. Each destination refuses an ARN that does not name what it delivers
to. `SimS3NoNotificationDestinations` is what a standalone `SimS3` gets, and it refuses by name.

Every destination resolves lazily from the `SimAws` it was built with, never at construction time:
`createLambda` already reaches `scope.s3()` for function code, so an eager `scope.lambda()` in
`createS3` would recurse, because the scope memo records a service only once its factory has
returned.

`SimAwsS3NotificationFunctions` resolves and invokes the function. Whether S3 may invoke a function
is Lambda's own rule, so the decision comes from `SimLambdaServiceInvokeAuthorizer` with the Bucket
ARN and Account supplied as the source. A destination ARN carrying a version or alias qualifier is
resolved through `getSimFunctionTarget`, which answers with the resource the ARN named and the
version behind it. The alias is what the delivery is authorized against and the version is what
runs. A qualifier naming neither is refused where the configuration is applied, the way a missing
function is.

`SimAwsS3NotificationQueues` does the same for a queue, and splits in two: it applies the one rule
that is S3's, that the queue is in the Bucket's Region, and hands the rest to
`SimS3NotificationQueue`, which is one queue in the Account and Region its ARN names. Everything
there is asked of that Account, which is what makes a cross-Account queue work: its policy is the
grant and its own IAM evaluates it, through `SimSqsServiceSendAuthorizer`. Delivery goes through the
ordinary `SendMessage` path, so the message is the same thing an SDK caller would have sent and is
authorized again on the way in. The refusal is asked for first all the same, so a queue policy saying
no is recorded as a refusal rather than as a fault.

`SimAwsS3NotificationTopics` is the same shape again for a topic, splitting into the Region rule and
`SimS3NotificationTopic`, which is one topic in the Account and Region its ARN names. The decision
comes from `SimSnsServicePublishAuthorizer`, and delivery goes through the ordinary `Publish` path,
so the topic's own subscriptions take the event from there and an S3 event reaches everything the
topic reaches. `SimS3NotificationTopicArn` borrows `parseSnsTopicArn` rather than reading the ARN
itself, since a topic ARN has no resource type segment and a subscription ARN is one with a seventh
part added: reading a subscription ARN as a topic ARN would find a topic nobody named.

The message is the `Records` document a queue destination gets, published with the
`Amazon S3 Notification` subject real S3 publishes and no message attributes, since real S3 sends
none.

The raise point is one call in `PutObjectCommandHandler` and one in each of the two deletion
handlers, after the write and with the caller the authorizer resolved. Every write path funnels
through those, so the SDK, an intercepted SDK client and the REST endpoint are all covered.

`notification/event/sim-s3-event.type.ts` is the `Records` document as a type, so a handler can be
written against it and `simS3EventRecordsDocument` builds it rather than an anonymous object.
`factory/s3-notification-event.factory.ts` exports the factories making one for a test that calls a
handler directly: `s3NotificationEventRecordFactory` for a record and `s3NotificationEventFactory`
for the event around it, over the shared `SimRecordsEventFactory` every record-carrying event uses.
The record factory reuses this directory's own constants and request-id generator, so a made record
does not drift from a delivered one, and computes the Bucket ARN and whether the Object still has a
size and an eTag from what the test said.

`s3:TestEvent` is deliberately not sent. Real S3 puts one on a queue or topic when a configuration
naming it is applied, carrying a flat document with no `Records` in it. Sending it would make the
simplest possible test two messages long and hand a consumer a first body it cannot parse as an
event, and what it exists to prove, that S3 can reach the destination, is what the destination check
already does directly.

## Static website configuration

Static website support is represented by `SimS3BucketWebsite`.

Website configuration can be set through:

- `PutBucketWebsiteCommandHandler`
- CloudFormation `AWS::S3::Bucket` `WebsiteConfiguration`
- direct Bucket configuration in tests

A simulated S3 website is considered enabled if any of these are configured:

- index document
- error document
- redirect-all-requests behaviour
- routing rules

Index document handling follows S3 website-style key selection:

- request for `""` serves the index suffix
- request ending in `/` serves `<requested-key><index-suffix>`
- other requests serve the requested key directly
- if a non-slash folder path has a matching `<path>/<index-suffix>` object, the simulator redirects
  to the slash-terminated URL

Error document handling:

- if the normal object lookup fails
- and an error document key is configured
- and that object exists
- the simulator serves it with status `404`

Redirect handling is delegated to `Bucket/website/redirect/`, including redirect-all-requests and
routing rule logic.

## Localhost HTTP serving

The S3 HTTP implementation under `serve/` answers on the two endpoints real S3 has, and the
hostname is what decides which. `SimRoute53ServiceTargetResolver` sets `endpoint` on the service
target to `website` or `rest`, and everything downstream follows that rather than guessing again.

The main classes are:

- `SimS3ServiceController`
- `SimS3RequestRouter`, with `SimS3ObjectAddress`, `SimS3BucketLocator` and `simS3RestRefusal`
- `SimS3GetObjectController` for the website endpoint
- `SimS3RestController` for the REST endpoint

`SimS3ServiceController` coordinates request handling:

1. route the request to a Bucket and object key
2. return a plain-text failure response if routing fails
3. delegate a website route to `SimS3GetObjectController`, and a REST route to `SimS3RestController`

`SimS3RequestRouter` validates that the service target names a region, then routes by endpoint. The
website endpoint accepts only `GET` and `HEAD` and takes the Bucket from the target's
`resourceName`. The REST endpoint accepts `GET`, `HEAD`, `PUT` and `DELETE`, and `SimS3ObjectAddress` reads
the Bucket and key from either addressing style: virtual-hosted, where the hostname names the
Bucket, or path style, where the first path segment does. `SimS3BucketLocator` then:

1. looks up the Bucket scope through `simAws.s3().findBucketScope(bucketName)`
2. rejects missing buckets
3. rejects requests for the wrong Bucket region
4. returns the Bucket and the account/region scope that owns it

`SimS3RestController` serves the API rather than a website:

- it calls `SimS3.getObject(...)`, `SimS3.putObject(...)` and `SimS3.deleteObject(...)` with the
  caller the authentication boundary resolved, so an HTTP request is authorized by the same IAM code
  path an in-process SDK call goes through, and a presigned URL grants no more than its signer holds
- a `DELETE` answers `204 No Content` whether or not the Object was there, as real S3 does
- `DeleteObjects` is a `POST` to the Bucket rather than an Object request, so it is reachable through
  the SDK but not over this endpoint
- a `GET` carrying a `Range` is answered `206 Partial Content` with a `content-range` header, and a
  `HEAD` describes the whole Object however it is asked about, matching `HeadObjectCommandHandler`
- it checks any `x-amz-checksum-*` an upload states before storing anything, through
  `SimS3UploadChecksum`
- failures become the XML error document real S3 answers with, through `SimS3RestErrorResponse`,
  which re-raises anything that is not a simulated S3 or IAM failure

Signature verification itself is not here: it happens once at the serving boundary in
`SimAwsRequestAuthenticator`, which is why this controller only has to ask who the caller is.

`SimS3GetObjectController` serves static website responses:

- returns `403` if static website hosting is not enabled
- applies redirect-all-requests configuration before object lookup
- serves objects with `content-length` and the system metadata headers S3 returns on a read,
  through `object/s3-object-response-headers.ts`
- returns headers but no body for `HEAD`
- applies trailing-slash redirects for folder index documents
- serves configured error documents with status `404`
- otherwise returns a plain-text `404`

This HTTP path is what lets served simulated AWS expose S3 website URLs on localhost.

## Website URLs and cross-service routing

Buckets can produce simulated static website URLs through:

- `SimS3Bucket.getWebsiteUrl()`
- `SimS3.getBucketWebsiteUrl(bucketName)`

The URL is derived from the Bucket name, account/region scope, and website configuration. When Yulin
is served on localhost, higher-level serving code can translate the simulated service URL into a
localhost URL while preserving the target service information.

CloudFront can also use S3 Bucket and website origins. In normal use, CloudFront and S3 are both
created from the same `SimAws` instance so their shared registries and origin resolvers can find the
right simulated Bucket.

## CloudFormation support

S3 CloudFormation support lives under `cfn/`.

`SimS3CloudFormationResourceFactory` currently supports:

- `AWS::S3::Bucket`, through `SimCfnS3BucketCreator`
- `AWS::S3::BucketPolicy`, through `SimCfnS3BucketPolicyCreator`

The factory itself only dispatches on the resource type name; each creator owns one resource type,
as the Lambda factory does.

Bucket policy creation reads the `Bucket` and `PolicyDocument` properties from the resolved
properties, then calls the normal `putBucketPolicy` command path, so a policy declared in a template
is validated and enforced exactly as one applied through the SDK. The simulated Bucket is returned
as the Resource's simulated object, because a Bucket policy has no existence of its own in S3.
A `Bucket` naming a Bucket that does not exist fails the Stack with `SimS3NoSuchBucket` rather than
being skipped.

`ReplicationConfiguration` is read on the way to being recorded, unlike the other skipped
properties. `validateSimCfnS3BucketReplication` states the constraints the S3 API documents and the
CloudFormation Resource schema leaves out, and hangs off the property in
`unsimulatedPropertyReasons` through the shared `SimCfnSkippedProperties` seam rather than off a
call site of its own. See the CloudFormation service README for what the seam is for.

Bucket resource creation flow:

1. determine the Bucket name

- use resolved `BucketName` when it is a string
- otherwise generate one from the stack name and the logical ID, through the shared
  `SimCfnGeneratedResourceName` in `sim-cfn-s3-bucket-generated-name.ts`, lower cased afterwards
  because a bucket name is lowercase and a logical ID usually is not

1. validate the Bucket name
1. create the Bucket through the normal simulated `createBucket` command path
1. fetch the created `SimS3Bucket`
1. read `WebsiteConfiguration`, if present and object-shaped
1. normalize string shorthand forms:

- `IndexDocument: "index.html"` becomes `{ Suffix: "index.html" }`
- `ErrorDocument: "error.html"` becomes `{ Key: "error.html" }`

1. apply website configuration through the normal simulated `putBucketWebsite` command path
1. return the simulated Bucket as the CloudFormation-backed resource

`SimCfnS3BucketDeclaredConfigurations` reads the other declared properties and applies each through
the command an SDK caller would reach. Order matters twice over. Versioning goes before Object Lock
and before the lifecycle rules, because both describe a Bucket that keeps versions and
`PutObjectLockConfiguration` refuses a Bucket without them. Notifications go last, because S3 checks
every destination the configuration names and the Resources behind them have to exist by then.

Unsupported S3 CloudFormation resource types throw a diagnostic error.

## Error model

S3-specific errors live in `error/sim-s3.error.ts`, apart from the Object Lock ones, which are in
`error/sim-s3-object-lock.error.ts` alongside them.

Handlers throw AWS-like errors for supported failure cases, including:

- no such Bucket
- no such key
- no such Bucket policy
- access denied, for S3's own refusals such as Block Public Access
- invalid range, for a read whose `Range` names bytes the Object does not hold
- Bucket already exists
- Bucket already owned by you
- invalid argument, for a notification configuration with overlapping filters, a repeated
  configuration id, or a destination that could not be validated
- malformed XML, for a `DeleteObjects` request naming no Objects or more than 1000 of them
- not implemented, for something the simulator refuses rather than approximates, such as deleting an
  Object out of filesystem-backed storage
- invalid Bucket state, for turning Object Lock on over a Bucket that keeps no versions
- Object Lock configuration not found, for reading the Object Lock of a Bucket that has never had
  one

These errors carry AWS-style names and HTTP status metadata where implemented. Tests should assert
the specific simulator error when behaviour depends on AWS-compatible failure semantics.

## Tests as implementation guides

The colocated `*.iso.test.ts` and `*.loc.test.ts` files are useful references when changing S3
internals. They show expected simulator behaviour for commands, Bucket validation, object storage,
website routing, CloudFormation support, filesystem storage, and localhost serving.

The `.iso.test.ts` suffix is for isolated tests that do not perform real network I/O. They may still
use the local filesystem when testing filesystem-backed storage.

The `.loc.test.ts` suffix is for local integration tests that perform real networking on localhost.
These tests still run the simulated system and the test in the same process, which makes them
suitable for debugging the full local request path.

Useful test areas:

- `command/*/*.iso.test.ts` documents SDK-style command semantics
- `Bucket/validate/*.iso.test.ts` documents Bucket-name validation
- `Bucket/website/*.iso.test.ts` documents website configuration and routing decisions
- `Bucket/website/*.loc.test.ts` documents localhost website serving behaviour
- `storage/filesystem/*.iso.test.ts` documents filesystem mapping and safety rules
- `storage/filesystem/*.loc.test.ts` documents filesystem-backed local usage
- `serve/*.iso.test.ts` documents request routing and controller behaviour without real networking
- `serve/*.loc.test.ts` documents served localhost behaviour
- `cfn/**/*.iso.test.ts` documents CloudFormation resource creation and property normalization

## Implementation conventions

When extending simulated S3:

- keep command logic in a command handler under `command/`
- keep `SimS3` as a thin delegating service object
- avoid importing real AWS SDK packages from implementation code under `src/`
- use local structural command types instead
- use `BackgroundScheduler` consistently around state sequencing
- prefer adding behaviour through `SimS3Bucket`, `SimS3BucketWebsite`, or `SimS3BucketStorage`
  rather than special-casing it in controllers
- add focused isolated tests for command/model behaviour
- add localhost tests only when the actual HTTP serving path matters
- preserve encapsulation: "global" registries should be global only inside one simulated AWS
  instance
