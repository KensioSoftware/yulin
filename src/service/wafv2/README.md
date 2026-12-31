# Simulated WAFv2 implementation

This directory contains the simulated AWS WAFv2 implementation. It holds web ACLs, rule
groups, IP sets and regex pattern sets, and it evaluates a request against a web ACL's rules to reach
a decision. Six of the AWS managed rule groups are carried here, approximated to a tier each rule
declares.

`SimWafV2.evaluateRequest` is the entry point a fronting service calls once it has a web ACL ARN to
hand. An API Gateway REST API stage and a Cognito user pool both reach it through
`AssociateWebACL`. Simulated CloudFront calls it in `cloudfront/controller/web-acl/`, for every
request to a distribution whose `WebACLId` names one.

## Entry points

- `sim-wafv2.ts` is the service facade for one Account and Region scope.
- `sim-wafv2-commands.ts` is the wiring behind it, held apart because the facade grows by one method
  per SDK operation and the two would otherwise compete for room in one file.
- `sim-wafv2-sets.ts` is the half of the facade holding the IP set and regex pattern set
  operations, for the same reason. `sim-wafv2-rule-groups.ts` extends it with the rule group, tag and
  rate limit operations and the client origin accessor.
- `index.ts` exports the public WAFv2 simulator API for `@kensio/yulin/wafv2`.

The service is scoped to an Account and Region, and within that to `CLOUDFRONT` or `REGIONAL`. The
two scopes are separate namespaces (one name can be taken in both), and `CLOUDFRONT` is only
reachable from `us-east-1` because CloudFront is global and its web ACLs live there.

## The resource model

`resource/sim-waf-resource.ts` is what the four resource types share. Each is named within a scope,
carries a generated id that is part of its ARN, and is written through a lock token. WAFv2 changes
the token on every write and refuses a write made against a stale one. That is how two callers
editing the same rules find out about each other, and reproducing it means a caller that keeps a
token from an earlier read fails here the way it fails on AWS.

`resource/sim-waf-resource-store.ts` is generic over the resource type. Names are unique within a
scope, and a read takes the name and the id together, because a name can have belonged to more than
one resource over time.

`resource/sim-waf-references.ts` finds the web ACLs and rule groups naming a set or a rule group. A
delete asks it first, and is refused with `WAFAssociatedItemException` while anything does.

`command/tag/` reads and writes the tags of all four types by ARN. The tags live on the resource, and
IAM reads them from there as `aws:ResourceTag/<key>`.

`command/sim-wafv2-input.ts` holds the input checks the four types share. `Description` is the one
with two constraints, a length and a pattern, and WAFv2 reports both failures of an empty string in
one `ValidationException`. All eight writes that take a description go through
`checkedSimWafDescription`. An empty description reaches AWS from code that reads a resource and
writes every field back, and taking it here would leave that failure for the account.

`command/sim-wafv2-resource-lookup.ts` covers the reads, updates and deletes of all four types with
one function. Authorizing happens before the lookup. That keeps a denial and a missing resource
apart. A caller with no permission for a web ACL learns only about the permission.

## Rule evaluation

`evaluate/sim-waf-evaluate-rules.ts` holds the loop, and it is short because everything it needs was
worked out when the web ACL was written. Rules run in ascending `Priority`. The first rule that
matches and carries a terminating action decides the request. A `Count` action records the match and
lets the next rule have a look. A request no rule terminates gets the ACL's `DefaultAction`, which
is the one thing the loop leaves to `web-acl/sim-waf-web-acl.ts`.

`web-acl/sim-waf-rule.ts` answers with the action a rule applies, or with nothing when the rule does
not claim the request. Most rules answer with the action they were written with. A rule naming a
managed rule group answers with the action of whichever rule inside the group claimed the request,
and that is the whole reason a rule answers with an action at all.

