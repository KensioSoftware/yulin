# Simulated Cognito user pools implementation

This directory contains the simulated Cognito user pools implementation. Cognito identity pools,
which exchange a token for AWS credentials, are a separate service and are not simulated at all.

The pool, the app client, the users and groups in it, self-service sign-up, the second factors a
user registers, the sign-in flows on both sides of the API, the domain and identity providers a
federated sign-in runs through, the password reset a user goes through when it cannot sign in, the
messages it would have sent, the passkeys a user registers and signs in with, the tokens it issues
and the authorizer are all here. SRP and device tracking are not, and managed login's own pages are
approximated rather than served as they are.

## Entry points

- `sim-cognito-identity-provider.ts` is the main in-memory service object for one account/region
  scope. It holds the wiring the whole service is built from and the simulator's own accessors, and
  extends `sim-cognito-user-pools.ts`, which holds the pool operations, and extends
  `sim-cognito-app-clients.ts`, which holds the app client ones, and extends
  `sim-cognito-federation.ts`,
  which holds the domain and identity provider ones and the three hosted endpoints, and extends
  `sim-cognito-user-directory.ts`, which holds the user and group ones and extends
  `sim-cognito-user-factors.ts`, which holds the operations a signed-in user performs on itself, and
  extends `sim-cognito-authentication.ts`, which holds signing in and signing out. A caller sees one
  service object, as the real API is one service; the split is because a pool's settings, a pool's
  contents, what a user registers for itself, where it is signed in at and authenticating against it
  are separate concerns, and one class holding all of them had outgrown reading in one sitting.
- `index.ts` exports the public Cognito simulator API for `@kensio/yulin/cognito`.

A `SimCognitoIdentityProvider` instance owns a `SimCognitoUserPoolStore` holding its pools. The
simulator is scoped to an account and region because real pools are: a pool id names its region, and
a pool in one region cannot be reached from another.

## Pool and app client model

Pool state lives under `user-pool/`, and app client state under `user-pool/client/`.

`SimCognitoUserPool` is the stored resource: its id, its ARN, its settings, and its app clients. The
pool owns the clients rather than a separate store owning them, because that is where they live on
real Cognito: deleting a pool takes its clients with it, and a client id means nothing outside the
pool that issued it.

`SimCognitoUserPoolSettings` holds the settings a request can change: the password policy, the
deletion protection, whether users may sign themselves up, what confirming a sign-up verifies, the
attributes the pool holds on a user, the Lambda triggers the pool runs, whether it asks for a second
factor, how it recovers an account, and what its messages say. `CreateUserPool` and `UpdateUserPool` both
build one out of their own request, and an update swaps the pool's for it. That is what makes an
update replace rather than merge, and it is where the pool's `LastModifiedDate` moves. Each takes the
operation name, so a refusal from inside the settings names the request it came from. The schema and
the attributes the pool signs users in by are the settings an update cannot replace, so
`keepCreationSettingsOf` carries them onto the settings replacing them, as it has to: only
`CreateUserPool` declares either.

`SimCognitoUsernameAttributes` is what a pool signs its users in by, from its `UsernameAttributes`.
A pool that names one generates a UUID username for each new user and puts the value the request
called the username into that attribute, which is what real Cognito stores. It also resolves the
address back to the user, which `SimCognitoUserStore` asks it to do for every lookup, so an admin
operation or a sign-in naming the address reaches the same user the generated username reaches.
`SimCognitoSignInAttribute` beside it is one such attribute, and holds the form its values take.

`SimCognitoUserPoolMfa` under `user-pool/mfa/` is the multi-factor authentication one pool is
configured for: a `SimCognitoMfaConfiguration`, which is whether it challenges, and the factors
behind it. It is one of the settings because `CreateUserPool` and `UpdateUserPool` both carry the
configuration, and it is the one setting an update does not wholly replace: only
`SetUserPoolMfaConfig` says which factors a challenge could use, and it changes them in place, so
`keepFactorsOf` carries them onto the settings replacing them, as real Cognito keeps them.

A sign-in reads this to decide whether the user owes a second factor, through
`simCognitoChallengeFactor`, which also refuses the two sign-ins real Cognito answers with a
challenge this simulation does not issue: a user of an `ON` pool with no factor, which gets
`MFA_SETUP` there, and a user with both factors enabled and neither preferred, which gets
`SELECT_MFA_TYPE`. The wording an SMS factor carries is held to the same rules as the verification
wording, through `requireSimCognitoVerificationWording`, because it is a message with a code in it
either way.

`makeSimCognitoUserPoolId` builds the `<region>_<nine characters>` form. The region is part of the id
rather than decoration: SDK code splits a pool id on the underscore to work out which region to talk
to, and the token issuer URL is built from it the same way.

`SimCognitoUserPoolArn` is the ARN, which is the pool id after `userpool/`. It is the resource every
Cognito IAM policy is written against, app client operations included, because an app client has no
ARN of its own.

`SimCognitoPasswordPolicy` applies the defaults real Cognito applies when a request says nothing:
eight characters, with an uppercase letter, a lowercase letter, a number and a symbol each required.
`SimCognitoPasswordCheck` is what applies it to a password. The two are separate because the policy
is part of the pool's state and the checking is not, and because `AdminCreateUser`,
`AdminSetUserPassword` and `ConfirmForgotPassword` all need the same check.

`SimCognitoExplicitAuthFlows` validates the authentication flows an app client supports. The values
are checked rather than stored as written, because a typo in a flow name would otherwise turn into a
puzzling sign-in failure much later, and the legacy and `ALLOW_` prefixed flows cannot be mixed, as
real Cognito refuses to mix them.

`SimCognitoPreventUserExistenceErrors` is the setting that decides whether a sign-in naming an
unknown user says so or is refused the way a wrong password is. It is honoured rather than picked,
because a test asserting the generic refusal against a client that actually leaks user existence is
asserting the wrong thing. The API default is `LEGACY`, which leaks it, and the console applies
`ENABLED` to a client made there.

`SimCognitoTokenValidity` and `SimCognitoTokenLifetime` resolve the three token lifetimes. A validity
is a number in a unit, and the two arrive in separate request inputs, so the same `1` means an hour
for an access token and a day for a refresh token. Resolving both into seconds in one place is what
stops the pairing being got wrong when tokens are actually issued.

`SimCognitoUserPoolClientSettings` holds the properties a request can set: the name, the
authentication flows, `PreventUserExistenceErrors`, the token validities, and the two managed login
settings that are reported back without being acted on. `CreateUserPoolClient` builds one from its
request and `UpdateUserPoolClient` builds a fresh one and replaces what the client had, so a setting
an update leaves out goes back to the default a create would have given it. That is what real
Cognito does. `ClientName` is the exception the command applies: a client has to have a name and
`CreateUserPoolClient` requires one, so there is no default to reset to and an update naming none
keeps the name the client has.

