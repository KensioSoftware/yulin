/**
 * Expiring a simulated parameter by moving the clock.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
simAws.clock().freeze();
await simAws.clock().setTo(new Date("2027-03-01T09:00:00.000Z"));

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/trial-token",
    Type: "String",
    Tier: "Advanced",
    Value: "abc123",
    Policies: JSON.stringify([
      {
        Type: "Expiration",
        Version: "1.0",
        Attributes: { Timestamp: "2027-03-31T09:00:00.000Z" },
      },
    ]),
  }),
);

await simAws.clock().advanceBy({ days: 31 });

console.log(simAws.ssm().findParameter("/myapp/prod/trial-token")); // undefined
