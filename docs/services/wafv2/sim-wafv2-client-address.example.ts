/**
 * Allowing one country, and the office wherever it is.
 */

import { CreateIPSetCommand, CreateWebACLCommand } from "@aws-sdk/client-wafv2";

import { SimAws } from "@kensio/yulin";

const waf = new SimAws().wafV2();

const visibility = {
  SampledRequestsEnabled: false,
  CloudWatchMetricsEnabled: false,
  MetricName: "site",
};

const office = await waf.createIpSet(
  new CreateIPSetCommand({
    Name: "office",
    Scope: "REGIONAL",
    IPAddressVersion: "IPV4",
    Addresses: ["198.51.100.0/24"],
  }),
);

const created = await waf.createWebAcl(
  new CreateWebACLCommand({
    Name: "site-acl",
    Scope: "REGIONAL",
    DefaultAction: { Block: {} },
    VisibilityConfig: visibility,
    Rules: [
      {
        Name: "allow-office",
        Priority: 0,
        Action: { Allow: {} },
        Statement: { IPSetReferenceStatement: { ARN: office.Summary!.ARN } },
        VisibilityConfig: visibility,
      },
      {
        Name: "allow-gb",
        Priority: 1,
        Action: { Allow: {} },
        Statement: { GeoMatchStatement: { CountryCodes: ["GB"] } },
        VisibilityConfig: visibility,
      },
    ],
  }),
);

waf.clientOrigins().onAddress("203.0.113.0/24", { country: "GB", asn: 64_500 });

const visit = (sourceIp: string): string =>
  waf.evaluateRequest({
    webAclArn: created.Summary!.ARN,
    request: new Request("https://www.example.com/"),
    sourceIp,
  }).action;

// "ALLOW"
console.log(visit("198.51.100.7"));

// "ALLOW"
console.log(visit("203.0.113.9"));

// "BLOCK"
console.log(visit("192.0.2.1"));