`SimCognitoOAuthSettings` holds what an app client may do at the pool's hosted domain: whether it is
an authorization server client at all, which grant and scopes it may ask for, which URLs it may send
a browser back to, and which identity providers it may sign a user in through. Each of those is what
the authorize and token endpoints check a request against, so they live together rather than beside
the settings the API sign-ins read. `AllowedOAuthFlowsUserPoolClient` gates the rest, as it does on
real Cognito.

`makeSimCognitoClientSecret` generates a client secret, and only a client created with
`GenerateSecret` gets one. A public client has no secret at all rather than an empty one, which is
what makes code computing a `SECRET_HASH` fail on the client it should fail on. The secret is not
one of the settings, so an update leaves it alone, as real Cognito does with no `GenerateSecret`
input on `UpdateUserPoolClient`.

## User model

User state lives under `user-pool/user/`, and the pool owns its users for the same reason it owns
its app clients: deleting a pool takes them with it, and a username means nothing outside the pool
holding it.

`SimCognitoUser` is the stored user: its username, its `sub`, its attributes, its status, whether it
is enabled and the password it signs in with. The `sub` is a fresh UUID rather than anything derived
from the username, because that is the difference most code gets wrong. The password is checked
against the pool's policy when it is set, and held as a `SimCognitoUserPassword` that answers
whether a candidate matches and exposes nothing, the same modelling choice simulated KMS key
material makes.

`SimCognitoUserStatus` holds the statuses this simulation can reach, and the transitions between
them. `AdminCreateUser` leaves a user in `FORCE_CHANGE_PASSWORD`, and only a permanent password
reaches `CONFIRMED`. `SignUp` leaves a user in `UNCONFIRMED`, and `ConfirmSignUp`,
`AdminConfirmSignUp` or a permanent password reaches `CONFIRMED` from there.
`AdminResetUserPassword` leaves a user in `RESET_REQUIRED`, and `ConfirmForgotPassword` is the way
out. `ARCHIVED`, `COMPROMISED` and `UNKNOWN` belong to threat protection and to retired accounts. Neither
is simulated.

`SimCognitoUserPasswordReset` under `user-pool/user/` is the reset one user can go through. It
issues the code, checks the code and moves the user, working through callbacks the user hands it,
the way `SimCognitoUserMfa` does. The code it issues is the one `SimCognitoUserConfirmation` holds,
because a user has one code outstanding at a time and a reset code and a sign-up code are the same
six digits.

`SimCognitoUserMfa` under `user-pool/user/mfa/` is the second factors one user has registered: the
software token secret it is registering, the one it has registered, which factors are enabled and
which is preferred. It is the user's own state rather than the pool's, because the pool decides what
it offers and the user decides what it has. `SetUserMFAPreference` is what enables a factor, and
verifying a token only registers it. `challengeFactor` is what a sign-in reads: the preferred
factor, or the single enabled one where the user named no preference.

`SimCognitoUserWebAuthn` under `user-pool/user/web-authn/` is the passkeys one user has registered,
and the registration it is part way through. A passkey is a first factor, so it sits beside
`SimCognitoUserMfa` rather than inside it, which is where real Cognito puts it too: the pool's
`AllowedFirstAuthFactors` decide whether one can be presented and its `WebAuthnConfiguration`
decides what it is registered against. `SimCognitoWebAuthnCredential` is one registered passkey as
the pool holds it, which is the public half. `sim-cognito-web-authn-authenticator.ts` stands in for
the user's own phone or laptop and makes the credential a browser would have handed back.

`sim-cognito-web-authn-signing.ts` does the cryptography, `sim-cognito-web-authn-ceremony.ts` reads
a credential a request carried, and `sim-cognito-web-authn-client-data.ts` holds it to the challenge
the pool issued and the origin it was collected at. The key pairs are real ECDSA pairs over P-256,
and the public half travels in the credential as base64url of its SubjectPublicKeyInfo, where a
browser's own `PublicKeyCredential.toJSON()` puts it.

`SimCognitoSoftwareToken` is one shared secret, and `sim-cognito-totp.ts` computes the code from it.
The codes are real RFC 6238 time-based one-time passwords rather than a stand-in, so an
authenticator library handed the `SecretCode` produces codes this accepts, and a secret from another
registration is refused. A code either side of the current thirty-second step is accepted, which is
what stops a code computed a moment before the request being refused for crossing a step boundary.

`SimCognitoConfirmationCode` is the six-digit code a user is issued. A user gets one when it is
constructed `UNCONFIRMED` and when it is moved to `RESET_REQUIRED`, spends it when it leaves that
status, and `ResendConfirmationCode` and `ForgotPassword` each replace it with another rather than
sending the same one again. The code is readable, through
`SimCognitoUserPool.confirmationCode`, which real Cognito never allows. A code expires on the
simulated clock, 24 hours after a sign-up issued it and an hour after a reset did.

`SimCognitoAdminCreateUserConfig` is whether users may sign themselves up, and
`SimCognitoAutoVerifiedAttributes` is what confirming a sign-up marks verified. Both are pool state
rather than settings accepted and ignored: `AllowAdminCreateUserOnly: true` is what a CDK `UserPool`
without `selfSignUpEnabled` emits, and a simulation that took `SignUp` against such a pool would
pass code that a deployment refuses.

`SimCognitoUserAttributes` holds one user's attributes and checks every write against the pool's
schema: whether the pool has the attribute at all, what kind of value it holds, how long or how
large that value may be, and whether a user that already has it may be given another. `sub` is
refused before the schema is consulted, and lives on the user rather than among its attributes,
because Cognito allocates it and a request cannot set it.

## Schema model

Schema state lives under `user-pool/schema/`, and hangs off the pool's settings because a pool's
`Schema` arrives with the rest of its `CreateUserPool` request.

`SimCognitoUserPoolSchema` is the whole schema: the standard attributes every pool has, and the ones
the request declared over them. A declaration naming a standard attribute redeclares that one, which
is how a pool makes `email` required, and a declaration naming anything else becomes a `custom:`
attribute. Cognito adds that prefix itself, so a declaration carrying one is refused rather than
written as `custom:custom:userId` here and on AWS alike.

`SimCognitoSchemaAttribute` is one attribute of it, and is where the declarations real Cognito
refuses are refused: a `Required` custom attribute, a `DeveloperOnlyAttribute`, a name longer than
Cognito allows, and an attribute type it does not have. `SimCognitoAttributeDataType` and
`SimCognitoAttributeConstraints` are what a value is held to. Both are checked on the way in rather
than reported later, because an attribute Cognito would have refused is one an application reads
back here and not from a deployment.

`simCognitoStandardAttributes` is the standard schema as data, with the types and bounds real
Cognito gives each attribute. `sub` is among them, as `DescribeUserPool` reports it, and is the one
the schema keeps out of what a user has to be created with.

