/**
 * Checking that a call asked for the Flex tier.
 */

import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const answered = await simAws.bedrock().converse(
  new ConverseCommand({
    modelId: "global.moonshotai.kimi-k3.1",
    messages: [{ role: "user", content: [{ text: "Summarise entry 1042" }] }],
    serviceTier: { type: "flex" },
  }),
);

console.log(answered.serviceTier?.type); // "flex"

const [invocation] = simAws.bedrock().recordedInvocations();

console.log(invocation?.operation); // "Converse"
console.log(invocation?.modelId); // "global.moonshotai.kimi-k3.1"
console.log(invocation?.serviceTier); // "flex"