`evaluate/sim-waf-decision.ts` is what comes back. It carries the action, the rule that decided, the
rules that counted, the labels the request picked up, the headers to add to a forwarded request, and
what to answer a blocked request with. The counted rules matter because a `Count` action leaves the
request as it found it. A test staging a rule before turning it on asserts against that list.

`evaluate/sim-waf-request-labels.ts` is the labels one request collected. They belong to the request
being evaluated because that is where AWS puts them. A rule adds its labels when it matches, and the
rules after it can match on them. `statement/sim-waf-label-match.ts` is the reading side, and
`web-acl/sim-waf-rule-labels.ts` is a rule's own labels. Every label is stored under its full name. The
prefix is the `labelNamespace` of the web ACL or the rule group the rule was compiled for, and it
reaches the rule through `SimWafRuleScope`. A label match key with no `awswaf:` prefix is read within
that same namespace.

`evaluate/sim-waf-label-interpolation.ts` fills in the `${namespace:}` placeholders of inserted headers
and custom responses. `SimWafAction.resolvedFor` calls it once the rule has matched and added its
labels.

`web-acl/sim-waf-custom-response.ts` keeps the two header readers apart, and the difference is
easy to get wrong. WAF prefixes an inserted request header with `x-amzn-waf-` as it adds it to what
it forwards. A custom response header keeps the name the rule gave it.