The schema is fixed once the pool exists. `UpdateUserPool` has no `Schema` input on real Cognito, so
one is refused, and the settings an update builds take the schema of the settings they replace
rather than dropping the pool back to the standard attributes.

`SimCognitoUserStore` keys users by username. It also finds one by its `sub`, which real Cognito
takes as the `Username` of an operation. A sign-in refuses a match made only that way.

`SimCognitoUserAttributeVerification` holds what a user has still to verify: the code for its
`email` or `phone_number`, and the value waiting to replace the current one where the pool's
`SimCognitoAttributeUpdateSettings` keeps the original. `SimCognitoAttributeUpdate` applies an
update for `UpdateUserAttributes` and `AdminUpdateUserAttributes` alike. It asks a
`SimCognitoContactChange` for each of the two attributes what to write, what to hold back and
whether a code goes out.

`SimCognitoIdentifier` is the form a username and a group name share: required, at most 128
characters, and no whitespace. Cognito gives both the same rule, so it lives in one place and
`requireSimCognitoUsername` and `requireSimCognitoGroupName` each name their own field in the
refusal.

## Domain and identity provider model

Domain state lives under `user-pool/domain/`, and identity provider state under `user-pool/idp/`.
Both hang off `SimCognitoPoolAuth` rather than off the pool directly, because both are part of how a
pool is signed in at: a domain is where a browser signs in, and a provider is who it signs in with.

`SimCognitoDomainName` is the domain string and the hostname it is served on. A prefix and a custom
domain are checked differently, and it is the request rather than the value that says which was
asked for: a `CustomDomainConfig` is what makes a domain custom. The reserved words a prefix cannot
contain are checked, because real Cognito refuses those and a pool deployed with one would fail on
the way to AWS rather than here.

`SimCognitoUserPoolDomain` is the stored domain. It answers on two hostnames, the real AWS one and
the local one serving rewrites it to, so a request naming either finds it.
`SimCognitoDomainRegistry` in `registry/` indexes domains across every Account and Region, which is
where the uniqueness of a domain string comes from and how a served request finds the pool behind a
hostname. It implements `SimAwsServiceHosts`, which is what Route53 resolution asks about a hostname
no pattern recognises, and is how a custom domain is reached at all.

`SimCognitoUserPoolIdentityProvider` is one configured provider. On real Cognito it holds the
credentials the pool signs users in with at Google; here it holds the user signed in at the
provider, which `signInAs` puts there. Nothing calls an external directory, so that stands in for
everything that happens at one. The configuration is validated for presence all the same, in
`SimCognitoProviderType` and `SimCognitoProviderDetails`, so a provider that could not have been
created on real AWS is not created here.

`SimCognitoAttributeMapping` is what a provider's claims become on the pool user. The key is the
pool attribute and the value is the provider's claim, which is the direction real Cognito reads it
in and the one most easily got backwards. A mapping is checked against the pool's schema, so a
`custom:` attribute the pool declared is as good a target as a standard one, and a mapping onto an
attribute the pool does not hold is refused where it is written rather than during a sign-in much
later.

`SimCognitoFederatedSignIn` is what links an external subject to a pool user, building the
`<ProviderName>_<subject>` username real Cognito builds. That username is what makes the same
subject signing in twice reach the same user. `SimCognitoFederatedIdentity` is where the user came
from, reported as a JSON `identities` attribute and as an `identities` token claim, which are the
two shapes real Cognito reports it in.

## Hosted endpoints

`command/hosted/` holds the three endpoints a domain serves, `serve/page/` holds the pages managed
login answers a browser with, and `serve/sim-cognito-domain-controller.ts` is the HTTP side of both.
They are not SDK commands and authorize no IAM caller: a browser and an
application's own server hold no AWS credentials, in the same way an `InitiateAuth` caller holds
none. What the token endpoint authenticates instead is the app client: one with a secret presents
it, in a basic authorization header or in the body, and a public client presents its client id and
binds the grant with PKCE.

`SimCognitoAuthorizeEndpoint` signs a user in and answers with the redirect back to the
application. `SimCognitoHostedSignIn` is what decides which sign-in a request asked for. One naming
an identity provider goes through `SimCognitoFederatedSignIn`. One carrying a `username` and a
`password` goes through `SimCognitoHostedPasswordSignIn`, which checks them with the checks
`InitiateAuth` makes. One asking for a passkey goes through `SimCognitoHostedPasskeySignIn`, which
takes two requests: the first is refused with `SimCognitoPasskeyRequired` carrying the challenge the
pool issued, and the second presents the credential answering it. A request carrying none of them is
refused with `SimCognitoManagedLoginRequired`. Those two refusals are the ones the serving layer
answers with a page rather than with an error. `SimCognitoTokenEndpoint` exchanges the code,
through the pool's own token issuer rather than anything of its own, so a hosted sign-in and an API
sign-in issue the same tokens and run the same `PreTokenGeneration` trigger.

`SimCognitoOAuthError` is what both refuse with, because an OAuth error is a code and a description
rather than an API exception. Whether a refusal can be redirected back to the application is part of
the error: real Cognito redirects one only once the request has shown it knows a redirect URI the
app client registered, and doing otherwise would be an open redirect.

`SimCognitoAuthorizationCode` and its store live under `user-pool/auth/`, beside the challenge
sessions, because a code is the same kind of thing: a sign-in part way through, single use, and
worth nothing to anyone else.

## Message model

Message state lives under `user-pool/message/`, and the pool owns the messages it would have sent
the way it owns its users.

`SimCognitoSentMessage` is one recorded message: who it was for, where it would have gone, by which
medium, what it said and what the pool was doing when it sent it. `SimCognitoSentMessageStore` holds
them in order, and `SimCognitoUserPool.sentMessages` is where a test reads them. A pool
whose `EmailConfiguration` names `DEVELOPER` also sends its emails through simulated SES.

`SimCognitoPoolMessenger` is what the sign-up and user commands ask to send. It resolves where the
message goes, runs the pool's `CustomMessage` trigger, and records what is left. The steps are
separate collaborators because each is a different question: `SimCognitoMessageDelivery` is where
and by what medium, `simCognitoOccasionWording` is what the pool says, `SimCognitoCustomMessage` is
what a handler said instead, and `SimCognitoMessagePlaceholders` fills in the code and the username
last, so that what a handler wrote carries them too.

`SimCognitoVerificationMessages` is the wording a pool was created with. It is a pool setting rather
than a value accepted and reported, because the recorded message is what it says.
`VerificationMessageTemplate` wins over the three older inputs, each of which fills in what the
template left out. Confirming by link is refused in
`SimCognitoUnsimulatedUserPoolMessaging` instead, so what reaches the settings is always wording for
a code.

