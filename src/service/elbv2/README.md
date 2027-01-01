# Simulated Elastic Load Balancing v2 implementation

This directory contains the simulated ELBv2 service implementation.

The guiding decision here is that this is the Application Load Balancer and nothing else. A network
or gateway load balancer routes below HTTP, which nothing in this simulation speaks, so one is
refused rather than created as something it is not. The second decision is that the state and the
answering of a request are separate: a load balancer here has a DNS name of the shape real ELB
issues, and listeners, rules and target groups saying what it would do with a request, and `serve/`
is the part that does it.

## Entry points

- `sim-elbv2.ts` is the main in-memory service object for one account/region scope.
- `serve/sim-elbv2-fetch.ts` is how a request reaches a load balancer.
- `cfn/sim-elbv2-cfn-resource-factory.ts` is how a CloudFormation Stack creates one.
- `index.ts` exports the public ELBv2 simulator API for `@kensio/yulin/elbv2`.

A `SimElbV2` instance owns a `SimElbV2Stores` holding its four resources. The simulator is scoped to
an account and region because real load balancers are: an ARN names the region, a name is unique
within one account and region rather than globally, and the DNS name ELB issues carries the region.

## Resource model

The four resources live in four stores rather than nested inside each other, because the SDK
addresses each of them by its own ARN and a describe has no parent to start from. What they do have
is a lifetime that runs one way, and `SimElbV2Stores` owns that: deleting a load balancer takes its
listeners, and deleting a listener takes its rules. Target groups are left alone, which is what real
ELB does, since a replacement load balancer's listeners forward to the same groups.

`SimElbV2LoadBalancer` is the DNS name above all. That is the only way anything reaches a load
balancer on real AWS, and it is what a Route53 alias or a CloudFront origin points at.
`sim-elbv2-load-balancer-arn.ts` builds the ARN, and `sim-elbv2-load-balancer-host.ts` both writes
the DNS name and reads one back. Writing and reading it are in one file because they have to agree:
what `DNSName` reports is what Route53 resolution recognises. It also owns the `internal-` prefix an
internal load balancer's host name carries, which is why that prefix is refused in a load balancer's
own name.

`SimElbV2Listener` and `SimElbV2ListenerRule` build their ARNs from their parents' rather than from
the scope. That is what makes the load balancer's name and id appear in a listener ARN the way real
ELB has them, and what lets a rule say which listener it belongs to without anything looking it up.

`SimElbV2TargetType` is a strategy rather than a label. How many targets a group takes, what a
target's Id has to look like, and whether the group carries a protocol and port all depend on it,
and each subclass is one set of those answers. That is why nothing else in the service branches on
whether a group holds a function or an address. `instance` is refused rather than accepted: there
are no EC2 instances here for it to mean anything about, and a group created as one would look
configured and route nowhere. A request naming no type at all is refused too, because real ELB
defaults it to `instance`.

`SimElbV2Action` and `SimElbV2RuleCondition` hold what a listener or rule would do and what it would
match. What they own is that what is stored is something a real load balancer would have accepted: a
forward action names a target group that exists, a fixed-response action has a status code, and a
condition is on a field with something to compare against. Each is checked when the rule is written
rather than when a request arrives.

A condition is read once, when the rule is written, and what comes out of it is a
`SimElbV2ConditionMatcher` under `listener/rule/match/`, one implementation per field. That is why
nothing branches on which field a condition was written on once the rule exists.
`SimElbV2WildcardPattern` holds ELB's pattern language, `*` and `?` compared against the whole value.
`SimElbV2RegexPattern` holds the other form, and `regex/sim-elbv2-regex.ts` refuses what ELB's
expressions leave out. `sim-elbv2-condition-limits.ts` counts values and wildcards across a rule,
since ELB limits the rule and a matcher knows only itself.

`SimElbV2Forward` reads a forward action's target groups, weights and stickiness into one form,
whichever of the two members the action named them in. `SimElbV2RuleTransforms` under
`listener/rule/transform/` rewrites a request the rule has claimed.

A listener's certificates are a `SimElbV2CertificateList` under `listener/certificate/` rather than
the list a request sent. Everything that can be asked about a certificate depends on whether it is
the default one, which is the certificate a described listener reports, the one `ModifyListener`
replaces and the one `RemoveListenerCertificates` will not take away, so the default and the rest are
held apart rather than told apart by a flag on each.