`evaluate/sim-waf-blocked-response.ts` holds the default 403 body. Real WAF hands the blocking off
to whatever the web ACL is in front of, and each of those writes its own page (CloudFront's error
page, API Gateway's `{"message":"Forbidden"}`). A blocked request to a protected stage gets this
body here, which is documented as a divergence in `docs/services/wafv2`.

## Association

`association/` holds the web ACLs this scope has in front of things, and what an association may
name:

```text
SimWafAssociations              resource ARN to web ACL, and what a fronting service asks it
├── SimWafProtectedResource     what an association ARN names, read from the ARN
│   ├── SimWafRestApiStage      an API Gateway REST API stage
│   └── SimWafUserPool          a Cognito user pool
├── SimWafProtectedResources    the port asking whether that resource is there
├── SimWafProtection            the port a fronting service takes
└── SimWafRequestInspection     the serving half, shared by both fronting services
```

The store holds the web ACL itself rather than its ARN. A request reaching a protected resource is
then evaluated without a second lookup, and `DeleteWebACL` refuses a web ACL something still points
at. Deleting the web ACL out from under a stage would leave the stage protected by rules nothing
holds. Each association records the resource type alongside the web ACL, because
`ListResourcesForWebACL` lists one type at a time and the ARN would otherwise have to be read again
to say which type it named.

Two ports run in opposite directions, and both are needed. `SimWafProtectedResources` is how
WAFv2 asks whether a resource ARN names anything, since WAFv2 holds no API Gateway or Cognito state
of its own. `SimWafProtection` is how a fronting service reaches the web ACL in front of the
resource it is about to serve, and how it lets go of one when the resource is deleted.
`SimAwsWafProtectedResources` is the implementation reading a simulated AWS instance, and a
standalone `SimWafV2` gets `SimWafNoProtectedResources`, which finds nothing. A standalone
`SimApiGateway` or `SimCognitoIdentityProvider` gets `SimWafNoProtection` and serves every request
the way it did before web ACLs.

`association/sim-waf-request-inspection.ts` is the serving half both fronting services share. It
short-circuits on an unprotected resource, evaluates the rules, turns a block into the 403 response
and adds an `Allow` rule's inserted headers to what is forwarded. Two things differ between the
services and are asked for there. Where the resource ARN comes from, and whether the body is
forwarded. API Gateway forwards it. Cognito forwards it for the user pool API and withholds it for
managed login. `forwardBody` is `false` on the Cognito path, which leaves a `ByteMatchStatement` on
`Body` inspecting an empty field at a hosted domain, as it inspects one on AWS.

`sim-waf-protected-resource.ts` reads an ARN for what it names. A load balancer, an AppSync API,
an App Runner service and a Verified Access instance are read as a `SimWafUnsimulatedResource`
(`sim-waf-unsimulated-resource.ts`). The association is held and listed. Simulated requests reach a
web ACL through a REST API stage or a user pool alone, so the resource is taken as named, without
looking for it. The three refusals left mean different things. An HTTP API stage is
refused because AWS WAF protects no HTTP API. An Amplify app takes a `CLOUDFRONT` web ACL from
`us-east-1` for an app in any Region, and a WAFv2 here reaches the web ACLs of its own Region only.
Anything else is refused as an ARN. A type that starts serving requests gets a class of its own in
the union and a branch in the reader, and everything holding an association goes on addressing a
resource by its ARN.

## Compiling a statement

`statement/sim-waf-statement.ts` turns a statement into a matcher when the web ACL is written. That
is the decision the whole directory is arranged around. Every rule a request meets has already
been compiled into something that can answer about it. A rule using something outside the
simulation stops compiling there, and `web-acl/sim-waf-rule.ts` holds it as a rule that claims no
request (see [Held input](#held-input)).

The compiler also holds `address/`, `json/`, `rate/` and `transform/`, one directory for each part of
the work that takes more than a file. The pieces beside them each answer one question about a
statement:

- `sim-waf-field-to-match.ts` and `sim-waf-set-field.ts` read the part of the request the statement
  inspects. A field can hold more than one string (all the query arguments, the headers a pattern
  selected), and a statement matches when any of them does.
- `sim-waf-text-transformation.ts` applies the rule's transformations in ascending `Priority`. WAF
  orders them by priority and not by how the list was written. Lowercasing after decoding is a
  different rule from decoding after lowercasing. `sim-waf-url-decode.ts` is the one of them worth
  its own file, because a run of percent escapes has to be decoded together for a non-ASCII
  character to come out of it.
- `sim-waf-match-pattern.ts` reads which headers or cookies a rule selects.
- `sim-waf-byte-match.ts`, `sim-waf-regex-match.ts` and `sim-waf-size-constraint.ts` are the three
  tests a field is put through.
- `sim-waf-logical-statement.ts` joins and negates the others. Fewer than two statements to
  join is refused, and so is a `NotStatement` with nothing to negate. Real WAF refuses the
  whole web ACL for a one-statement `OrStatement`, and a simulation that evaluated it would
  pass a shape no deployment takes (#907).

`sim-waf-field-content.ts` is where the inspection limit lives. WAF stops reading a header set
or a cookie set at 8 KB or 200 entries and a body at 16 KB, unless `AssociationConfig` raises the body
limit. The rule says what content past that point counts as. `MATCH` and
`NO_MATCH` settle the statement without looking. `CONTINUE` inspects as much as WAF would have
read.

Matching is case sensitive throughout, as it is on AWS. A rule that means to ignore case says so
with a `LOWERCASE` transformation and a lower case search string.

`sim-waf-regex.ts` reads an expression written in WAF's subset of PCRE. JavaScript spells some of it
another way and gives the same characters another meaning (`\A` is the letter A). The reader
translates what it can, reports a construct with no equivalent, and calls an expression invalid when
WAF refuses it.

## The client address

`address/sim-waf-client-origins.ts` holds the country, region and network a test declared for a range
of addresses. AWS reads these from a location database, and the simulation has none.
`statement/address/` compiles the three statements that read the address.
`sim-waf-forwarded-ip.ts` picks the address, from the request or from a forwarding header. A missing
header is no match for the statement, and the statements around it decide from that.

AWS documents a missing header in two ways, and the "Limitations" section of the usage docs records
which one is followed.

## Rule groups

`rule-group/sim-waf-rule-group.ts` is a resource holding rules compiled as a web ACL's are.
`sim-waf-rule-group-reference.ts` compiles the rule that runs one. It compiles the group's rules again
for each web ACL, which gives each its own rate limit counts, and once more after an
`UpdateRuleGroup`.

A group stops at its first terminating rule. An `OverrideAction` of `Count` turns that result into a
count, and the rules after it stay unevaluated. The managed rule groups follow the same rule.

## Rate limiting

`statement/sim-waf-rate-based.ts` compiles a rule that counts requests. It is the one statement
kind carrying state of its own, and the state is a closure over the compiled rule, so writing a new
set of rules over a web ACL starts the counting from nothing.

`sim-waf-rate-counter.ts` holds the counts, keyed by aggregation instance. Each request records the
instant it arrived, and the instants that have fallen out of the evaluation window are dropped as
the key is read. The clock is the simulation's own, reaching a rule through
`SimWafRuleScope.clock`. `sim-wafv2-commands.ts` wires it from the background scheduler, a
`BackgroundScheduler` being a `SimClock` as well. Advancing simulated time past the window is
therefore all a test needs to watch a limited client be served again.

`sim-waf-rate-based-input.ts` reads `Limit`, `EvaluationWindowSec` and `AggregateKeyType`, and
`rate/sim-waf-rate-keys.ts` reads the keys of a request for `FORWARDED_IP` and `CUSTOM_KEYS`. A request
counts towards every combination of its values, and one with no key is neither counted nor limited. `command/rate/` answers
`GetRateBasedStatementManagedKeys` from the same counts. `IP` reads the request's `sourceIp`. That is `127.0.0.1` (`simAwsProxiedSourceIp`) unless the
request named another address in `x-sim-aws-source-ip`, so each named address is counted on its own.

A rate-based statement is compiled at the rule level (`web-acl/sim-waf-rule-evaluator.ts`) for the
reason a managed rule group is. Both are the whole of a rule's statement on real WAFv2, and
`compileSimWafStatement` refuses either one nested inside another statement. Being the whole of it
is checked from the other side too. `refuseJoinedSimWafRateBased` refuses a rule naming a rate limit
and another statement kind together, since dispatching on the member would otherwise read past the
kind written beside it. A rate limit narrows what it counts with its own `ScopeDownStatement`. That
goes through the ordinary statement path and gets every kind above it.

## The AWS managed rule groups

`managed/` carries `AWSManagedRulesCommonRuleSet`, `AWSManagedRulesKnownBadInputsRuleSet`,
`AWSManagedRulesAdminProtectionRuleSet`, `AWSManagedRulesAmazonIpReputationList`,
`AWSManagedRulesAnonymousIpList` and `AWSManagedRulesBotControlRuleSet`. AWS publishes every rule name, every default action, every
label and the size limits, and holds back the pattern set behind each rule. What is here follows
from that split.

`managed/group/` holds the six groups, each an ordered list of rules. The order is AWS's own and
it decides which of two matching rules blocks a request and whose label the request carries. The
core rule set is split across two files (`sim-waf-core-request-rules.ts` and
`sim-waf-core-payload-rules.ts`). The join between them is where AWS's order goes from reading the
request to looking inside it.

Every rule declares a tier, in `managed/sim-waf-managed-rule.type.ts`.

- `exact` matches where the AWS rule matches. The four `SizeRestrictions_*` rules at their
  documented limits, `NoUserAgent_HEADER`, `PROPFIND_METHOD` and `Host_localhost_HEADER`.
- `documented` matches the patterns AWS published for the rule and nothing beyond them.
- `declared` detects nothing and matches a request a test declared a match for. The four
  `CrossSiteScripting_*` rules run detection AWS documents none of. Every rule of the three groups
  that read the caller is declared. AWS publishes none of the address lists or bot signatures. The
  IP reputation and anonymous IP groups set `readsSourceAddress`, and their rules can be declared by
  address with `onAddress` (`managed/sim-waf-managed-address-declaration.ts`) as well as by path.

A rule blocks by default unless it sets `counts` (`AWSManagedIPDDoSList` is the one AWS ships
counting), and it can carry `labels` beside its own. A Bot Control rule adds the
`bot:category:` or `signal:` label of what it found. `managed/sim-waf-managed-rule-actions.ts`
settles each rule's action once, where the rule is compiled.

Bot Control is declared by the bot rather than the rule. `managed/sim-waf-bot-declaration.ts` reads
a `bot` declaration into the category rule it matches and the labels the group adds whether or not
a rule matches. A verified bot matches no rule bar `CategoryAI`, which AWS applies to verified bots
too, and is still labelled. `managed/sim-waf-managed-group-configs.ts` lets
`ManagedRuleGroupConfigs` through when it runs Bot Control at `COMMON`, and holds every other
configuration, the `TARGETED` level included.

The tiers under-detect against AWS and never over-detect. The reason is what a test with the core
rule set on is usually asking. A rule that blocked more than AWS blocks would fail that test for a
request AWS allows, and send somebody off to work around a rule that does not exist. A rule that
blocks less is invisible to it and right on AWS too. So `managed/detect/sim-waf-managed-patterns.ts`
carries a pattern only where AWS published one, and the reverse test is covered by declaring a
match.

`Host_localhost_HEADER` is the one rule the simulation had to think about twice. It blocks a request
whose Host header holds `localhost`, and Yulin serves every simulated endpoint under
`*.sim-aws.localhost`. It reads `SimWafInspectedRequest.host`, which is the AWS-facing hostname with
the Yulin-local suffix taken off, so it claims a request addressed to localhost and leaves the ones
addressed to a simulated endpoint alone.

`managed/sim-waf-managed-rules.ts` is the accessor behind `SimWafV2.managedRules()`. It holds the
declared matches, keyed by URI path and matched exactly as simulated Rekognition matches the name of
an image a result was declared for, and it reports the tier of every rule.

`managed/sim-waf-managed-group-statement.ts` compiles a rule that names a group. The two overrides
stack in one direction. `RuleActionOverrides` sets what a named rule does, and an `OverrideAction`
of `Count` then holds the whole group to counting whatever its rules were set to. A
`ScopeDownStatement` decides whether the group sees the request at all, and a request it does not
claim picks up no label.

`command/managed-rule-group/` is `DescribeManagedRuleGroup`, which reports the rules of a group and
the labels they add. It is the only WAFv2 operation these groups have of their own, and it
authorizes against `*` as the listings do.

## Held input

Issue #1366 is the principle. A write WAFv2 itself would accept succeeds, whatever it carries, and
the read that follows returns it as written. What the simulation leaves out
is reported instead, by `SimWafV2.unsimulatedParts(webAclArn)`, one `SimWafUnsimulatedPart` per
part with its path and its reason. A test can then deploy the web ACL it ships and still find out
how far the simulated one is from it.

These files say what a rule can use that sits outside the simulation.

- `statement/sim-waf-unsimulated-statement.ts` for the statement kinds.
- `statement/rate/sim-waf-rate-keys.ts` for the custom keys of a rate-based statement.
- `statement/sim-waf-text-transformation.ts` and `statement/sim-waf-regex.ts` for the transformations
  and the expressions.
- `statement/sim-waf-unsimulated-field.ts` for the field-to-match kinds.
- `web-acl/sim-waf-rule-input.ts` for the members of a rule.

Each raises a `SimWafUnsimulatedInputException` through `refuseSimWafRuleInput`. `SimWafRule.compile`
catches it and holds the rule with an evaluator that claims no request, keeping the message as
`unsimulatedReason`. Input WAFv2 itself would refuse is still refused. The name, the priority and
the labels are read before anything that can stop compilation, so a held rule still takes part in
the check for two rules at one priority.

The unit is the whole rule, as #823 settled for CloudFormation. A held rule keeps its `Action` or
`OverrideAction` as written and never matches. That is what AWS does with a request the rule would
not have claimed, and a request it would have claimed goes on to the next rule. A `NotStatement`
around the unsimulated part is the sharpest case, since AWS applies that rule to nearly every request.

The message names the rule and what in it was left out, because a web ACL is a list of rules that
all look alike from the outside and the name is the only thing that says which one to go and look
at. A rule held inside a rule group is reported on every web ACL running the group, as
`Rules.<rule>.<rule in the group>`.

`SimWafRequestOptions.holdsMissingReferences` adds one more reason to hold a rule. CloudFormation sets
it, and a rule naming a set or a rule group the simulation does not have is then held. The SDK leaves
it unset, and the write is refused with `WAFNonexistentItemException` as AWS refuses it.

An update holds the missing resources the rules it replaces already named, and refuses any other
(`simWafHoldsAsBefore` in `resource/sim-waf-references.ts`). A web ACL a stack deployed can be read,
changed and written back that way. `resource/sim-waf-referenced-resource.ts` finds the resource a rule
names, in the scope of the web ACL or rule group the rule is in.

`managed/sim-waf-managed-group-input.ts` stops at a managed rule group outside the six, naming the
ones that are simulated, and at `Version`. `sim-waf-managed-group-configs.ts`
beside it stops at any `ManagedRuleGroupConfigs` other than Bot Control at `COMMON`.

The web ACL holds the rest of what sits outside the simulation. `command/web-acl/sim-wafv2-unsimulated-web-acl-input.ts`
lists the members (`CaptchaConfig`, `ChallengeConfig`, `TokenDomains`, `DataProtectionConfig`,
`OnSourceDDoSProtectionConfig` and `ApplicationConfig`), which are stored in the configuration and
returned by `GetWebACL`. `web-acl/sim-waf-association-config.ts` keeps a body inspection limit set
for a resource type no simulated request passes through.
`SimWafAssociations.unsimulatedFor` adds the associations with a `SimWafUnsimulatedResource`.

A regex pattern set reports each expression it cannot match with, and the others go on working.

`DescribeManagedRuleGroup` is the one place that still refuses a group outside the six. It has
no stored input to hand back, and an answer would be invented.

## CloudFormation

`cfn/` builds the five `AWS::WAFv2::*` Resource types this simulation deploys. The arrangement is
the one every other service uses. A factory dispatches on the Resource type name, and each type has
a directory holding its creator and the config that reads its properties.

```text
SimWafCfnResourceFactory        create, dispatching on the Resource type name
├── SimCfnWafResourceDeleter    delete, called by the factory
├── SimCfnWafResourceConfig     name, scope and description, shared by the four named types
├── web-acl/                    AWS::WAFv2::WebACL
├── association/                AWS::WAFv2::WebACLAssociation
├── rule-group/                 AWS::WAFv2::RuleGroup
├── ip-set/                     AWS::WAFv2::IPSet
└── regex-pattern-set/          AWS::WAFv2::RegexPatternSet
```

Every Resource is created through the ordinary WAFv2 command for it. A template gets the same
compilation of every rule that an SDK caller gets, and the same refusals.
`sim-cfn-waf-resource-error.ts` catches a `SimWafError` on the way out and names the Resource in it,
because a deployment failing on `Rule block-admin uses the statement kind SqliMatchStatement` says
which rule and not which of a template's web ACLs declared it.

A rule or member outside the simulation is held by the web ACL like any other, and
`web-acl/sim-cfn-waf-web-acl-creator.ts` records each part `SimWafWebAcl.unsimulated` reports on
the Resource, under the same path. `stack.ignoredProperties` is where a test reads them. Issue #823
first set the rule as the unit here, and #1366 took the SDK path the same way.

`sim-cfn-waf-resource-error.ts` still sorts what is left. A `SimWafUnsimulatedInputException`
reaching it (an Amplify association is the one left) skips the Resource, worded so sim
CloudFormation records it and steps over it (see
`resource/unsupported/sim-cfn-unsupported-resource.ts`). Every other `SimWafError` fails the stack,
because the template asked for something WAFv2 itself will not take.

The association hands `ResourceArn` straight to `AssociateWebACL`. What a web ACL may be put in
front of is decided once, in `association/sim-waf-protected-resource.ts`, and the CloudFormation
layer inherits every answer in it. An HTTP API stage fails the stack, an Amplify app skips the
association, and a load balancer is associated with `ResourceArn` recorded on the Resource as one
held for reading back. Deleting the association tolerates a resource that
has gone already, which is what a REST API stage in one stack and the association in another leaves
behind.

`association/sim-cfn-waf-association-skip.ts` adds one answer of its own. An association naming a
web ACL this simulation does not hold is skipped rather than failing the stack, which covers a
template naming a web ACL from a real account. An association is the only Resource carrying that
reference, so nothing else goes with it.

A CloudFront Distribution is the case that rule cannot be used for, because the reference is a
property of the Distribution and skipping it would take the site with it.
`cloudfront/cfn/distro/sim-cfn-cf-distro-web-acl.ts` drops the `WebACLId` and records it instead, so
the Distribution deploys and serves.

Three shapes differ between a template and the API. A statement naming a set or a rule group has an
`Arn` in a template and an `ARN` in the SDK, and `sim-cfn-waf-rule-spelling.ts` renames it. `SearchString` is plain text in a template and
bytes in the SDK, and `RegularExpressionList` is a list of strings in a template and a list of
`RegexString` objects in the SDK. `SearchString` needs no work, since `sim-waf-byte-match.ts` already
reads either. The expressions are wrapped in `regex-pattern-set/sim-cfn-waf-regex-set-config.ts`.

`SimWafWebAcl` gained `capacity` and `labelNamespace` for the attributes `Fn::GetAtt` publishes, and
`GetWebACL` reports both. `web-acl/sim-waf-web-acl-capacity.ts` walks the rules and
`web-acl/sim-waf-statement-capacity.ts` holds the costs, which are AWS's published base cost per
statement kind plus the surcharges for reading every query argument and for each text
transformation. It sums where real WAF discounts whatever two rules can share, leaving the
number an upper bound on what AWS reports. A CloudFront distribution is associated through its
own `WebACLId` and reaches nothing here.

## Authorization

`command/authorize/sim-wafv2-authorizer.ts` authorizes an operation on one resource against that
resource's ARN. The id in the ARN is generated. A policy that names a resource therefore ends in a
wildcard where the id goes, as WAFv2 policies do on AWS
(`arn:aws:wafv2:us-east-1:111111111111:regional/webacl/api-acl/*`).

The four listings have no resource type on real WAFv2. They authorize against `*`, and a policy
scoped to web ACL ARNs allows none of them, however broadly those ARNs are written.

## Testing

Tests are colocated with the code they exercise. `sim-wafv2.fixture.ts` holds the helpers a test
about a web ACL is built from. `createSimWafWebAcl` reads the summary a create reported, holding the
id, the ARN and the first lock token. `simWafStatementMatches` puts one statement behind a blocking
rule and answers with a predicate over requests. That predicate is the whole of what a test about a
statement kind wants to say.

`simWafWebAclDecisions` is `simWafStatementMatches` for a test that wants the whole decision rather
than whether one statement claimed the request. `simWafBrowserRequest` sends a User-Agent header,
because `NoUserAgent_HEADER` claims a request without one and a test about any other rule would
otherwise never reach it.

`web-acl/sim-waf-rule.factory.ts` and `command/web-acl/sim-waf-create-web-acl.factory.ts` build the
two shapes a test writes over and over. `simWafManagedRuleFactory` is the third, for a rule that
names the core rule set. Overrides are merged into the defaults, and `Statement` and
`Action` each hold one kind at a time, and a test replaces those whole. Merging two statement kinds
onto one statement produces a rule WAF would refuse, and the factory says as much.