`SimCognitoMessageOccasion` is the three occasions a message is sent on, in the vocabulary a
recorded message reports. `SimCognitoTriggerOccasion.customMessage` turns one into the trigger
occasion the handler is invoked for, so the record keeps its own names and the event keeps Cognito's.

## Group model

Group state lives under `user-pool/group/`, and the pool owns its groups the way it owns its users.

`SimCognitoGroup` holds the group's properties and its members. Membership lives on the group rather
than on the user because that is the direction deletion runs: deleting a group takes the membership
with it and leaves the users alone. Deleting a user is the other way round, so `SimCognitoUserPool`
sweeps the group store when a user goes, and no group is left holding a member the pool cannot
describe.

`SimCognitoGroupSettings` validates the three properties a request can set: the description, the
precedence and the role ARN. `UpdateGroup` builds a fresh one and replaces what the group had, so an
omitted property is cleared. Real Cognito does not document whether it replaces or merges, and a
request naming every property behaves the same either way, which is what the refusal to guess pushes
callers towards.

`SimCognitoGroupStore.forUser` is where precedence ordering happens: lowest value first, groups with
no precedence last, and groups sharing one in creation order. That is the order the `cognito:groups`
claim uses, so `AdminListGroupsForUser` reads the same way the claim does.

## Token model

Token state lives under `user-pool/token/`.

`SimCognitoSigningKey` holds a real RSA key pair generated with `node:crypto`, and signs real RS256
JWTs. Each pool has its own, as each real pool does, so a token from one pool carries a signature
another pool's JWKS cannot verify. A pool generates its key the first time it signs or publishes
one, rather than when it is created, because 2048-bit generation takes long enough to notice and
most pools in a suite never sign anything. Nothing is written to disk and no key material is in the
repository.

`SimCognitoIdToken` and `SimCognitoAccessToken` build the claims of each token, and
`SimCognitoSharedTokenClaims` builds what both carry. They are separate because the difference
between them is the point: an id token has `aud`, `cognito:username` and the user's attributes, and
an access token has `client_id`, `username` and a `scope`. Code reading the wrong one for a claim
fails here the way it fails in production.

`SimCognitoTokenIssuer` ties them together and takes every timestamp from the injectable clock, so a
sign-in in the simulated past produces a token a verifier already considers expired. It also mints
the refresh token, which is an opaque string rather than a JWT, as it is on real Cognito. `issue`
hands out all three tokens and `reissue` signs a new access and id token for a refresh, which is the
difference `REFRESH_TOKEN_AUTH` answers with. Everything it issues is recorded on the pool, because
the pool is what a refresh or a sign-out presents a token back to.

The pool's `PreTokenGeneration` trigger runs from the issuer, because that is where a token's claims
are settled, and it runs from `reissue` as well as from `issue`: real Cognito fires it on a refresh
too, and a simulation that only fired it on a first sign-in would let a claim the handler has since
changed survive one. Each caller says which occasion it is issuing for, which is what becomes the
handler's `triggerSource`.

`SimCognitoClaimsOverrideReader` reads what the handler wrote into `response.claimsOverrideDetails`
and answers with a `SimCognitoClaimsOverride`, which is what applies the changes to a claim set. A
pool with no such trigger produces an empty override rather than nothing, so the issuer applies one
either way. `sim-cognito-reserved-claims.ts` holds the claims a handler may not name. Refusing those is a
deliberate divergence: real Cognito drops the override without saying so, and a handler that appears
to work here and does nothing deployed is the failure worth catching. The claim changes reach the id
token, and the group override reaches the access token as well, which is the one change a `V1_0`
event makes to one.

## CloudFormation resources

`cfn/` creates `AWS::Cognito::UserPool`, `AWS::Cognito::UserPoolClient`,
`AWS::Cognito::UserPoolGroup`, `AWS::Cognito::UserPoolDomain` and
`AWS::Cognito::UserPoolIdentityProvider`, one creator per type behind
`SimCognitoCfnResourceFactory`. Each creator goes through the ordinary Command rather than
constructing the model, so a deployed pool is the same thing an SDK caller would have got. A
Command refusal fails the stack with the Resource's logical ID in front of it.

A properties class per type turns the template's properties into that Command's input.
`UserPoolName` is the one property whose CloudFormation name differs from the API's `PoolName`.
`SimCfnCognitoPropertyParser` and the `SimCfnCognitoValueParser` it extends read the property
shapes, accepting the quoted forms CloudFormation carries numbers and booleans in.

Each type states the properties it simulates, and every other property is recorded against the
Resource and left out of what is created. That is an allow-list rather than a list of
known-unsimulated properties, because CloudFormation has properties the Cognito API does not, and
those would otherwise be dropped on the way to a Command that has nowhere to record them.

A property never reaches the Command it would have been refused by, because the allow-list drops it
first. What the record says about it comes from the Command anyway.
`simCognitoUnsimulatedPoolMessaging` and `simCognitoUnsimulatedClientOptions` hold what each refused
input would have done on AWS, `SimCognitoUnsimulatedInput` builds the refusal from it and
`SimCfnCognitoPropertyParser` builds the ignored-property reason from the same phrase. A template's
`EmailConfiguration` is recorded in the sentence `CreateUserPool` refuses the same input with.

The Resource is still created without it. Failing a stack over one property would take every other
Resource in the template with it. A pool missing a delivery configuration says so on the record, and
a stack that never deployed says nothing at all.

`SimCfnCognitoUserPoolSchema` reads the `Schema` property a CDK `UserPool` emits for its
`customAttributes` and `standardAttributes`. It passes the declarations on rather than judging them,
so a template asking for an attribute AWS would refuse fails the stack with the words
`CreateUserPool` would have given an SDK caller. Bounds written as numbers in a template are passed
on as the strings the Cognito API carries them in.

`MfaConfiguration` and `EnabledMfas` are the two that do not reach `CreateUserPool` at all.
`SimCfnCognitoUserPoolCreator` sets them in a `SetUserPoolMfaConfig` call once the pool exists,
which is the shape real CloudFormation deploys them in: a stack declaring MFA needs
`cognito-idp:SetUserPoolMfaConfig` on its execution role for exactly that reason.
`SimCfnCognitoUserPoolMfa` turns the template's factor names into the configurations that Command
takes, so which of them are simulated is decided in one place rather than two. A template asking
for no MFA makes no second call, here or on real AWS.

A property whose only accepted value is one particular value counts as simulated at this layer and
is judged by the Command that receives it, so the value is judged in one place rather than two.
`SimCognitoUnsimulatedInput` compares the string or the boolean it was given. What each Command
accepts and why is in the doc comments on `SimCognitoUnsimulatedUserPoolFeatures` and
`SimCognitoUnsimulatedUserPoolMessaging`. The values a client was created with are kept in
`SimCognitoUnsimulatedClientSettings`, which exists only so a described client reports back what
its request set.