`SimElbV2CertificateResolver` is the hop from a certificate ARN to the certificate it names, through
`SimAcmRegistry`, which is the same route simulated CloudFront takes to check a viewer certificate. A
certificate that does not exist, that is not `ISSUED`, or that is outside the load balancer's own
Account and Region is refused when the listener is written, because that refusal is the thing worth
having: nothing here performs TLS, so the configuration relationship is the whole of what a test can
be written about. With no ACM registry, as in a standalone `SimElbV2`, there is no simulated ACM to
ask and nothing is checked.

`SimElbV2ListenerRuleStore` owns priority uniqueness, because it is a property of a listener's whole
set of rules rather than of any one rule. `SetRulePriorities` judges a request against the order it
would leave behind rather than the one it started from, which is what lets two rules swap places in
one request.

`SimElbV2TargetGroupUsage` answers which load balancers forward to a target group by reading the
listeners and rules rather than by a record on the group. A rule can be written and deleted without
the group hearing about it, so reading it back is the only answer that cannot go stale. It is also
what refuses to delete a group anything still forwards to.

## Command handling

AWS SDK-style operations are implemented under `command/`, one directory per resource and one
handler per operation, so the `SimElbV2` facade stays a list of delegations:

- `command/load-balancer/` — `CreateLoadBalancer`, `DescribeLoadBalancers`, `SetIpAddressType`,
  `DeleteLoadBalancer`
- `command/target-group/` — the target group create, describe, modify and delete, and its attributes
- `command/target/` — `RegisterTargets`, `DeregisterTargets`, `DescribeTargetHealth`
- `command/listener/` — the listener create, describe, modify and delete
- `command/listener-certificate/` — `AddListenerCertificates`, `RemoveListenerCertificates` and
  `DescribeListenerCertificates`
- `command/rule/` — the rule create, describe, modify and delete, and `SetRulePriorities`
- `command/authorize/` — the shared IAM authorizer
- `command/sim-elbv2-command-handler.ts` — the collaborators every handler holds
- `command/sim-elbv2-command.types.ts` — the command types gathered for the facade

`SimElbV2Commands` builds the handlers, so the facade is a method per operation and adding one is a
handler there and a method here.

As elsewhere, implementation code under `src/` does not import real AWS SDK packages. The structural
command types in `*.command.ts` match the SDK shapes closely enough for callers to pass real SDK
command instances. Enum-shaped fields are widened to `string`, so an input this simulation refuses
is refused at runtime with an explanation rather than by the type checker with none.

## Answering a request

`serve/` is where a request becomes a response, and it is a chain of one decision each:

- `sim-elbv2-fetch.ts` turns a URL into a service request, taking the load balancer's DNS name from
  the host name. It is the in-process way in, alongside the served one: a request arriving at the
  local server is resolved by simulated Route53 and reaches the same controller.
- `sim-elbv2-router.ts` gets from a DNS name to the load balancer answering on it, and from a target
  group to the function registered in it. Neither hop is local: a DNS name says nothing about the
  Account, which is what `registry/sim-elbv2-registry.ts` answers, and a function is looked for in
  the target group's own Account and Region, which is where real ELB requires a Lambda target to be.
- `sim-elbv2-controller.ts` and `sim-elbv2-listener-match.ts` match the port to a listener. A port no
  listener holds throws rather than answering, because on real AWS the connection is refused and
  there is no status to send. `sim-elbv2-request-port.ts` is what decides which port that is: a
  request served under the Yulin-local suffix carries the local server's port rather than one a
  client chose, so the scheme's own port is used for it.
- `sim-elbv2-rule-evaluation.ts` picks the action answering the request. Rules are evaluated in
  priority order and the first match wins, and a request no rule claims falls through to the
  listener's default action. What comes out carries the rule or listener it came from, so a refusal
  can name the thing a reader has to go and change.
- `sim-elbv2-action-performer.ts` carries that action out. A fixed response and a redirect need no
  target and are written by the load balancer itself, which is why a listener holding one serves with
  nothing registered behind it. `sim-elbv2-redirect-location.ts` is separate because building the URI
  is where the reserved keywords and the components a redirect leaves alone live.
