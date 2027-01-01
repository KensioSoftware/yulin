# Simulated SES

Yulin simulates the Amazon SES v2 API in memory. It stores email identities, applies sandbox and
suppression rules, renders templates, and records accepted messages. It does not deliver email.

SES specific types are imported from the `@kensio/yulin/ses` subpath.

## Asserting on a message that was sent

Use `sentEmails()` to inspect accepted messages. Each record contains the sender, To/Cc/Bcc lists,
subject, body, attachments, and message ID.

```typescript sim-ses-send-and-assert
/**
 * Sending a welcome email through simulated SES and asserting on it.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ses = simAws.sesV2();

// Both ends have to be verified in the sandbox, which is where an account
// starts.
ses.verifyIdentity("hello@example.com");
ses.verifyIdentity("someone@example.org");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there, thanks for signing up." } },
      },
    },
  }),
);

const [email] = ses.sentEmails();

// "Welcome" someone@example.org
console.log(email?.subject, email?.destination.toAddresses[0]);
```

Messages come back in the order they were sent, and the first message of a flow is the first one
read. The three recipient lists stay apart, leaving a test free to assert that a bcc was a bcc.
`recipients` gathers all three where it makes no difference which was which.

`body` keeps `text` and `html` apart too. A message sent with only an HTML body reports `undefined`
for its text, and never the markup.

### Asserting on an attachment

A simple message may carry structured attachments. The record keeps them in request order.
`rawContent` contains a copy of the bytes from the request, and the other fields contain the
supplied SES attachment metadata.

```typescript sim-ses-attachments
/**
 * Sending a generated CSV and reading it from the simulated SES record.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ses = simAws.sesV2();

ses.verifyIdentity("hello@example.com");
ses.verifyIdentity("someone@example.org");

const csv = new TextEncoder().encode("word,meaning\n你好,hello\n");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Simple: {
        Subject: { Data: "Your vocabulary backup" },
        Body: { Text: { Data: "Your backup is attached." } },
        Attachments: [
          {
            RawContent: csv,
            FileName: "vocabulary.csv",
            ContentType: "text/csv; charset=utf-8",
            ContentDisposition: "ATTACHMENT",
          },
        ],
      },
    },
  }),
);

const [email] = ses.sentEmails();
const [attachment] = email?.attachments ?? [];

// vocabulary.csv "word,meaning\n你好,hello\n"
console.log(
  attachment?.fileName,
  new TextDecoder().decode(attachment?.rawContent),
);
```

### Sending a raw message

A send carrying `Content.Raw` is parsed as MIME, and its record reads like any other. This is the
form Nodemailer's SES transport sends. `rawMessage` holds the bytes as they were sent.

```typescript sim-ses-raw-message
/**
 * Sending a MIME message and asserting on its parts.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("example.com");
ses.verifyIdentity("someone@example.org");

const message = [
  "From: Orders <orders@example.com>",
  "To: someone@example.org",
  "Subject: Your receipt",
  "X-Order-Id: order-1",
  "Content-Type: multipart/mixed; boundary=part",
  "",
  "--part",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Your receipt is attached.",
  "--part",
  "Content-Type: application/pdf",
  "Content-Disposition: attachment; filename=receipt.pdf",
  "Content-Transfer-Encoding: base64",
  "",
  "cmVjZWlwdA==",
  "--part--",
].join("\r\n");

await ses.sendEmail(
  new SendEmailCommand({
    Content: { Raw: { Data: new TextEncoder().encode(message) } },
  }),
);

const [email] = ses.sentEmails();

// "Your receipt" "Your receipt is attached." "receipt.pdf"
console.log(email?.subject, email?.body.text, email?.attachments[0]?.fileName);

// "X-Order-Id" "order-1"
console.log(email?.headers[0]?.name, email?.headers[0]?.value);
```

The sender, recipients and reply addresses come from the message's headers where the request leaves
them out. The `X-SES-CONFIGURATION-SET` and `X-SES-MESSAGE-TAGS` headers are read too. A value on
the request wins over the header.

### Headers and message tags

`Headers` on a simple or template message are recorded as `headers`. A header that SES sets itself
(such as `Subject`) is refused. So is a second copy of one that SES takes once, such as
`List-Unsubscribe`. `EmailTags` are recorded as `emailTags`, and they appear in the
events the message publishes. A send to more than 50 recipients is refused.

## Verifying identities

SES normally verifies an address by email and a domain through DNS. In tests, call `verifyIdentity`
instead. It creates the identity if necessary and marks it verified.

Everything else about identities is the ordinary SES API. `CreateEmailIdentity` starts one, and it
starts unverified, exactly as a real one does:

```typescript sim-ses-identities
/**
 * Creating an email identity, and verifying it the way only a simulator can.
 */

import {
  CreateEmailIdentityCommand,
  GetEmailIdentityCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

await ses.createEmailIdentity(
  new CreateEmailIdentityCommand({ EmailIdentity: "example.com" }),
);

const pending = await ses.getEmailIdentity(
  new GetEmailIdentityCommand({ EmailIdentity: "example.com" }),
);

// "DOMAIN" "PENDING" false
console.log(
  pending.IdentityType,
  pending.VerificationStatus,
  pending.VerifiedForSendingStatus,
);

// Standing in for the DNS records a real domain identity waits on.
ses.verifyIdentity("example.com");

const verified = await ses.getEmailIdentity(
  new GetEmailIdentityCommand({ EmailIdentity: "example.com" }),
);

// "SUCCESS" true
console.log(verified.VerificationStatus, verified.VerifiedForSendingStatus);
```

Whether an identity is an address or a domain follows from whether the name has an `@` in it. That
is how SES itself decides, with no parameter saying which is meant.

A verified domain covers every address at it, the whole reason domain identities exist. Its
subdomains are a separate matter, and `example.com` leaves `orders@mail.example.com` uncovered, here
or on real SES. Domains match without regard to case. The local part of an address is
case-sensitive, per RFC 5321, so `Sales@example.com` and `sales@example.com` are two identities.

`unverify()` on an identity puts it back to `PENDING`, as a real one goes when the records that
proved it stop resolving. That gives a test somewhere to go when it wants to see sending fail after
it once worked.

## How an identity is configured