`AccountRecoverySetting` is read rather than compared. `SimCfnCognitoAccountRecovery` parses the
template's mechanisms and `SimCognitoAccountRecovery` holds them on the pool, refusing a setting
outside the shape Cognito states for it. Nothing reads them back out. `ForgotPassword` picks its
destination from the pool's `AutoVerifiedAttributes` (the address a sign-up code goes to), leaving
the mechanisms a pool ranked with nothing to decide. The pool records what it was asked for, and a
described pool reports it.

`UserPoolName` and `ClientName` are both optional, and a CDK `UserPool` construct emits neither,
while both creation Commands require a name. `SimCfnCognitoGeneratedName` generates one from the
stack name and the logical ID. One class covers both because Cognito gives a pool and a client the
same name rules.

`Ref` and `Fn::GetAtt` live in `cloudformation/resource/cfn/cognito/`, one adapter per Resource
type, rather than on the service objects.

## Served pool endpoints

`serve/` holds the localhost HTTP side. A request that arrived at a hosted domain's hostname is
answered by `SimCognitoDomainController`, and everything else is one of the endpoints real Cognito
serves without any authentication: `/<userPoolId>/.well-known/jwks.json` and
`/<userPoolId>/.well-known/openid-configuration`. `SimCognitoServiceController` is the controller the
serving layer dispatches to, `SimCognitoOpenIdConfiguration` builds the discovery document, and
`SimCognitoEndpointResponse` builds the responses. The Cognito API itself is not served: an SDK
client reaches the simulator through `SimSdk`.

The same two documents answer a simulated Lambda that asks for them at
`cognito-idp.<region>.amazonaws.com`, which is the URL `CognitoJwtVerifier` builds from a pool id.
Sim Lambda's outbound HTTP rewrites that endpoint to the local hostname and routes the request here
(see `src/service/lambda/README.md`).

`serve/page/` under it is the managed login pages. `SimCognitoPageMarkup` is the HTML they are built
from, `simCognitoPageStyle` is the stylesheet it writes into every page, `SimCognitoPageForm` is one
request read as the form it fetched or posted, and `SimCognitoManagedLogin` is what
`SimCognitoDomainEndpoints` hands a page request to. The five pages
are `SimCognitoSignInPage`, `SimCognitoSignUpPage`, `SimCognitoConfirmPage`,
`SimCognitoForgotPasswordPage` and `SimCognitoResetPasswordPage`, and the last four call `SignUp`,
`ConfirmSignUp`, `ResendConfirmationCode`, `ForgotPassword` and `ConfirmForgotPassword` as an
application would. `simCognitoPagePaths` is the set `SimCognitoDomainEndpoints` routes by, and the
sign-in form is absent from it because the authorize endpoint is what answers with that one. A
refusal a person can act on is rendered back onto the form they posted, and one the application
caused is answered as any other authorize refusal is.

`/<userPoolId>/messages` is served alongside them, and real Cognito has no such endpoint. It is the
serving side of `SimCognitoUserPool.sentMessages`, so a browser or a curl can read what a pool would
have sent during local development, and it is a divergence for the same reason that accessor is one.

`serve/sim-cognito-web-acl-inspection.ts` puts a request to whatever web ACL is in front of the
pool, before the endpoint answers and before the method is judged. `AssociateWebACL` on the WAFv2
side is what puts one there, named by the pool ARN. `SimCognitoIdentityProvider.webAcls()` is where the serving layer
reaches it. `simCognitoPoolScope` resolves the pool's own Account and Region first, because a
request finds a pool by hostname or by id and both of those leave the scope open. The two
`.well-known` documents are covered along with the hosted domain, since AWS WAF inspects every user
pool endpoint. The messages listing is left alone, because real Cognito has no such endpoint for a
web ACL on AWS to cover.

The request body is withheld from the web ACL. Cognito forwards the headers and the path of a
managed login request to AWS WAF and none of its body. A `ByteMatchStatement` on `Body` therefore
inspects an empty field here, and a rule has nowhere to read a username or a password from.

The request hostname is `cognito-idp.<region>`, which names the regional endpoint rather than one
pool, so the pool id comes from the path. That id says nothing about the Account that owns the pool,
so `SimCognitoUserPoolRegistry` in `registry/` indexes pools across every Account and Region of one
simulation, in the same way `SimLambdaUrlRegistry` indexes Function URL ids. It is also what pool
ids are allocated against, so no two Accounts can hold the same one.

## Authentication model

Sign-in state lives under `user-pool/auth/`.

`SimCognitoPoolAuth` is a pool's authentication state: the sign-ins part way through it, and the
tokens the finished ones handed out. The two live together because signing a user out reaches both,
and because keeping them here leaves `SimCognitoUserPool` as what it is elsewhere, a resource
holding its contents.

`SimCognitoAuthSession` is what an unfinished authentication carries between the request that started
it and the response that completes it. A session is opaque, single use, tied to its user, its app
client and the one challenge it was issued for, and lasts the app client's `AuthSessionValidity`.
`SimCognitoAuthSessionValidity` under `user-pool/client/` is that setting, three minutes on a client
that asked for none. A session settles its own expiry when it is issued, so an app client updated
mid-sign-in leaves the deadline of a challenge already issued where it was.
It also holds the code an `SMS_MFA` challenge texted, because that code belongs to that challenge:
it goes when the session goes.

`SimCognitoManagedLoginSession` is the other kind of session, and the two are easy to confuse. An
auth session is one authentication part way through, and a managed login session is a browser that
has finished one. It lives in `SimCognitoManagedLoginSessionStore`, is keyed by the value the
`cognito` cookie carries, belongs to the pool's domain rather than to an app client, and lasts the
hour real Cognito gives one. `SimCognitoBrowserSession` is what starts and reuses it from the
authorize endpoint. Signing a user out globally leaves it alone, and `/logout` ends it, which is
what real Cognito does with each.

`SimCognitoIssuedToken` is a token the pool has handed out, and `SimCognitoIssuedTokenStore` holds
them. A refresh token is kept because the pool is what exchanges it later, and an access token
because the pool is what a sign-out presents one to. Signing a user out forgets both kinds, which is
what makes a later refresh fail: real Cognito revokes a signed-out user's tokens rather than waiting
for them to run out. Deleting a user does the same, so no token outlives the user it names.

`SimCognitoUserPoolStore.requireClient` and `.requireAccessToken` are the scope-wide lookups the
client-side operations need. `InitiateAuth` names an app client and no pool, and `GlobalSignOut`
names neither, so the client id and the access token are what find the pool.

`requireSimCognitoSecretHash` checks the `SECRET_HASH` a client with a secret has to send, computed
the way the AWS SDKs compute it. Checking it is what makes a test notice a client secret it forgot to
use.