- `sim-elbv2-forward-performer.ts` carries out a `forward` action. It applies the rule's transforms,
  chooses a target group and puts the stickiness cookies on the response.
- `sim-elbv2-forward-target.ts` gets from a `forward` action to one target group. The draw comes from
  `SimAws.random`, which a test can seed. `sim-elbv2-sticky-target-group.ts` reads and writes the
  cookies that keep a client on a group.
- `sim-elbv2-target-invocations.ts` picks how the group is reached, which is the one place anything
  branches on the target type: a `lambda` group holds a function to invoke and an `ip` group holds
  the addresses of an ECS service's tasks.
- `sim-elbv2-lambda-target-invocation.ts` owns what the load balancer answers itself for a function.
  An empty target group is a 503 and everything after that is a 502, which is the same collapse real
  ELB makes: the difference between a missing permission, a missing function and a thrown handler is
  only in the load balancer's own logs.
- `sim-elbv2-container-target-invocation.ts` does the same for a container. Three things are the same
  503: an empty group, a registered service with no container bound to an HTTP handler, and an
  address registered by hand, since nothing here listens on an address and only a service
  registration puts something behind one. A container that throws is a 502, as a function that throws
  is.
- `sim-elbv2-forwarded-request.ts` builds the request a container is handed, through the same
  `SimElbV2RequestParts` the event builder uses, so a container and a function behind one listener do
  not disagree about what the client asked for. The URL is rewritten to the AWS-facing one, carrying
  the listener's scheme and port.
- `sim-elbv2-event-builder.ts` and `sim-elbv2-response-builder.ts` hold the ALB shapes, which are
  ELB's own rather than either API Gateway payload format. `sim-elbv2-body-encoding.ts` is separate
  because its list of text media types is ELB's too, and is shorter than API Gateway's.
- `target-group/sim-elbv2-target-functions.ts` finds the function a target names (through its alias
  or version, where the ARN has one) and asks simulated Lambda whether the load balancer may invoke
  it, supplying the target group as the source ARN. `RegisterTargets` refuses a target on its answer
  and the router asks again on each request, because a permission can be removed in between. Who may
  invoke a function is Lambda's rule and is decided there.

`SimElbV2ServiceController` implements `SimAwsServiceController`, and simulated Route53 resolves a
load balancer's DNS name to it, so a Route53 record pointing at that name is served over localhost
like any other simulated host. What the load balancer sees as the request's host name is the
AWS-facing one, which `simAwsRequestHostname` reads: that is the name a `host-header` condition is
matched against and the `host` header an invocation event carries, so routing by name and the event
agree with what a client asked for.

## Deploying from CloudFormation

`cfn/` owns the four `AWS::ElasticLoadBalancingV2::*` Resource types, as the architecture requires:
CloudFormation orchestrates and the service creates. Each Resource type has a creator that reads its
properties and then calls the ordinary command, so a template's listener is the same listener an SDK
caller would have created, refusals included. That is what makes a rule declared in a template match
requests the way the same rule made by hand does: there is no second model of an action or a
condition, only the one `SimElbV2Action` and `SimElbV2RuleCondition` read.

CloudFormation spells every ELBv2 property the way the API spells it, so nothing translates names.
`SimCfnElbV2PropertyReader` checks that a declared value is the shape the property takes and hands it
on, which is why a declared `DefaultActions` list can go straight into `CreateListener` input.
Numbers and booleans are read rather than passed through, because a template carries either as a
string when it came from a Parameter. Targets are read entry by entry for the same reason: a target
registered on the string `"80"` would be a different target from one registered on `80`.

`SimCfnElbV2PropertyRules` is one class taking two lists per Resource type, since all four have the
same shape of question and only the answers differ. What a Resource declares and this simulation has
no network to apply is recorded and left out rather than failing the stack.

`SimElbV2CfnResourceDeleter` is held apart from the factory because the two dispatch over the same
four Resource types, and one file doing both scores higher on complexity than anything else in the
service without saying anything either half does not. Nothing there cascades: the stack tears down in
reverse dependency order, so a rule is gone before its listener and a target group after everything
forwarding to it.

The Ref and Fn::GetAtt answers live with simulated CloudFormation, under
`resource/cfn/elasticloadbalancingv2/`, as every service's do. `LoadBalancerFullName` and
`TargetGroupFullName` are read back off the ARN rather than stored, since the ARN is where they
already are. `SecurityGroups` and `LoadBalancerArns` are refused rather than answered with an empty
list, which would read as a load balancer that has no security groups rather than a simulation that
has none.

