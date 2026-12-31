# Simulated SSM Parameter Store implementation

This directory contains the simulated SSM Parameter Store implementation. Nothing else in Systems
Manager is simulated: no Run Command, Session Manager, Patch Manager, State Manager, Automation,
inventory or maintenance windows.

The guiding decision here is that the parameter ARN drops the leading slash from the name. A
parameter called `/myapp/prod/db-host` has the ARN
`arn:aws:ssm:eu-west-2:111111111111:parameter/myapp/prod/db-host`, with one slash after `parameter`
rather than two. Getting that wrong is the most common way an SSM IAM policy fails, and it fails at
deployment rather than at review. Building the ARN in one place means a policy that works against
this simulation is one that would work on real AWS, and a policy naming the doubled-slash form fails
here instead.

## Entry points

- `sim-ssm.ts` is the main in-memory service object for one account/region scope.
- `index.ts` exports the public SSM simulator API for `@kensio/yulin/ssm`.

A `SimSsm` instance owns a `SimSsmParameterStore` holding its parameters. The simulator is scoped to
an account and region because real parameters are: a parameter ARN names its region, and a parameter
name is unique within one account and region rather than globally.

## Parameter model

Parameter state lives under `parameter/`.

`SimSsmParameter` is the stored resource: its name, its type, its ARN and its versions. The type
belongs to the parameter rather than to a version because real Parameter Store refuses to change it.
Overwriting a `String` parameter as a `StringList` fails with `HierarchyTypeMismatchException`, and
the only way through is to delete the parameter and create a new one.

`SimSsmParameterName` validates a name. This is the part worth getting right, because every rule in
it is a deploy-time failure someone has hit: a hierarchical name without its leading slash, a name
under the reserved `aws` or `ssm` prefix, a hierarchy sixteen levels deep, an inner space. The
length limit needs the account and region, because real Parameter Store counts the ARN prefix
towards the 1011 characters a name may use, so the same name is legal in one region and too long in
another.

`SimSsmParameterName.resourceFor` is the normalization the whole service keys on: the name with any
leading slash dropped. A parameter written as `db-host` and read as `/db-host` is one parameter,
because both name the same ARN, and no IAM policy could tell them apart.

`SimSsmParameterArn` builds the ARN from that resource form. `ssmParameterArnPrefix` is exported
beside it because the name validator and the authorizer both need the prefix without needing a
parameter.

`SimSsmParameterValue` holds one version's value as it is stored. A `StringList` is one
comma-separated string here, as it is on real AWS, rather than an array: handler code that splits it
on commas is exercising the shape AWS would give it. A `SecureString` is the base64 ciphertext,
which is what a read without `WithDecryption` returns.

`simSsmAcceptedConstraints` holds a submitted value against everything its write says about it, before
anything is encrypted or stored. `parameter/validation/` has the allowed pattern and the data types,
`parameter/tier/` decides the tier and its size limit, and `parameter/policy/` reads the policies. The
size limit applies to the submitted plaintext. The ciphertext kept in its place is longer.

`SimSsmParameterPolicySchedule` puts each policy on the background scheduler when its version is
written. A later write or a deletion leaves the task in place, and the task finds that its version is
no longer current and does nothing.

`SimSsmParameterLabels` maps each label to the version number it points at. A label therefore belongs
to one version, and a parameter at the version limit can tell whether its oldest version is held.

`SimSsmParameterEncryption` is the whole of the KMS integration. A standard tier value is encrypted
under the key itself. An advanced tier value is encrypted under a data key, and `SimSsmEnvelope` keeps
the data key's ciphertext beside the value's. These details matter:

- the calls are made as the caller rather than as the service, so under a customer managed key a
  write needs the caller's own `kms:Encrypt` (`kms:GenerateDataKey` for the advanced tier) and a
  decrypting read needs `kms:Decrypt`, each on top of the SSM permission for the parameter;
- they are made through the service as well, carrying `kms:ViaService`, which is what reaches the
  `aws/ssm` managed key at all and keeps it out of reach of anything calling KMS directly. That
  key's statement allows the cryptographic actions to a wildcard principal under its two conditions,
  and Parameter Store satisfies both, so a caller holding `ssm:GetParameter` alone reads the
  decrypted value;
- the parameter's ARN is bound in as the `PARAMETER_ARN` encryption context, as real Parameter Store
  binds it, so a ciphertext moved into another parameter cannot be decrypted there.

Every key problem KMS reports becomes `InvalidKeyId`, carrying the KMS message, which is how real
Parameter Store reports a key that is missing, disabled or pending deletion. An access denial is not
a KMS error and passes through untouched, so a missing `kms:Decrypt` still reads as a denial rather
than a bad key. The default key is the `aws/ssm` alias, and simulated KMS creates the AWS managed key
behind it on first use, which is how one appears in a real account.

`SimSsmParameterSelector` parses the `name:version` and `name:label` forms a request may write. A
parameter name cannot contain a colon, so the first one separates the two parts, and a selector of
only digits is a version while anything else is a label.

`SimSsmParameterPath` is the level of the hierarchy `GetParametersByPath` names. It owns both the
containment rule and the path's own ARN, because the path is what that operation authorizes against.

`SimSsmParameterWriter` is the single path by which a parameter is created or updated. Keeping
creation and overwrite in one collaborator is what stops the two drifting apart on the rules that
only exist where they meet: a name already in use, and a type that cannot change.