`SimCognitoUserPassword` holds what a user signs in with. It answers whether a candidate matches and
nothing exposes it, the same modelling choice simulated KMS key material makes.

## Lambda trigger model

Trigger state and the running of a trigger live under `user-pool/trigger/`.

`SimCognitoLambdaConfig` is the `LambdaConfig` a pool was created or updated with. It holds the
function ARN each trigger names and resolves nothing, so a pool can be created before the function
it names, and a function deleted afterwards fails the request rather than having silently broken the
pool. Every `LambdaConfig` key this simulation does not run is refused there, naming the trigger,
because a pool that accepted one would never call the function the template named.

`SimCognitoTriggerOccasion` is a trigger paired with the `triggerSource` of one occasion it fires
on. The two are not the same thing: `PreSignUp` fires both on `SignUp` and on `AdminCreateUser`, and
a handler tells them apart by the source. Pairing them in a value object is what stops a source
being derived from a trigger name, which would only work while every trigger had one.

`SimCognitoUserPoolTriggers` runs them. A pool with no trigger for the occasion runs nothing and
costs a map lookup. A pool with one checks the function's resource policy, invokes it, waits, and
refuses what came back unless it is the event the handler was given. The policy is checked on every
invocation rather than remembered, because a permission revoked afterwards stops the trigger on real
Cognito too.

`SimCognitoTriggerEvent` and `SimCognitoTriggerRequest` build the event document, which is the real
shape down to the `response` a `PreSignUp` handler is sent with its three flags already set to
false. `SimCognitoTriggerContext` is what an operation hands them: the pool, the user, the app
client where there is one, and the client metadata and validation data the request carried.

`SimCognitoPreSignUpResponse` reads what a `PreSignUp` handler answered, and
`SimCognitoCustomMessage` reads what a `CustomMessage` one wrote. Those are the two triggers whose
response is read at all, and both read a dropped response as a handler having asked for nothing.
`PreSignUp` is lenient beyond that, in the same way real Cognito is, because anything but `true` is
no. `CustomMessage` is not: a message that is not a string is refused rather than rendered into what
the pool records.

`SimCognitoCustomAuthTriggers` runs the three triggers of the `CUSTOM_AUTH` flow. The first request
(`SimCognitoCustomAuthSignIn`) and every answer after it (`SimCognitoCustomChallengeResponse`) end in
`SimCognitoCustomChallenge.next`, which asks `DefineAuthChallenge` what to do. The answered
challenges and the private parameters travel on the `SimCognitoAuthSession`, in its
`SimCognitoCustomAuthProgress`.

`SimAwsCognitoTriggerFunctions` is the bridge to simulated Lambda, and
`SimCognitoNoTriggerFunctions` is what a standalone `SimCognitoIdentityProvider` gets instead. The
functions come from the whole simulation rather than from the pool's own scope, because a
`LambdaConfig` names a function by ARN and that ARN can name any Account and Region. That ARN may
carry a version or alias qualifier, resolved through `getSimFunctionTarget` when the trigger fires,
so the pool is free to name a version published after it was created. The alias is what the
invocation is authorized against and the version behind it is what runs.

## Command handling

AWS SDK-style operations are implemented under `command/`, grouped by the collaborators they share
rather than one class per command, so the `SimCognitoIdentityProvider` facade stays a delegation:

- `command/user-pool/`: the pool commands, their structural input/output types and their output
  views, with the two that set and read a pool's MFA kept apart in
  `SimCognitoUserPoolMfaCommands`, because what they act on is not one of the pool's settings
- `command/client/`: the same for app clients
- `command/user/`: the same for users, split between the commands that create, read and delete one,
  the commands that change one afterwards, the commands a user signs itself up with, the commands
  that register a second factor for one, and the four that register and manage its passkeys. The sign-up ones resolve their pool through an app
  client id the way the client-side sign-in commands do, so they share `SimCognitoAuthResolver` with
  them, and the ones a signed-in user performs on itself resolve theirs through
  `SimCognitoTokenUser`, which is what `SimCognitoRequestResolver` is for an administrative request:
  the access token says both who the caller is and which pool the request is for
- `command/group/`: the same for groups, split between the commands that act on a group and the
  commands that move users in and out of one
- `command/auth/`: the four sign-in operations and the two sign-out ones, the flow and challenge
  names they accept, and the parameters they read
- `command/authorize/`: the shared IAM authorizer
- `command/sim-cognito-page.ts`: the paging every listing shares, which takes the names of the
  inputs it is reading because `ListUsers` calls its page size `Limit` and its token
  `PaginationToken`, while the group listings call theirs `Limit` and `NextToken`
- `command/sim-cognito-commands.ts`: builds the command handlers with the authorizer, pool store
  and clock they share, so the service facade stays delegation. The authentication ones are built by
  `command/auth/sim-cognito-auth-commands.ts`, because the collaborators they share are theirs alone

The four sign-in commands are thin because the parts they share are collaborators.
`SimCognitoAuthFlow` knows a flow's name, the `ExplicitAuthFlows` entry that opens it and the legacy
entry it replaced; `SimCognitoAuthFlows` is the set one entry point runs, which is why
`ADMIN_USER_PASSWORD_AUTH` is refused for `InitiateAuth` as it is on real Cognito.
`SimCognitoAuthFlowRunner` runs the resolved flow through `SimCognitoPasswordSignIn`,
`SimCognitoRefreshSignIn` or `SimCognitoUserAuthSignIn`. `SimCognitoChallengeResponses` sends a
response to whichever challenge it answers, `SimCognitoNewPasswordResponse`, `SimCognitoMfaResponse`
or `SimCognitoFirstFactorResponse`, and each refuses a user disabled since the challenge was issued,
because a disabled user cannot finish a sign-in any more than it can start one. What is left in each
command is how it reaches the pool and what it is allowed to run.

`SimCognitoUserAuthSignIn` is choice-based sign-in. `simCognitoAvailableChallenges` is what the pool
offers, drawn from its `AllowedFirstAuthFactors` and narrowed to the factors this user could
present, and `SimCognitoFirstFactorChallenge` issues either the choice or the one factor a request
preferred. `SimCognitoFirstFactorResponse` answers all three of the challenges that come out of it,
through `SimCognitoPasswordResponse` and `SimCognitoWebAuthnResponse`. A `WEB_AUTHN` challenge
carries its request options on the session as well as in the answer, because the challenge inside
them is what the credential coming back has to have signed.

`SimCognitoSignInCompletion` is where every sign-in ends, wherever it got to: it issues the tokens
and runs `PostAuthentication`, and its `challengeOrComplete` is what answers with the MFA challenge
instead for a user that still owes a factor. Having one of those means the password sign-in and the
new password response cannot forget the second factor, and that `PostAuthentication` fires once per
sign-in rather than once per request. `SimCognitoMfaChallenge` issues the challenge and texts the
code, and `SimCognitoMfaCodeCheck` is what a response is held to: the texted code against the
session, and an authenticator app's against the secret the user registered.