An identity holds the DKIM signing, custom MAIL FROM domain, feedback forwarding, configuration set
and tags it was created with, and `GetEmailIdentity` reads them back. The configuration set is the
one setting a send acts on, covered under
[Sending through a configuration set](#sending-through-a-configuration-set). The others are held and
reported. Each of them decides what happens to a message after it leaves AWS, where a test process
cannot watch.

A test can ask one question of it. Is the identity configured the way the stack said? That catches a
stack declaring DKIM wrongly, and a stack that stops declaring it.

```typescript sim-ses-identity-settings
/**
 * Asserting on the DKIM signing an identity was created with.
 */

import {
  CreateConfigurationSetCommand,
  CreateEmailIdentityCommand,
  GetEmailIdentityCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

await ses.createConfigurationSet(
  new CreateConfigurationSetCommand({ ConfigurationSetName: "transactional" }),
);

await ses.createEmailIdentity(
  new CreateEmailIdentityCommand({
    EmailIdentity: "example.com",
    ConfigurationSetName: "transactional",
    Tags: [{ Key: "team", Value: "orders" }],
  }),
);

const identity = await ses.getEmailIdentity(
  new GetEmailIdentityCommand({ EmailIdentity: "example.com" }),
);

// true "AWS_SES" 3
console.log(
  identity.DkimAttributes?.SigningEnabled,
  identity.DkimAttributes?.SigningAttributesOrigin,
  identity.DkimAttributes?.Tokens?.length,
);

// "transactional" "orders"
console.log(identity.ConfigurationSetName, identity.Tags?.[0]?.Value);
```

Easy DKIM is on for a domain identity, as it is for one real SES creates through the v2 API, and its
three tokens are the ones `Fn::GetAtt` publishes. An email address identity gets no DKIM, since the
records carrying it belong to the domain rather than to one mailbox at it.
`DkimSigningAttributes.DomainSigningSelector` switches the origin to `EXTERNAL` and leaves the
identity with no tokens of its own, the way real SES answers for a key the caller brought. The
private key beside it is dropped, because holding a secret nothing signs with is worse than
forgetting it.

`DkimAttributes.Status` and `MailFromAttributes.MailFromDomainStatus` both follow the identity's own
verification. Real SES waits on separate DNS records for each, and `verifyIdentity` here stands for
all of them at once.

### Changing an identity

Five commands change the settings of an identity that exists.

- `PutEmailIdentityDkimAttributes` turns signing on or off.
- `PutEmailIdentityDkimSigningAttributes` moves between Easy DKIM and a key of your own.
- `PutEmailIdentityMailFromAttributes` sets the custom MAIL FROM domain. It has to be a subdomain of
  the identity. A request with no domain removes it.
- `PutEmailIdentityFeedbackAttributes` turns feedback forwarding on or off.
- `PutEmailIdentityConfigurationSetAttributes` sets the default configuration set. A request with no
  name removes it.

## Email templates

The assertion a test usually wants is "the welcome email went to this address, from this template,
with these substitutions". Asserting on the prose instead breaks whenever someone rewords it.
Storing the template in SES and sending from it by name is what makes the better assertion possible.

Templates are managed with `CreateEmailTemplate`, `GetEmailTemplate`, `UpdateEmailTemplate`,
`ListEmailTemplates` and `DeleteEmailTemplate`. A send carrying `Content.Template` renders the
stored wording against the JSON in `TemplateData`. The recorded send carries the template name and
the parsed data alongside the rendered result, leaving a test free to assert on either.

```typescript sim-ses-templates
/**
 * Sending from a stored template and asserting on the substitutions.
 */

import {
  CreateEmailTemplateCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("hello@example.com");
ses.verifyIdentity("someone@example.org");

await ses.createEmailTemplate(
  new CreateEmailTemplateCommand({
    TemplateName: "welcome",
    TemplateContent: {
      Subject: "Welcome, {{name}}",
      Text: "Hi {{name}}, thanks for signing up.",
      Html: "<p>Hi {{name}}, thanks for signing up.</p>",
    },
  }),
);

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Template: { TemplateName: "welcome", TemplateData: '{"name":"Ada"}' },
    },
  }),
);

const [email] = ses.sentEmails();

// "welcome" { name: "Ada" } "Welcome, Ada"
console.log(email?.templateName, email?.templateData, email?.subject);
```

A message written out in full reports `undefined` for both, leaving a test able to tell the two
kinds of send apart.

### What a template can say

SES renders templates with Handlebars. These parts of it are rendered here:

- `{{name}}`, dotted paths such as `{{order.id}}` and `{{lines.0.name}}`, `{{this}}` and `{{../name}}`
- `{{#if}}` and `{{#unless}}`, with `{{else}}` and `{{else if}}`
- `{{#each}}` over an array or an object, with `{{@index}}`, `{{@key}}`, `{{@first}}` and `{{@last}}`
- `{{#with}}`
- inline partials, defined with `{{#* inline "name"}}` and called with `{{> name}}`
- comments, and `~` to trim whitespace

An inline partial belongs to the part that defines it. The HTML and the text each need their own.
One defined inside a block can be called only from that block.

Values go into the message unescaped. SES leaves HTML in template data as it is, in the HTML part as
well as the text part, so escape anything a user typed before putting it in `TemplateData`.

Any other expression is refused by `CreateEmailTemplate` and `UpdateEmailTemplate` with
`SimSesUnsupportedOperationException`. A block with no closing tag, or a call to a partial the part
does not define, is refused with `BadRequestException`.

### Rendering failures

SES accepts a send before it renders the template. A placeholder naming something `TemplateData`
lacks fails the render after `SendEmail` has answered with a message id, and the message is never
delivered. The simulator does the same. The message is missing from `sentEmails` and
`renderingFailures` says why:

```typescript sim-ses-rendering-failures
/**
 * Finding the message SES accepted and could not render.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("hello@example.com");
ses.verifyIdentity("someone@example.org");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Template: {
        TemplateContent: {
          Subject: "Your order",
          Text: "Hi {{name}}, order {{orderId}} is on its way.",
        },
        TemplateData: '{"name":"Ada"}',
      },
    },
  }),
);

// 0
console.log(ses.sentEmails().length);

// "Attribute 'orderId' is not present in the rendering data."
console.log(ses.renderingFailures().at(0)?.errorMessage);
```

Each distinct failure is also printed once with `console.warn`. A bulk send treats each entry the
same way, and the entry's status is `SUCCESS`. A configuration set can report the failure through a
[`RENDERING_FAILURE` event](#which-events-are-published).

A condition is different. `{{#if name}}` and `{{#each items}}` treat an absent value as false, and a
placeholder in a branch that is not taken is never looked up. Wrap an optional value in `{{#if}}`.

`TemplateData` is checked only when a send carries it. Malformed JSON, or JSON that is anything but
an object, is refused. A send with no `TemplateData` is accepted and read as an empty object.

A send may name a stored template or write its wording out in `TemplateContent`, but not both.
Naming both is refused. Which of them real SES renders is beyond what this simulator knows, and
recording the message under a template it was not rendered from would be worse than failing.

### Sending in bulk

`SendBulkEmail` sends one template to up to 50 destinations. Each entry gets its own message,
message ID and status. An entry's `ReplacementTemplateData` takes the place of the whole default
object. An entry with none, or with an empty object, is rendered from the default data.

```typescript sim-ses-bulk-send
/**
 * Sending one template to two people, with data for each.
 */

import {
  CreateEmailTemplateCommand,
  SendBulkEmailCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("example.com");
ses.verifyIdentity("example.org");

await ses.createEmailTemplate(
  new CreateEmailTemplateCommand({
    TemplateName: "newsletter",
    TemplateContent: { Subject: "News", Text: "Hi {{name}}" },
  }),
);

const { BulkEmailEntryResults } = await ses.sendBulkEmail(
  new SendBulkEmailCommand({
    FromEmailAddress: "hello@example.com",
    DefaultContent: {
      Template: {
        TemplateName: "newsletter",
        TemplateData: '{"name":"reader"}',
      },
    },
    BulkEmailEntries: [
      {
        Destination: { ToAddresses: ["ada@example.org"] },
        ReplacementEmailContent: {
          ReplacementTemplate: { ReplacementTemplateData: '{"name":"Ada"}' },
        },
      },
      { Destination: { ToAddresses: ["grace@example.org"] } },
    ],
  }),
);

// ["SUCCESS", "SUCCESS"]
console.log(BulkEmailEntryResults?.map(({ Status }) => Status));

// ["Hi Ada", "Hi reader"]
console.log(ses.sentEmails().map((email) => email.body.text));
```

The request succeeds when an entry is refused. That entry's result carries a `Status` such as
`MESSAGE_REJECTED` or `TEMPLATE_NOT_FOUND` and an `Error`, and the other entries are sent. Code that
only checks for a thrown error misses these.

`ReplacementTags` and `ReplacementHeaders` replace the defaults they share a name with.

## Configuration sets

A configuration set is a named group of settings a send can be made under. Suppression reasons, the
sending switch, the delivery options and the reputation switch are all declared on one. Simulated
SES holds a set as state. A test can then assert what a stack declared, with no AWS account to read
it back from.

A set is attached to an identity, or named on a send. `SendingEnabled` acts during acceptance.
Suppression options decide whether explicit bounce or complaint feedback adds the recipient to the
account suppression list. The rest are held for a test to read back.

```typescript sim-ses-configuration-sets
/**
 * Creating a configuration set and reading its settings back.
 */

import {
  CreateConfigurationSetCommand,
  GetConfigurationSetCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

await ses.createConfigurationSet(
  new CreateConfigurationSetCommand({
    ConfigurationSetName: "transactional",
    SuppressionOptions: { SuppressedReasons: ["BOUNCE", "COMPLAINT"] },
    DeliveryOptions: { TlsPolicy: "REQUIRE" },
  }),
);

const read = await ses.getConfigurationSet(
  new GetConfigurationSetCommand({ ConfigurationSetName: "transactional" }),
);

// ["BOUNCE", "COMPLAINT"] true
console.log(
  read.SuppressionOptions?.SuppressedReasons,
  read.SendingOptions?.SendingEnabled,
);

// The simulator's own accessors, for a test that would rather skip a Command
// and its authorization.
const configurationSet = ses.findConfigurationSet("transactional");

// "REQUIRE"
console.log(configurationSet?.deliveryOptions.tlsPolicy);

// ["transactional"]
console.log(ses.allConfigurationSets().map((set) => set.configurationSetName));
```

A set declaring only its name gets the defaults real SES applies. Sending is on, TLS is optional,
reputation metrics are off and suppression falls back to the account reasons.
`GetConfigurationSet` reports the sending, delivery and reputation defaults. It leaves suppression
options absent where the set has no override.

An explicit empty override is different. `SuppressionOptions: { SuppressedReasons: [] }` disables
suppression for feedback on messages sent through that set. Simulated SES retains the empty list so
it does not fall back to the account reasons.

`findConfigurationSet` reaches one set by name and `allConfigurationSets` hands over every set in
the scope, oldest first.

### Sending through a configuration set

An identity carries a configuration set from `CreateEmailIdentity`, and `AWS::SES::EmailIdentity`
attaches one through `ConfigurationSetAttributes`. A send that names no set of its own goes through
the set its sending identity carries, and the recorded message names whichever set applied. A test
can then assert a message went through the right set without the code under test naming it at every
send.

A send that does name a set goes through that one. Where the sending address is an identity with a
set of its own and its domain is another, the address's set applies, as the more specific identity
does everywhere else here.

```typescript sim-ses-configuration-set-attachment
/**
 * Attaching a configuration set to an identity, and sending through it.
 */

import {
  CreateConfigurationSetCommand,
  CreateEmailIdentityCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

await ses.createConfigurationSet(
  new CreateConfigurationSetCommand({ ConfigurationSetName: "transactional" }),
);

await ses.createEmailIdentity(
  new CreateEmailIdentityCommand({
    EmailIdentity: "example.com",
    ConfigurationSetName: "transactional",
  }),
);

// Standing in for the DNS records a real domain identity waits on.
ses.verifyIdentity("example.com");
ses.verifyIdentity("someone@example.org");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there" } },
      },
    },
  }),
);

// "transactional", off the identity, with the send naming nothing.
console.log(ses.sentEmails()[0]?.configurationSetName);
```

A send through a missing set is refused with `BadRequestException`. That includes a set
that was deleted while an identity still names it. `CreateEmailIdentity` refuses a missing set with
`NotFoundException`.

A set with `SendingOptions.SendingEnabled` set to `false` refuses every send made through it, with
`SendingPausedException`. That covers a send that named the set and a send that picked it up off its
identity.

### Changing a configuration set

`PutConfigurationSetSuppressionOptions`, `PutConfigurationSetSendingOptions`,
`PutConfigurationSetDeliveryOptions` and `PutConfigurationSetReputationOptions` each replace one
group of options. The other groups keep their values, and the next send sees the change.

A switch left out of its request is off. `PutConfigurationSetSendingOptions` with no
`SendingEnabled` pauses the set.

`ListConfigurationSets` answers names alone, as real SES does. A caller after the settings reads one
set at a time.

`TrackingOptions`, `VdmOptions` and `ArchivingOptions` are refused by name. Open and click tracking
needs a redirect domain and the events that report a click. The Virtual Deliverability Manager
reports on engagement, which this simulation never measures.

A set's suppression reasons override the account reasons when `recordFeedback` records a hard bounce
or complaint for a message sent through it. A set with no suppression options falls back to the
account reasons. The feedback entry goes onto the account suppression list.

`TlsPolicy` accepts `REQUIRE` and `OPTIONAL` and refuses anything else, and a `SuppressedReasons`
entry that is neither `BOUNCE` nor `COMPLAINT` is refused too. `MaxDeliverySeconds` takes whole
seconds from 300 to 50400, the five minutes to fourteen hours real SES attempts delivery for. A name
is letters, digits, dashes and underscores. All of it is validated in the command, so a template and
an SDK caller hear the same answer.

## Event destinations

An event destination publishes what happens to each message sent through a configuration set. It
publishes to an SNS topic, the default EventBridge bus, a Data Firehose stream or CloudWatch.
`CreateConfigurationSetEventDestination` adds one to a set.

```typescript sim-ses-event-destination
/**
 * Publishing bounces to a queue, through an SNS topic.
 */

import {
  CreateConfigurationSetCommand,
  CreateConfigurationSetEventDestinationCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";
import { CreateTopicCommand, SubscribeCommand } from "@aws-sdk/client-sns";
import { CreateQueueCommand, ReceiveMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultAccountId: "111111111111" });
const ses = simAws.sesV2();
const topicArn = "arn:aws:sns:us-east-1:111111111111:bounces";
const queueArn = "arn:aws:sqs:us-east-1:111111111111:bounces";

const allow = (service: string, action: string, resource: string): string =>
  JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: service },
        Action: action,
        Resource: resource,
      },
    ],
  });

// SES can publish to the topic, and the topic can write to the queue.
await simAws.sns().createTopic(
  new CreateTopicCommand({
    Name: "bounces",
    Attributes: {
      Policy: allow("ses.amazonaws.com", "sns:Publish", topicArn),
    },
  }),
);

const { QueueUrl } = await simAws.sqs().createQueue(
  new CreateQueueCommand({
    QueueName: "bounces",
    Attributes: {
      Policy: allow("sns.amazonaws.com", "sqs:SendMessage", queueArn),
    },
  }),
);

await simAws.sns().subscribe(
  new SubscribeCommand({
    TopicArn: topicArn,
    Protocol: "sqs",
    Endpoint: queueArn,
    Attributes: { RawMessageDelivery: "true" },
  }),
);

await ses.createConfigurationSet(
  new CreateConfigurationSetCommand({ ConfigurationSetName: "transactional" }),
);
await ses.createConfigurationSetEventDestination(
  new CreateConfigurationSetEventDestinationCommand({
    ConfigurationSetName: "transactional",
    EventDestinationName: "bounces",
    EventDestination: {
      Enabled: true,
      MatchingEventTypes: ["BOUNCE"],
      SnsDestination: { TopicArn: topicArn },
    },
  }),
);

ses.verifyIdentity("example.com");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["bounce@simulator.amazonses.com"] },
    ConfigurationSetName: "transactional",
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there" } },
      },
    },
  }),
);

await simAws.backgroundTasksComplete();

const { Messages } = await simAws
  .sqs()
  .receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

const event = JSON.parse(Messages?.[0]?.Body ?? "{}") as {
  eventType: string;
  bounce: { bounceType: string };
};

// "Bounce" "Permanent"
console.log(event.eventType, event.bounce.bounceType);
```

Events are published in the background. Await `simAws.backgroundTasksComplete()` before asserting on
one.

A destination is disabled until its `Enabled` is `true`. The four commands that manage destinations
are `CreateConfigurationSetEventDestination`, `GetConfigurationSetEventDestinations`,
`UpdateConfigurationSetEventDestination` and `DeleteConfigurationSetEventDestination`. A set holds
up to ten.

### Which events are published

| Event               | Published when                                                                  |
| ------------------- | ------------------------------------------------------------------------------- |
| `SEND`              | SES accepts a message.                                                          |
| `DELIVERY`          | The message reaches its recipients. This follows every send not held or failed. |
| `BOUNCE`            | A test records one, or a recipient is suppressed.                               |
| `COMPLAINT`         | A test records one.                                                             |
| `REJECT`            | An attachment holds the EICAR test file.                                        |
| `RENDERING_FAILURE` | The template needs a value its data lacks.                                      |

The [mailbox simulator](https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html)
addresses publish the outcome they are named for, as they do on AWS. They are `success`, `bounce`,
`ooto`, `complaint` and `suppressionlist`, at `simulator.amazonses.com`. A label after a `+` is
allowed. These addresses need no verification in the sandbox and do not count towards the quota.

For any other address, call [`recordFeedback`](#recording-a-bounce-or-complaint). The delivery event
has already been published by then.

`OPEN`, `CLICK`, `DELIVERY_DELAY` and `SUBSCRIPTION` can be named on a destination. Yulin never
publishes them.

### Permission to publish

Each destination needs the permission it needs on AWS.

- An SNS topic's policy has to let `ses.amazonaws.com` call `sns:Publish`. `aws:SourceArn` is the
  configuration set's ARN and `aws:SourceAccount` is the account.
- A Firehose destination names a Role. `ses.amazonaws.com` has to be able to assume it, and the Role
  needs `firehose:PutRecordBatch`. Creating the destination needs `iam:PassRole`.

The sender hears nothing of a failed event. `ses.eventDeliveryFailures()` lists each one with its
reason.

```typescript sim-ses-event-failures
/**
 * Finding out why an event never arrived.
 */

import {
  CreateConfigurationSetCommand,
  CreateConfigurationSetEventDestinationCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";
import { CreateTopicCommand } from "@aws-sdk/client-sns";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ses = simAws.sesV2();

// This topic has the default policy. It does not admit SES.
const { TopicArn } = await simAws
  .sns()
  .createTopic(new CreateTopicCommand({ Name: "sends" }));

await ses.createConfigurationSet(
  new CreateConfigurationSetCommand({ ConfigurationSetName: "transactional" }),
);
await ses.createConfigurationSetEventDestination(
  new CreateConfigurationSetEventDestinationCommand({
    ConfigurationSetName: "transactional",
    EventDestinationName: "sends",
    EventDestination: {
      Enabled: true,
      MatchingEventTypes: ["SEND"],
      SnsDestination: { TopicArn },
    },
  }),
);

ses.verifyIdentity("example.com");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["success@simulator.amazonses.com"] },
    ConfigurationSetName: "transactional",
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there" } },
      },
    },
  }),
);

await simAws.backgroundTasksComplete();

const [failure] = ses.eventDeliveryFailures();

// "sends" "SEND"
console.log(failure?.eventDestinationName, failure?.eventType);
```

### Events as CloudWatch metrics

A CloudWatch destination counts each event in the `AWS/SES` namespace, under a metric named after
the event. Each dimension takes its value from a message tag or an email header, and falls back to
its default. An event whose dimension value has a disallowed character is dropped.

## Deploying SES resources with CloudFormation

`AWS::SES::EmailIdentity`, `AWS::SES::Template`, `AWS::SES::ConfigurationSet` and
`AWS::SES::ConfigurationSetEventDestination` deploy into simulated SES. A project that declares them
in CDK or CloudFormation can deploy the same template its application deploys, with no hand-written
test setup.

```typescript sim-ses-cloudformation
/**
 * Deploying an SES identity and template, then sending from them.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.cloudFormation().deployTemplate({
  stackName: "orders",
  template: {
    Resources: {
      SenderIdentity: {
        Type: "AWS::SES::EmailIdentity",
        Properties: { EmailIdentity: "example.com" },
      },
      WelcomeEmail: {
        Type: "AWS::SES::Template",
        Properties: {
          Template: {
            TemplateName: "welcome",
            SubjectPart: "Welcome, {{name}}",
            TextPart: "Hi {{name}}",
          },
        },
      },
    },
  },
});

const ses = simAws.sesV2();

// The stack leaves the identity unverified, as a real deploy does. Verifying
// finds the one the stack made rather than creating a second.
ses.verifyIdentity("example.com");
ses.verifyIdentity("example.org");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Template: { TemplateName: "welcome", TemplateData: '{"name":"Ada"}' },
    },
  }),
);

// "Welcome, Ada"
console.log(ses.sentEmails()[0]?.subject);
```

An identity deploys **unverified**. That is what a real deploy leaves behind, with the confirmation
link or the DKIM records still to be dealt with out of band. Verify it afterwards with
`verifyIdentity`, in that order. Verifying first and deploying second fails the deploy, because
CloudFormation is creating an identity that is already there.

`Ref` on an identity returns the address or domain itself, directly usable as a
`FromEmailAddress`. `Ref` on a template, and its `Id` attribute, both return the template name.
`Ref` on a configuration set returns its name. That Resource type has no `Fn::GetAtt` attributes at
all, so reading one fails the deploy rather than answering something AWS would not. A set with no
`Name` is named after the stack, the logical ID and a tail derived from both, as
[the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
describe.

`Ref` on an event destination, and its `Id` attribute, return the configuration set's name and the
destination's name joined with a `|`. AWS leaves the format undocumented.

Deleting the stack removes all four.

### DKIM tokens

`Fn::GetAtt` on an identity reads the six DKIM token attributes, and this simulator answers them
with tokens it made up. They are derived from the identity's own name, and come out the same on
every run. They are invented, and no message here is signed.

They exist because `ses.Identity.publicHostedZone()` in CDK emits three `AWS::Route53::RecordSet`
Resources reading exactly these attributes. Refusing them would take an ordinary CDK stack down over
records this simulation never reads. The stack deploys with records of the right shape and no
target.

### What an identity Resource carries

`EmailIdentity` names the identity. `DkimAttributes`, `DkimSigningAttributes`, `MailFromAttributes`,
`FeedbackAttributes`, `ConfigurationSetAttributes` and `Tags` are all held on the deployed identity
and read back by `GetEmailIdentity`, as described under
[How an identity is configured](#how-an-identity-is-configured). A stack that declares DKIM signing
can assert the identity it deployed is the one it described.

The settings land on the identity after it is created, which is the order real CloudFormation works
in. Two of them have no `CreateEmailIdentity` parameter on real SES either, and are put on the
identity by a separate call once it exists.

`DkimSigningAttributes.DomainSigningPrivateKey` is the one part dropped, and it turns up on
`stack.ignoredProperties` with the reason. A property this Resource type has no name for lands there
too, which in practice catches a misspelling. Real CloudFormation refuses a property it does not
recognise, and a stack failing over a property AWS added last week is a worse way to find out.

A template Resource has no such list, because everything `AWS::SES::Template` can usefully say is
wording and all of it is acted on. Anything else it says is still reported, at both levels. That
covers a property beside `Template`, and a part inside it that is none of the four. In practice it
catches a misspelling. `TextPart` written `Textpart` would otherwise send a message with no body and
no explanation for it.

A template that does not parse, or uses Handlebars the simulator does not render, fails the deploy.

### What a configuration set Resource is deployed without

`Name`, `SuppressionOptions`, `SendingOptions`, `DeliveryOptions` and `ReputationOptions` are acted
on. An event destination that publishes to Amazon Pinpoint is skipped, and the stack lists it under
`skippedResources`. `TrackingOptions` and `VdmOptions` are recorded as ignored and the set is
created without them. That is the same split the identity Resource has. The SDK path refuses both by
name, and a template is a whole document one property should leave standing.

A set naming a suppression reason or a TLS policy SES has no meaning for does fail the deploy. The
Resource is created through `CreateConfigurationSet`. The validation is the command's, and there is
one answer whoever asked.

An identity whose `ConfigurationSetAttributes` name a missing set fails the deploy. A
`Ref` to the set makes CloudFormation create it first.

## The sandbox

An account starts in the SES sandbox. Both the sender and every recipient must be verified. Outside
the sandbox, only the sender must be verified.

Call `PutAccountDetails` with `ProductionAccessEnabled` to leave the sandbox:

```typescript sim-ses-sandbox
/**
 * The sandbox rules, and leaving the sandbox.
 */

import {
  PutAccountDetailsCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";
import { SimSesMessageRejected } from "@kensio/yulin/ses";

const ses = new SimAws().sesV2();

ses.verifyIdentity("hello@example.com");

const message = new SendEmailCommand({
  FromEmailAddress: "hello@example.com",
  Destination: { ToAddresses: ["someone@example.org"] },
  Content: {
    Simple: {
      Subject: { Data: "Welcome" },
      Body: { Text: { Data: "Hi there" } },
    },
  },
});

try {
  await ses.sendEmail(message);
} catch (error) {
  // MessageRejected: the recipient is not verified and this account is still
  // in the sandbox.
  console.log(error instanceof SimSesMessageRejected, ses.isInSandbox());
}

await ses.putAccountDetails(
  new PutAccountDetailsCommand({
    MailType: "TRANSACTIONAL",
    WebsiteURL: "https://example.com",
    ProductionAccessEnabled: true,
  }),
);

await ses.sendEmail(message);

// 1
console.log(ses.sentEmails().length);
```

A rejection names every identity that failed the check in one message, the way real SES does. A
caller finds out everything it has to verify from one failure:

```text
Email address is not verified. The following identities failed the check in region US-EAST-1: someone@example.org
```

Unlike AWS, Yulin grants production access immediately instead of waiting for a manual review.

## The suppression list

SES maintains an account suppression list for hard bounces and complaints. Tests add feedback with
`recordFeedback`, and the suppression commands read and change the same list.

`PutSuppressedDestination`, `GetSuppressedDestination`, `ListSuppressedDestinations` and
`DeleteSuppressedDestination` manage it.

```typescript sim-ses-suppression
/**
 * Suppressing an address, and what a send to it records.
 */

import {
  PutSuppressedDestinationCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("hello@example.com");
ses.verifyIdentity("someone@example.org");

await ses.putSuppressedDestination(
  new PutSuppressedDestinationCommand({
    EmailAddress: "someone@example.org",
    Reason: "BOUNCE",
  }),
);

// SES accepts this and holds it back from the recipient.
await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there" } },
      },
    },
  }),
);

const [email] = ses.sentEmails();

// "someone@example.org" "BOUNCE" true
console.log(
  email?.suppressedRecipients[0]?.emailAddress,
  email?.suppressedRecipients[0]?.reason,
  email?.isFullySuppressed,
);
```

A send to a suppressed address is accepted. Real SES takes the message, holds it back from that
recipient, and counts it toward the daily sending quota. The send succeeds here too, and the record
carries the answer. `suppressedRecipients` names who was held back and why,
and `isFullySuppressed` is the narrower question of whether the message reached nobody. A message to
two recipients with one of them suppressed went to the other.

### Recording a bounce or complaint

`recordFeedback` takes the message ID of an accepted message, one of its recipient addresses and a
`BOUNCE` or `COMPLAINT` reason. It publishes the event to the message's event destinations. A hard
bounce or a complaint also puts the address on the account suppression list, at the current
simulated time.

A `bounceType` of `Transient` records a soft bounce. It publishes an event and suppresses nothing.
`bounceSubType` sets the subtype, such as `MailboxFull`.

```typescript sim-ses-feedback-suppression
/**
 * Recording a hard bounce and observing the next send being suppressed.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws, SimFixedClock } from "@kensio/yulin";

const simAws = new SimAws({
  clock: new SimFixedClock(new Date("2026-08-31T09:00:00.000Z")),
});
const ses = simAws.sesV2();

ses.verifyIdentity("hello@example.com");
ses.verifyIdentity("someone@example.org");

const message = new SendEmailCommand({
  FromEmailAddress: "hello@example.com",
  Destination: { ToAddresses: ["someone@example.org"] },
  Content: {
    Simple: {
      Subject: { Data: "Welcome" },
      Body: { Text: { Data: "Hi there" } },
    },
  },
});

const accepted = await ses.sendEmail(message);

ses.recordFeedback({
  messageId: accepted.MessageId!,
  emailAddress: "someone@example.org",
  reason: "BOUNCE",
});

await ses.sendEmail(message);

const suppressed = ses.suppressedDestinations()[0];
const later = ses.sentEmails()[1];

// "BOUNCE" "2026-08-31T09:00:00.000Z" true
console.log(
  suppressed?.reason,
  suppressed?.lastUpdateTime.toISOString(),
  later?.isFullySuppressed,
);
```

The operation refuses a message id this SES scope did not issue and an address that was not a
recipient of that message. Recipient matching ignores case and a display name, while the suppression
entry keeps the address spelling from the accepted message.

Without a configuration-set override, the account's `SuppressedReasons` decide whether feedback is
active. A configuration set with suppression options replaces those reasons for messages sent
through it. An empty override leaves the suppression list unchanged.

`ListSuppressedDestinations` pages with `PageSize` and `NextToken`, and narrows with `Reasons`,
`StartDate` and `EndDate`. Removing an address that was never on the list succeeds, so a form that
removes one twice has no failure to handle.

### What the account is suppressing for

An address is held back only when the account is suppressing for the reason it was listed under. An
address on the list for `COMPLAINT`, on an account suppressing only `BOUNCE`, is mailed. That is
much the easiest part of the suppression rules to get wrong, and it is worth a test.

`PutAccountSuppressionAttributes` sets the reasons and `GetAccount` reports them as
`SuppressionAttributes`. An account here starts on both, where every real account opened after
November 2019 starts. Putting the attributes with no reasons at all turns the list off, which is
what the console's Enabled box does. The addresses stay on the list and SES stops reading it.

### Case, and the sandbox

Managing the list is case sensitive and sending is not, following real SES. `Someone@example.org` is
stored as written and `DeleteSuppressedDestination` needs that spelling to remove it, while a
message addressed to `SOMEONE@example.org` is held back by a listed `someone@example.org`.

Real SES refuses `PutSuppressedDestination` until an account leaves the sandbox. This one accepts it
either way. The sandbox is kept here so that a send to an unverified recipient fails the way it
would in an account, and making every test that seeds this list leave the sandbox first buys
nothing.

## Messages another service sends

A simulated Cognito user pool whose `EmailConfiguration` names `EmailSendingAccount: DEVELOPER`
sends its verification messages and invitations through the SES of the region its `SourceArn` names.
Those messages land in `sentEmails()` alongside the ones an SDK client sent, and the sandbox and
suppression rules above decide them the same way. See
[Sending a pool's email through SES](https://yulinsim.dev/services/cognito/#sending-a-pools-email-through-ses).

Such a send skips IAM. Real Cognito sends through a service-linked role rather than as whoever
called `SignUp`, so the permissions of that caller decide nothing about it. Nothing else about the
send differs. The sender is checked, the sandbox checks the recipient, and the message is
recorded.

## Messages on the console

For local development, `serveSimAws` prints a summary whenever SES accepts a message:

```
sim SES: hello@example.com to alice@example.com, bcc audit@example.com
  Subject: Reset your password
  Template: password-reset {"code":"483920"}
  Text body:
    Follow this link to reset your password.
    https://app.example.com/reset?token=abc123
  HTML body: 4.1 kB, not printed
```

The first line holds the sender and the three recipient lists, with an empty list left out. Under it
come the subject, the template the message was rendered from and the data it was filled with, and
the text part. An HTML part is measured and left out, because kilobytes of markup on the console
bury the rest of the block.

The text part is printed up to 2000 characters, and what runs past that is counted. Move the limit
with `emailTextLimit`, and turn the SES lines off with `ses: false`, both on the `messageLogging`
option. See [Messages on the console](https://yulinsim.dev/serve/#messages-on-the-console) for the rest of
it.

A user pool sending through SES prints twice, once for the SES send and once for the message the
pool kept. Both services recorded it, and each block says what that service holds. See
[Sending a pool's email through SES](https://yulinsim.dev/services/cognito/#sending-a-pools-email-through-ses).

## Permissions

Every command uses simulated IAM. A send is authorized against the sender's identity, and against
its configuration set and stored template where it has them. In the sandbox it is also authorized
against the identities of its recipients.

```typescript sim-ses-permissions
/**
 * A Role that may only send from one address at a verified domain.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultAccountId: "111111111111" });
const ses = simAws.sesV2();

ses.verifyIdentity("example.com");

await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "SignUpFunctionRole",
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

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "SignUpFunctionRole",
    PolicyName: "SendWelcomeEmail",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: "ses:SendEmail",
          Resource: "arn:aws:ses:us-east-1:111111111111:identity/example.com",
          Condition: {
            StringEquals: { "ses:FromAddress": "hello@example.com" },
          },
        },
      ],
    }),
  }),
);

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.com"] },
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there" } },
      },
    },
  }),
  {
    caller: {
      kind: "arn",
      arn: "arn:aws:iam::111111111111:role/SignUpFunctionRole",
    },
  },
);

// 1
console.log(ses.sentEmails().length);
```

The more specific identity wins when both exist. A policy naming `identity/example.com` covers a
send from any address at the domain, unless that address is an identity in its own right, in which
case the send authorizes against `identity/hello@example.com` instead.

`ses:FromAddress` carries the bare `FromEmailAddress`. A policy can use it to allow one address at a
verified domain. A display name does not change the value. For example, `Welcome team
<hello@example.com>` supplies `hello@example.com` to IAM.

The action depends on what is sent.

| Send                                | Action                       |
| ----------------------------------- | ---------------------------- |
| `SendEmail` with `Content.Simple`   | `ses:SendEmail`              |
| `SendEmail` with `Content.Raw`      | `ses:SendRawEmail`           |
| `SendEmail` with `Content.Template` | `ses:SendTemplatedEmail`     |
| `SendBulkEmail`                     | `ses:SendBulkTemplatedEmail` |

The [Service Authorization Reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonses.html)
lists these actions for the two operations. The mapping to each kind of content is inferred from
the names of the actions.

`ses:Recipients`, `ses:FromDisplayName`, `ses:FeedbackAddress` and `ses:ApiVersion` are supplied as
condition keys alongside `ses:FromAddress`.

`ses:ListEmailIdentities`, `ses:GetAccount` and `ses:PutAccountDetails` have no resource type at all
on real SES, and only a policy written against `*` allows them. A policy scoped to identity ARNs
allows none of the three. Not even one written against `identity/*`, the intuitive reading and the
wrong one.

IAM is evaluated before the identity check, as it is on real AWS. A caller with no permission is
refused whether or not its identities are verified. The error a test sees says which of the two is
wrong.

## SDK interception

An intercepted `SESv2Client` reaches simulated SES, served in process:

```typescript sim-ses-sdk-interception
/**
 * Application code sending through an intercepted SES client.
 */

import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2";

import { SimSdk } from "@kensio/yulin/sdk";

using simSdk = new SimSdk();
simSdk.intercept(SESv2Client);

const scoped = simSdk.simAws.accountRegionScope(
  simSdk.simAws.defaultAccountId,
  "eu-west-2",
);

scoped.sesV2().verifyIdentity("example.com");
scoped.sesV2().verifyIdentity("example.org");

// Ordinary application code, unaware it is not talking to AWS.
const client = new SESv2Client({ region: "eu-west-2" });

await client.send(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there" } },
      },
    },
  }),
);

// "Welcome"
console.log(scoped.sesV2().sentEmails()[0]?.subject);
```

## Reading the account

`GetAccount` reports whether the account has production access and what it may send:

```typescript sim-ses-account
/**
 * Reading the sandbox state and the sending limits.
 */

import { GetAccountCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const account = await new SimAws()
  .sesV2()
  .getAccount(new GetAccountCommand({}));

// false 200 1
console.log(
  account.ProductionAccessEnabled,
  account.SendQuota?.Max24HourSend,
  account.SendQuota?.MaxSendRate,
);
```

The quota figures are the real sandbox and production ones, and both are reported without being
enforced. `SentLast24Hours` counts what was actually sent, on the simulated clock. A test that moves
time forward past the window sees the count fall the way an account's would.

`PutAccountSendingAttributes` pauses sending for the account. Every send is then refused with
`SendingPausedException` until it is turned back on.

## Simulated commands

| Command                                      | Notes                                                                                                     |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `SendEmail`                                  | `Content.Simple`, `Content.Template` and `Content.Raw`. Recorded rather than delivered.                   |
| `SendBulkEmail`                              | Up to 50 entries, with a status for each.                                                                 |
| `CreateEmailIdentity`                        | Starts unverified. `Tags`, `DkimSigningAttributes` and `ConfigurationSetName` are held and reported back. |
| `GetEmailIdentity`                           | Reports the DKIM, MAIL FROM, feedback, configuration set and tag settings the identity holds.             |
| `ListEmailIdentities`                        | Paged with `PageSize` and `NextToken`.                                                                    |
| `DeleteEmailIdentity`                        |                                                                                                           |
| `PutEmailIdentityDkimAttributes`             |                                                                                                           |
| `PutEmailIdentityDkimSigningAttributes`      | `AWS_SES` and `EXTERNAL` origins. The private key is not kept.                                            |
| `PutEmailIdentityMailFromAttributes`         |                                                                                                           |
| `PutEmailIdentityFeedbackAttributes`         |                                                                                                           |
| `PutEmailIdentityConfigurationSetAttributes` |                                                                                                           |
| `CreateEmailTemplate`                        | `Tags` are refused.                                                                                       |
| `GetEmailTemplate`                           | Reports the wording with its placeholders unrendered.                                                     |
| `UpdateEmailTemplate`                        | Replaces the wording outright, keeping the creation time.                                                 |
| `ListEmailTemplates`                         | Names and creation times only, paged.                                                                     |
| `DeleteEmailTemplate`                        |                                                                                                           |
| `CreateConfigurationSet`                     | `TrackingOptions`, `VdmOptions`, `ArchivingOptions` and `Tags` are refused.                               |
| `GetConfigurationSet`                        | Reports applied defaults and preserves whether suppression options were absent.                           |
| `ListConfigurationSets`                      | Names only, paged with `PageSize` and `NextToken`.                                                        |
| `DeleteConfigurationSet`                     |                                                                                                           |
| `PutConfigurationSetSuppressionOptions`      | `SuppressionScope` and `ValidationOptions` are refused.                                                   |
| `PutConfigurationSetSendingOptions`          |                                                                                                           |
| `PutConfigurationSetDeliveryOptions`         | `SharedPoolDeliveryMode` is refused.                                                                      |
| `PutConfigurationSetReputationOptions`       |                                                                                                           |
| `CreateConfigurationSetEventDestination`     | SNS, EventBridge, Firehose and CloudWatch. `PinpointDestination` is refused.                              |
| `GetConfigurationSetEventDestinations`       |                                                                                                           |
| `UpdateConfigurationSetEventDestination`     | Replaces the whole definition.                                                                            |
| `DeleteConfigurationSetEventDestination`     |                                                                                                           |
| `GetAccount`                                 | Reports `SuppressionAttributes` alongside the quota.                                                      |
| `PutAccountDetails`                          | `MailType` and `WebsiteURL` are required, as on real SES.                                                 |
| `PutAccountSendingAttributes`                |                                                                                                           |
| `PutAccountSuppressionAttributes`            | No reasons at all turns the suppression list off.                                                         |
| `PutSuppressedDestination`                   | Accepted in the sandbox, which real SES refuses.                                                          |
| `GetSuppressedDestination`                   |                                                                                                           |
| `ListSuppressedDestinations`                 | Paged, and narrowed by `Reasons`, `StartDate` and `EndDate`.                                              |
| `DeleteSuppressedDestination`                | Removing an address that is not on the list succeeds.                                                     |

Anything else refuses on send with `SimSdkUnsupportedCommandError`.

A `CreateEmailIdentity` carrying tags needs `ses:TagResource` as well as `ses:CreateEmailIdentity`.
Both actions see the tags as `aws:RequestTag/<key>` and their keys as `aws:TagKeys`.

## Divergences and limitations

- **Verification is a simulator call.** `verifyIdentity` has no counterpart on AWS. It is the only
  way an identity becomes verified here, because the real mechanisms are an emailed link and a DNS
  record.
- **Production access is granted on request.** Real SES has a human review it first.
- **Send quotas are reported, not enforced.** A send past the daily figure still succeeds, and
  a per-second rate would cost real time to respect.
- **Templates render the built-in Handlebars blocks and nothing else.** `lookup`, subexpressions,
  block parameters and arguments to a partial are refused at the template.
- **Template data holding an object where the template wants a value is refused.** Handlebars would
  render `[object Object]`.
- **A name an `{{#each}}` item lacks is a rendering failure**, even where the data around the item
  has one. AWS does not document whether SES looks outside the item. `{{../name}}` asks for it.
- **Nothing is delivered.** Every recipient outside the mailbox simulator accepts its message at
  once. A bounce or complaint comes from `recordFeedback` or a mailbox simulator address.
- **Some event types are never published.** Opens and clicks need link and image tracking. Delivery
  delays and subscription changes are left out too.
- **A message that fails to render publishes `SEND` and then `RENDERING_FAILURE`.** AWS does not say
  whether the `SEND` event is published for one.
- **Events have the message tags the sender gave, and SES's own for the set, sender domain and
  caller.** The `ses:source-ip` and `ses:outgoing-ip` tags are absent.
- **A topic is first checked when an event is published.** AWS sends the topic a test
  notification. A topic that is missing or not permitted shows up in `eventDeliveryFailures()`.
- **Delivery and reputation options are held and read back.** They change nothing about a send.
- **Some inputs of a send are refused by name.** They are `ListManagementOptions`,
  `ConfigurationOverrides`, `EndpointId`, `TenantName` and the two identity ARNs for sending
  authorization.
- **Tenant-level suppression lists are left out.** A suppression command carrying `TenantName` is
  refused rather than answered from the account-level list.
- **`PutSuppressedDestination` works in the sandbox.** Real SES refuses it until an account has
  production access.
- **DKIM tokens are made up.** They are stable per identity so a test can assert on them, and they
  prove no ownership of anything.
- **Four resource types deploy.** `AWS::SES::ContactList`, `AWS::SES::ReceiptRule` and the rest are
  left out.
- **SES v2 only.** The older `@aws-sdk/client-ses` API is absent.
- **DKIM and MAIL FROM domains are recorded, never performed.** An identity reports the signing and
  envelope sender settings it was given. No message is signed, no signature is checked, and
  no MX record is looked for. Deliverability is decided outside AWS, where a test process cannot
  follow.
- **Sending authorization policies are left out.** A Cognito user pool sending through an identity
  is checked only for that identity being verified, where real Cognito needs a policy on the
  identity allowing it as well.