`cfn/update/` applies a changed Resource to the deployed one. `sim-cfn-elbv2-replacement.ts` lists the
properties real CloudFormation replaces each type for, and any other change goes through the Modify
commands. The template is the desired state there, where a Modify command leaves alone whatever it
is not given. Settings a new template drops are therefore put back to their defaults explicitly.

## Attributes

`attribute/` holds what every kind of ELB attribute has in common. A definition is a key, a default
and the values it takes, and `SimElbV2AttributeSet` holds one resource's values. A change is checked
whole before any of it is applied, including the rules between attributes. Which attributes a target group has is its target type's answer,
listed in `target-group/sim-elbv2-target-group-attributes.ts`.

## Authorization

`SimElbV2Authorizer` serves the whole service rather than one authorizer per command, because ELBv2
has one action prefix for all four resources and the resource an action names is the ARN of whichever
of them it operates on. An operation naming nothing that exists yet, such as `CreateLoadBalancer`,
authorizes against `*`, so only a policy whose Resource is `*` allows it. Every describe does too,
even one that names a target group, because ELB supports no resource-level permission on a describe.

There is no resource policy support here, and none to add: ELBv2 has none on real AWS either.

## Divergences worth knowing

- A load balancer is `active` as soon as it is created. Real ELB leaves one `provisioning` for a few
  minutes, which every test would wait out for no behaviour it could observe.
- Every registered target is `healthy`. No health check is ever performed, so health check settings
  are held and reported and nothing acts on them.
- An `ip` target group is answered by the simulated ECS service registered into it, and reaching it
  is simulated ECS's question rather than this service's: which service registered, and which of its
  containers can answer, are both decided there. Nothing is shared between the targets of a group,
  since a service's desired count is state rather than concurrency.
- `CanonicalHostedZoneId` is one value everywhere rather than the real per-region table, because
  simulated Route53 resolves an alias by looking the target up rather than by its zone id.
- Deregistration is immediate, where real ELB drains connections first, because there are no
  connections to drain.
- `lambda.multi_value_headers.enabled` is the only target group attribute anything acts on. The
  others are validated, held and reported.
- Repeated request headers arrive already joined by the Fetch API and cannot be reduced to the last
  one or split back apart. With multi-value headers on, each header is an array of one joined value.
- Subnets, security groups and availability zones are accepted and left out of a describe rather
  than invented.
- ARN ids and DNS name suffixes count rather than being random, so a test can assert on an ARN it
  did not capture. The shape is the real one either way. The ARN id counts within one scope, because
  an ARN already names the Account; the DNS name counts across the whole simulation, because a host
  name names nothing but itself and two Accounts issued the same one could not both answer on it.
- No TLS is performed on an HTTPS listener. Nothing is encrypted and no certificate is presented, so
  what is simulated is the configuration relationship and the protocol a request is treated as
  arriving on. The listener's protocol is what the forwarding headers report, the URL scheme is not
  checked against it, and nothing selects between the certificates a listener carries, since there is
  no handshake to select in.
- A security policy is held and reported and nothing acts on it. A listener that names none gets the
  one real ELB defaults to, so a test reading it back sees the real value.
- A listener or rule takes exactly one action. Real ELB takes one routing action with an optional
  authentication action before it, and neither authentication action is simulated, so a longer list
  is refused rather than half honoured.
- Regular expressions are compiled as JavaScript ones, after refusing the syntax ELB documents as
  unsupported.
- An `http-header` condition sees a repeated header as one joined value, because the Fetch API has
  already joined it.
- A rule is matched against the request's own Host header, falling back to the host name in the URL,
  with the Yulin-local suffix and the local server's port taken off. On real AWS the header and the
  URL are the same thing, because DNS is what brought the request to the load balancer. Here a
  request reaches one at its own DNS name or at a Route53 name pointing at it, and sending a Host
  header is how an in-process test says which name the client asked for.
- What a request carries in is copied when it is stored, so a caller mutating the command input it
  sent cannot change a listener or rule afterwards. Real ELB reads the request off the wire and is
  immune to that by construction.

The full list is in [docs/services/elbv2](../../../docs/services/elbv2/).