`SimCognitoRequestResolver` is what every user and group operation starts with: authorize against
the pool's ARN, then find the pool. Neither a user nor a group has an ARN of its own, so the pool's
is what IAM sees. An operation naming an existing user or group goes on to resolve it; the ones that
create or list stop at the pool.

`SimCognitoUnsimulatedUserPoolOptions`, `SimCognitoUnsimulatedUserPoolClientOptions` and
`SimCognitoUnsimulatedUserOptions` gather every input this simulation refuses, in one readable place
each, rather than scattering the refusals through the creation path.

As elsewhere, implementation code under `src/` does not import real AWS SDK packages. The structural
command types in `*.command.ts` match the SDK shapes closely enough for callers to pass real SDK
command instances.

## Authorization

`SimCognitoAuthorizer` splits requests two ways, as real Cognito does:

- operations on a pool, and on the app clients and users in it, authorize the real IAM action
  against that pool's ARN, whether or not the pool exists, because real IAM evaluates a request
  before the service handles it;
- `CreateUserPool` and `ListUserPools` authorize against `*`, because real Cognito gives those two
  actions no resource-level permissions, so a policy naming individual pool ARNs grants nothing.

`InitiateAuth`, `RespondToAuthChallenge`, `GlobalSignOut`, `SignUp`, `ConfirmSignUp`,
`ResendConfirmationCode`, `ForgotPassword`, `ConfirmForgotPassword`, `GetUser`,
`AssociateSoftwareToken`, `VerifySoftwareToken` and `SetUserMFAPreference` authorize nothing, and
read no caller. What the last four and `GlobalSignOut`
do check is the access token's own scope, in `requireSimCognitoSelfService`: real Cognito refuses an
operation a user performs on itself unless the token carries
`aws.cognito.signin.user.admin`, which a hosted sign-in has only where the app client asked for it. Real Cognito evaluates no IAM policy
for them: they are what an application calls on behalf of a user, holding no AWS credentials at all. Authorizing them here would pass code that a real
deployment refuses, and refuse code that really works.

A policy granting an app client action on a pool therefore reaches every client in that pool, and a
policy granting a user action reaches every user in it. There is no way to narrow either to one
resource, here or on real AWS.

## Divergences worth knowing

- A user pool reports the confirmation code a signed-up user was issued, through
  `SimCognitoUserPool.confirmationCode`. Real Cognito sends it and never reports it to anyone.
  `attributeVerificationCode` does the same for the code verifying an attribute.
- A user pool reports the credential a user's authenticator would have made for the passkey
  registration it started, through `SimCognitoUserPool.webAuthnCredential`. The simulator holds the
  private half of every passkey because a test has neither a browser nor a phone. Real Cognito hands
  the options to a browser and the browser hands back what its authenticator made of them.
- A passkey signing in through `USER_AUTH` completes the sign-in on its own, where a password would
  be held to the pool's second factor. Real Cognito counts a passkey as having met that requirement.
- Managed login asks for the credential on a page of its own, where a real browser runs the WebAuthn
  ceremony with the person's own authenticator between the two requests. The pages serve no script,
  so the credential is a field on a form and a caller presents it.
- A pool that configured no `RelyingPartyId` registers passkeys against its own hosted domain, which
  is what real Cognito falls back to. A pool with neither refuses the registration.
- `AdminConfirmSignUp` verifies nothing, whatever the pool's `AutoVerifiedAttributes` say, as it
  verifies nothing on real Cognito. `ConfirmSignUp` sets `email_verified` and
  `phone_number_verified` where the user has the attribute to verify, and a `PreSignUp` trigger sets
  them by answering `autoVerifyEmail` or `autoVerifyPhone`.
- `AdminCreateUser` fires `PreSignUp` and never fires `PostConfirmation`, as on real Cognito, and
  what a handler answered is ignored on that occasion. It is the tempting place to hang a user
  record and the wrong one.
- `ForgotPassword` sends its code to an attribute the pool verifies automatically, and refuses a
  user with none. Real Cognito chooses by the pool's `AccountRecoverySetting`, which is held here
  and read by nothing.
- A client-side sign-up operation naming a user the pool does not hold reports it, whatever the app
  client's `PreventUserExistenceErrors` says. The sign-ins and the two password reset operations
  honour the setting.
- Every unsimulated `CreateUserPool`, `UpdateUserPool`, `CreateUserPoolClient` and
  `UpdateUserPoolClient` input is refused rather than ignored.
- A pool created with `UsernameAttributes` stores a generated UUID as each user's username and
  resolves the address to the user, as a real one does. `AliasAttributes` is refused, because there
  the username is still the one the request chose and the attribute is a second way of naming the
  user.
- A pool created with `DeletionProtection: ACTIVE` refuses `DeleteUserPool` until an `UpdateUserPool`
  request deactivates the protection, as real Cognito refuses it.
- `UpdateUserPool` replaces a pool's settings rather than merging into them, so a setting the request
  leaves out goes back to its `CreateUserPool` default, its `LambdaConfig` included. `PoolName` is
  refused, so a pool cannot be renamed here.
- `UpdateUserPoolClient` replaces an app client's settings the same way, so a setting the request
  leaves out goes back to its `CreateUserPoolClient` default. The client's secret is not a setting
  and is left alone.
- An update moves a pool's or an app client's `LastModifiedDate` on, as every operation that changes
  a user moves that user's `UserLastModifiedDate` on.
- A pool's schema is settled when it is created. `AddCustomAttributes` is not implemented and
  `UpdateUserPool` refuses a `Schema`, because real `UpdateUserPool` has no such input.
- A `DeveloperOnlyAttribute` is refused. A `dev:` attribute is readable and settable only by the
  developer credentials, and nothing here tells one caller from another that way.
- `AdminListGroupsForUser` sorts by precedence. Real Cognito does not document an order for it.
- The managed login pages carry an inline stylesheet approximating real managed login, and go no
  closer than that. They are at paths of this simulation's own. The authorize endpoint answers with
  the sign-in form where real managed login redirects to `/login`, and `/confirm` is a
  page where real managed login confirms within `/signup`. They carry the authorize parameters in
  hidden inputs, where real managed login carries them in a `page-data` cookie. A sign-in managed
  login would answer
  with a second page, which is a user owing a second factor and a user holding a temporary
  password, is refused. The SAML endpoints are not served.
- A simulated identity provider signs in the user `signInAs` put there, and calls nothing. A
  provider nobody is signed in at refuses the authorize request rather than inventing one.
- A custom domain answers on its own hostname with no Route53 record, where real AWS needs an alias
  record to the CloudFront distribution Cognito creates. The distribution name a domain reports is a
  name nothing here serves.