## Command handling

AWS SDK-style operations are implemented under `command/`, grouped by the collaborators they share
rather than one class per command, so the `SimSsm` facade stays a delegation:

- `command/parameter/` — the commands, their structural input/output types, the shared output views
  and the shared paging
- `command/authorize/` — the shared IAM authorizer

`SimSsmCommands` builds the commands over the store, the encryption and the authorizer they share.

`command/filter/` reads `ParameterFilters`. The two operations take different keys, and only
`GetParametersByPath` can pick a version, through a `Label` filter.

## Events

`event/` puts Parameter Store's events on the default event bus. `SimSsmEventBus` is the slice of
simulated EventBridge it needs, and `SimAws` supplies it as a function. Reaching EventBridge while SSM
is being constructed would be a cycle.

## Secrets Manager references

`GetParameter` and `GetParameters` read `/aws/reference/secretsmanager/<secret-id>` from Secrets
Manager. `parameter/secret/` holds `SimSsmSecretReference`, which recognises such a name and reads its
selector, and `SimSsmSecretStore`, the slice of simulated Secrets Manager the read needs.
`SimSsmSecretReader` makes the read and reports the secret in the shape of a parameter.

`SimSsmParameterReader` authorizes the reference as a parameter first, then hands it to the secret
reader. The secret is read as the same caller, and Secrets Manager applies its own authorization. The
parameter store never holds a reference, which keeps it out of every listing and out of history.

`SimAws` supplies Secrets Manager as a function, for the same reason it supplies EventBridge as one.

## CloudFormation

`cfn/` creates parameters from `AWS::SSM::Parameter` Resources. `SimCfnSsmParameterProperties` reads
the template properties and `SimCfnSsmParameterCreator` hands them to PutParameter, so a
template-created parameter is the same thing an SDK caller would get.

`SimCfnSsmParameterUpdater` applies a stack update to the deployed parameter. A change to `Name`
replaces the parameter. A change to `Tags` goes through the tag commands, and anything else is an
overwriting PutParameter.

A parameter the template does not name gets one from the stack name and the logical ID, through the
shared `SimCfnGeneratedResourceName`. How much room the name has depends on the Account and Region,
since Parameter Store counts the ARN prefix towards the same allowance, and
`maximumSimSsmParameterNameLength` is where the two agree on the figure.

The one rule that lives in the CloudFormation layer is the type. Real CloudFormation refuses
`SecureString` for this Resource type whatever Parameter Store itself supports, because the plaintext
value would sit in the template, so the refusal belongs to the Resource rather than to the
simulation.

`Ref` and `Fn::GetAtt` behaviour is in `SimSsmParameterCfn`, beside the other services' adapters
under `cloudformation/resource/cfn/`. `Ref` gives the parameter name rather than its ARN, as
`AWS::SSM::Parameter` does on real AWS.

Parameter Store is all this service simulates, so the other `AWS::SSM::*` Resource types are reported
as unsupported and the engine skips them.

As elsewhere, implementation code under `src/` does not import real AWS SDK packages. The structural
command types in `*.command.ts` match the SDK shapes closely enough for callers to pass real SDK
command instances.

## Authorization

`SimSsmAuthorizer` splits requests three ways, as real Parameter Store does:

- operations on a parameter authorize the real IAM action against that parameter's ARN, whether or
  not the parameter exists, because real IAM evaluates a request before the service handles it;
- `GetParametersByPath` authorizes against the path's own ARN, and access to a path is access to
  everything under it, so a parameter that an explicit deny names is still returned by a recursive
  listing of its parent;
- `DescribeParameters` authorizes against `*`, because real Parameter Store gives that action no
  resource-level permissions, so a policy naming individual parameter ARNs grants nothing.

`GetParameters` and `DeleteParameters` authorize each name in the batch, so one name the caller may
not reach fails the whole request rather than being quietly left out of the results.

There is no resource policy support, so cross-account access to a parameter cannot be granted.

## Divergences worth knowing

- Tags live on the parameter, through the shared `SimAwsResourceTags`.
  `simSsmTagConditionIam` gives them to IAM as `aws:ResourceTag/` and `ssm:ResourceTag/`, and
  `simSsmAuthorizePutParameter` asks for `ssm:AddTagsToResource` when `PutParameter` carries any.
- `{{resolve:ssm:...}}` dynamic references resolve here. `cfn/dynamic/` holds the resolver the
  CloudFormation engine reaches through `SimSsm.cfnDynamicReferenceResolver()`. The parameter is
  read through `GetParameter` as the caller deploying the Stack, and a policy denying that read
  fails the Resource. A reference this store cannot answer resolves to a stand-in value and is
  recorded, which is the same best-effort answer an unsupported property gets.
- An `AWS::SSM::Parameter::Value<...>` template parameter is read here too.
  `cfn/parameter/sim-cfn-ssm-parameter-value-reader.ts` holds the reader the CloudFormation engine
  reaches through `SimSsm.cfnParameterValueReader()`, and a name this store cannot answer gets the
  same recorded stand-in value a dynamic reference does.
- `AllowedPattern` is a JavaScript regular expression here and a Java one on AWS.
- A policy acts at the instant it is due, where AWS runs policies from a periodic scan.

The full list is in [docs/services/ssm](../../../docs/services/ssm/).