- `/logout` ends the browser's managed login session and redirects. The session is held in the
  `cognito` cookie, as real managed login holds it, and it is reused only by an authorize request
  naming no identity provider and carrying no credentials. Real Cognito records which method started
  the session, and a request naming a provider here signs in at that provider afresh. `prompt` goes
  unread.
- A pool creates no group for an identity provider, where real Cognito creates one named
  `<userPoolId>_<ProviderName>` and puts each federated user in it.
- A federated sign-in whose username is already a user of the pool's own is refused with
  `UsernameExistsException`, rather than signing in as that user. A username may validly hold an
  underscore, so `Google_1234` can be a local user, and issuing a token for it would hand an
  application someone else's account.
- One signing key is published per pool, where real Cognito publishes two and rotates between them.
- The served OpenID configuration names the localhost origin the request arrived on as its `issuer`,
  because a client that discovers a document has to be able to fetch the keys it points at. A token's
  `iss` claim still names the real AWS URL, which is what a verifier built from a pool id checks
  against, so the two disagree here and agree on real Cognito. Its `authorization_endpoint`,
  `token_endpoint`, `userinfo_endpoint`, `revocation_endpoint` and `end_session_endpoint` name the
  pool's domain, once it has one, at that domain's local hostname.
- The password, refresh, choice-based and custom flows run on both sides of the API, and
  `NEW_PASSWORD_REQUIRED`, `SMS_MFA`, `SOFTWARE_TOKEN_MFA`, `SELECT_CHALLENGE`, `PASSWORD`,
  `WEB_AUTHN` and `CUSTOM_CHALLENGE` are the challenges issued. SRP and device tracking are refused
  rather than treated as a flow that is simulated, and so are the `MFA_SETUP` and `SELECT_MFA_TYPE`
  challenges. A `USER_AUTH` sign-in offers `EMAIL_OTP` and `SMS_OTP` where the pool's policy allows
  them, because that is what the policy says, and choosing one is refused: nothing here delivers a
  message.
- A sign-in by a user of an `ON` pool that has registered no factor is refused, as real Cognito
  answers that one with `MFA_SETUP`. `SetUserPoolMfaConfig` accepts `SoftwareTokenMfaConfiguration`
  and `SmsMfaConfiguration`, and refuses the `SmsConfiguration` inside the second one in the same
  words `CreateUserPool` refuses the pool's own.
- An MFA code is recorded as a sent message with an occasion of `Authentication`, and goes to the
  user's `phone_number` whatever the pool verifies automatically. Real Cognito texts it and reports
  it to nobody.
- A user pool reports the code a user's authenticator app is showing, through
  `SimCognitoUserPool.softwareTokenCode`, which real Cognito reports to nobody. It is the same
  divergence `confirmationCode` is, for the same reason: the code is on the user's own device. A
  test can compute the code from the `SecretCode` instead, and one of them does.
- `VerifySoftwareToken` registers a token and enables nothing, so a factor is turned on by
  `SetUserMFAPreference` alone. Whether real Cognito also activates a TOTP factor on verification
  was not checked against a live account. A preference request leaves a factor it says nothing about
  where it was, which real Cognito does not document either way.
- `AssociateSoftwareToken` and `VerifySoftwareToken` refuse a `Session`, because the `MFA_SETUP`
  challenge real Cognito issues one for is not simulated, and `VerifySoftwareToken` refuses a
  `FriendlyDeviceName` because device tracking is not.
- A `PreTokenGeneration` response is refused where real Cognito would quietly drop part of it: a
  reserved claim, any `cognito:` claim in `claimsToAddOrOverride`, and a `V1_0` claim value that is
  not a string. `SimCognitoClaimsOverrideReader` reads the `V1_0` response into the same
  `SimCognitoClaimsOverride` the `V2_0` and `V3_0` ones become, and the token issuers apply that.
- Resource servers live on `pool.auth.resourceServers`. `SimCognitoMachineTokenIssuer` signs the
  access tokens applications get for themselves, for the token endpoint and for `GetClientToken`.
  Those tokens are not kept on the pool.
- A refresh answers with no new refresh token, as real Cognito does with refresh token rotation off.
  A client created with a `RefreshTokenRotation` renews through `GetTokensFromRefreshToken` and gets
  a replacement, and `REFRESH_TOKEN_AUTH` against one is refused as an `InvalidParameterException`.
  Real Cognito was not checked for the exception it raises there.
- Every token of a session carries the `originId` of the sign-in it goes back to, and
  `SimCognitoIssuedTokenStore.revokeSession` ends a session by it. `RevokeToken` and
  `/oauth2/revoke` share `revokeSimCognitoSession`. An app client with token revocation off gives its
  tokens no `originId`, and they carry no `jti` or `origin_jti` claim.
- Signing out revokes the user's tokens here, and a token already handed to a verifier goes on
  verifying against the pool's JWKS until it expires. Verification asks this simulation nothing, so
  nothing here can tell a verifier the token was revoked.
- A verifier reading the host clock judges an already-issued token by host time. Advancing the
  simulated clock moves the timestamps of tokens issued after it, and signing in in the simulated
  past is what produces a token such a verifier refuses.
- `UpdateGroup` replaces all three group properties rather than merging an omitted one.
- A password is held so a user can sign in with it, and nothing reads one back.
- A text message is delivered nowhere. A pool records what it would have sent, and
  `SimCognitoUserPool.sentMessages` reads it back, which real Cognito reports to nobody.
  `AdminCreateUser` records an invitation, so `MessageAction: SUPPRESS` records none, and `RESEND`
  and `DesiredDeliveryMediums` are refused.
- A verification message is recorded only for an attribute the pool verifies automatically, and only
  where the user has an `email` or a `phone_number` to be reached at. Two requests record one whatever
  `AutoVerifiedAttributes` says. They are `GetUserAttributeVerificationCode`, and an update to an
  attribute that `AttributesRequireVerificationBeforeUpdate` holds until it is verified.
- An invitation for a user created with no `TemporaryPassword` keeps the `{####}` placeholder: real
  Cognito generates a password there, and this leaves the user with none at all.
- Confirming a sign-up by following a link is refused, so a `CustomMessage` event carries no
  `linkParameter`, and the `CustomEmailSender` and `CustomSMSSender` triggers are refused because
  the AWS Encryption SDK envelope they decrypt is not simulated anywhere here.
- Listings are in creation order. `ListUsers` takes a `Filter` of `=` or `^=` on one searchable
  attribute (`SimCognitoUserFilter`), and refuses any other form by name.
- `AdminLinkProviderForUser` records a linked identity on the destination user
  (`SimCognitoUserIdentities`). A federated sign-in looks for a link before creating a user and again
  after `PreSignUp`, so a handler that links the subject lands the sign-in on the existing user.

The full list is in [docs/services/cognito](../../../docs/services/cognito/).
