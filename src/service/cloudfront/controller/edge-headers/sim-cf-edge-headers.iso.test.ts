import { CreateFunctionCommand } from "@aws-sdk/client-cloudfront";
import {
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  assertStringEndsWith,
  assertStringMatches,
  assertUndefined,
  describeResponse,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simAwsSourceIpHeaderName } from "../../../iam/request/sim-aws-source-ip-header.js";
import { simWafCreateWebAclFactory } from "../../../wafv2/command/web-acl/sim-waf-create-web-acl.factory.js";
import { simWafCloudFrontRegion } from "../../../wafv2/scope/sim-waf-scope.js";
import { createSimWafWebAcl } from "../../../wafv2/sim-wafv2.fixture.js";
import { simWafRuleFactory } from "../../../wafv2/web-acl/sim-waf-rule.factory.js";
import { SimCloudFrontCacheKey } from "../../cache-policy/sim-cf-cache-key.js";
import { SimCloudFrontCachePolicy } from "../../cache-policy/sim-cf-cache-policy.js";
import { makeCffFunctionCodeInput } from "../../cff/function-code-input/cff-function-code-input.js";
import { simCfManagedOriginRequestPolicyIds } from "../../origin-request-policy/sim-cf-managed-origin-request-policies.js";
import type { CloudFrontFunction } from "../../typings/cloudfront-functions.namespace.js";
import type { LambdaAtEdge } from "../../typings/lambda-at-edge.namespace.js";
import {
  countingOrigin,
  distributionServing,
  readNumber,
} from "../../../../../test/cloudfront/cache-fixture.js";
import { makeEdgeFunctionVersionArn } from "../../../../../test/cloudfront/edge-function-fixture.js";

const phoneUserAgent =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0.0.0 Mobile Safari/537.36";

/**
 * Ask a Distribution for a page over the simulated HTTP boundary, where a
 * request says which address it comes from.
 */
async function viewerFetch(
  simAws: SimAws,
  distributionId: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return await new SimAwsHttp({ simAws }).fetch(
    `https://${distributionId}.cloudfront.net/page`,
    { headers },
  );
}

/**
 * The headers the Origin behind an answer was sent.
 */
async function originHeaders(
  response: Response,
): Promise<Record<string, string>> {
  assertResponseStatus(response, 200, await describeResponse(response));

  return ((await response.json()) as { headers: Record<string, string> })
    .headers;
}

describe("The headers simulated CloudFront writes", () => {
  it("names itself and the request to the viewer and to the Origin", async () => {
    // Given a Distribution in front of an Origin that reports what it reads.
    const simAws = new SimAws();
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
    );

    // When a viewer asks it for a page.
    const response = await viewerFetch(simAws, distributionId);

    // Then the viewer reads both headers on the answer.
    const via = response.headers.get("via");
    const requestId = response.headers.get("x-amz-cf-id");
    assertNonNullable(via);
    assertNonNullable(requestId);
    assertStringMatches(
      via,
      /^1\.1 [\da-z]+\.cloudfront\.net \(CloudFront\)$/u,
    );

    // And the Origin read the same two on the request.
    const sent = await originHeaders(response);
    assertIdentical(sent["via"], via);
    assertIdentical(sent["x-amz-cf-id"], requestId);
  });

  it("adds the viewer's address to the X-Forwarded-For it passes on", async () => {
    // Given an origin-request function that answers with what it reads.
    const simAws = new SimAws();
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      {
        LambdaFunctionAssociations: {
          Quantity: 1,
          Items: [
            {
              EventType: "origin-request",
              LambdaFunctionARN: await makeEdgeFunctionVersionArn({
                simAws,
                functionName: "echo-forwarded",
                handler: (
                  event: LambdaAtEdge.OriginRequestEvent,
                ): LambdaAtEdge.Response => {
                  const { clientIp, headers } = event.Records[0].cf.request;

                  return {
                    status: "200",
                    body: `${clientIp} from ${headers["x-forwarded-for"]?.[0]?.value}`,
                  };
                },
              }),
            },
          ],
        },
      },
    );

    // When a viewer behind a proxy of its own asks for a page.
    const response = await viewerFetch(simAws, distributionId, {
      [simAwsSourceIpHeaderName]: "198.51.100.7",
      "x-forwarded-for": "192.0.2.4",
    });

    // Then the address CloudFront was called from is on the end of the list.
    assertIdentical(
      await response.text(),
      "198.51.100.7 from 192.0.2.4, 198.51.100.7",
    );
  });

  it("tells a viewer-request Lambda@Edge function the viewer's address", async () => {
    // Given a viewer-request function that answers with what it reads.
    const simAws = new SimAws();
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      {
        OriginRequestPolicyId:
          simCfManagedOriginRequestPolicyIds.allViewerAndCloudFrontHeaders2022,
        LambdaFunctionAssociations: {
          Quantity: 1,
          Items: [
            {
              EventType: "viewer-request",
              LambdaFunctionARN: await makeEdgeFunctionVersionArn({
                simAws,
                functionName: "echo-viewer",
                handler: (
                  event: LambdaAtEdge.RequestEvent,
                ): LambdaAtEdge.Response => {
                  const { clientIp, headers } = event.Records[0].cf.request;

                  return {
                    status: "200",
                    body: JSON.stringify({
                      clientIp,
                      device: headers["cloudfront-is-mobile-viewer"],
                    }),
                  };
                },
              }),
            },
          ],
        },
      },
    );
    const viewerIp = faker.internet.ipv4();

    // When a viewer asks for a page.
    const response = await viewerFetch(simAws, distributionId, {
      [simAwsSourceIpHeaderName]: viewerIp,
    });

    // Then the event carries the address. CloudFront writes its own headers
    // once this event is over.
    const seen = (await response.json()) as {
      clientIp: string;
      device?: unknown;
    };
    assertIdentical(seen.clientIp, viewerIp);
    assertUndefined(seen.device);
  });

  it("tells a CloudFront Function the viewer's address and device", async () => {
    // Given a viewer-request Function that turns phones away, on a Behavior
    // whose policy names the device headers.
    const simAws = new SimAws();
    const created = await simAws.cloudFront().createFunction(
      new CreateFunctionCommand({
        Name: "echo-device",
        FunctionConfig: { Comment: "", Runtime: "cloudfront-js-2.0" },
        FunctionCode: makeCffFunctionCodeInput(
          (
            event: CloudFrontFunction.ViewerRequestEvent,
          ): CloudFrontFunction.Response => ({
            statusCode: 302,
            headers: {
              location: {
                value:
                  `/${event.viewer.ip}/` +
                  `${event.request.headers["cloudfront-is-mobile-viewer"]?.value}`,
              },
            },
          }),
        ),
      }),
    );
    const functionArn = created.FunctionMetadata.FunctionARN;
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      {
        OriginRequestPolicyId:
          simCfManagedOriginRequestPolicyIds.allViewerAndCloudFrontHeaders2022,
        FunctionAssociations: {
          Quantity: 1,
          Items: [{ EventType: "viewer-request", FunctionARN: functionArn }],
        },
      },
    );

    // When a phone asks for a page.
    const response = await viewerFetch(simAws, distributionId, {
      [simAwsSourceIpHeaderName]: "198.51.100.7",
      "user-agent": phoneUserAgent,
    });

    // Then the Function read both.
    assertIdentical(response.headers.get("location"), "/198.51.100.7/true");
  });

  it("describes the viewer to the Origin where a policy names the headers", async () => {
    // Given a Behavior on the managed policy carrying CloudFront's headers.
    const simAws = new SimAws();
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      {
        OriginRequestPolicyId:
          simCfManagedOriginRequestPolicyIds.allViewerAndCloudFrontHeaders2022,
      },
    );

    // When a viewer claims an address of its own, and the test states the
    // country it is in.
    const sent = await originHeaders(
      await viewerFetch(simAws, distributionId, {
        [simAwsSourceIpHeaderName]: "2001:db8::7",
        "cloudfront-viewer-address": "203.0.113.9:443",
        "cloudfront-viewer-country": "NZ",
      }),
    );

    // Then CloudFront's own address replaced the claim, and the country is the
    // one the test stated.
    assertStringMatches(
      sent["cloudfront-viewer-address"] ?? "",
      /^\[2001:db8::7\]:\d+$/u,
    );
    assertIdentical(sent["cloudfront-viewer-country"], "NZ");
    assertIdentical(sent["cloudfront-is-desktop-viewer"], "true");
  });

  it("leaves its headers off where no policy names them", async () => {
    // Given a Behavior on a policy carrying the viewer's headers alone.
    const simAws = new SimAws();
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      { OriginRequestPolicyId: simCfManagedOriginRequestPolicyIds.allViewer },
    );

    // When a viewer asks for a page.
    const sent = await originHeaders(await viewerFetch(simAws, distributionId));

    // Then the Origin is told nothing of the viewer's address or device.
    assertUndefined(sent["cloudfront-viewer-address"]);
    assertUndefined(sent["cloudfront-is-desktop-viewer"]);
  });

  it("caches a page per device where the cache policy names the header", async () => {
    // Given a cache policy keyed on whether the viewer is a phone.
    const simAws = new SimAws();
    const policy = new SimCloudFrontCachePolicy({
      name: `per-device-${faker.string.uuid()}`,
      cacheKey: new SimCloudFrontCacheKey({
        headerBehavior: "whitelist",
        headers: ["CloudFront-Is-Mobile-Viewer"],
      }),
    });
    simAws.cloudFront().addCachePolicy(policy);
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      { CachePolicyId: policy.id },
    );

    // When a desktop, a phone and a second phone ask for the same page.
    const desktop = await viewerFetch(simAws, distributionId);
    const phone = await viewerFetch(simAws, distributionId, {
      "user-agent": phoneUserAgent,
    });
    const secondPhone = await viewerFetch(simAws, distributionId, {
      "user-agent": phoneUserAgent,
    });

    // Then the phones share an entry the desktop does not.
    assertIdentical(await readNumber(desktop), 1);
    assertIdentical(await readNumber(phone), 2);
    assertIdentical(await readNumber(secondPhone), 2);
  });

  it("tells the viewer the scheme an HTTPS-only Behavior was reached over", async () => {
    // Given a Behavior taking viewers over HTTPS alone.
    const simAws = new SimAws();
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      {
        ViewerProtocolPolicy: "redirect-to-https",
        OriginRequestPolicyId:
          simCfManagedOriginRequestPolicyIds.allViewerAndCloudFrontHeaders2022,
      },
    );

    // When it is asked for a page on localhost, which is served over HTTP.
    const sent = await originHeaders(await viewerFetch(simAws, distributionId));

    // Then the Origin reads the scheme a viewer uses against CloudFront.
    assertIdentical(sent["cloudfront-forwarded-proto"], "https");
  });

  it("puts the viewer's address in front of the web ACL", async () => {
    // Given a web ACL limiting how many requests one address may make.
    const simAws = new SimAws();
    const { ARN: webAclArn } = await createSimWafWebAcl(
      simAws.region(simWafCloudFrontRegion).account().wafV2(),
      simWafCreateWebAclFactory.make({
        Scope: "CLOUDFRONT",
        Rules: [
          {
            ...simWafRuleFactory.make({ Name: "one-address" }),
            Action: { Block: {} },
            Statement: {
              RateBasedStatement: { Limit: 10, AggregateKeyType: "IP" },
            },
          },
        ],
      }),
    );
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      {},
      { WebACLId: webAclArn },
    );

    // When one address goes over the limit and another asks for a page.
    const overLimit = { [simAwsSourceIpHeaderName]: "198.51.100.7" };

    await Promise.all(
      Array.from({ length: 10 }, async () =>
        viewerFetch(simAws, distributionId, overLimit),
      ),
    );

    const blocked = await viewerFetch(simAws, distributionId, overLimit);
    const allowed = await viewerFetch(simAws, distributionId, {
      [simAwsSourceIpHeaderName]: "198.51.100.8",
    });

    // Then only the first is blocked, on an answer that still names CloudFront.
    assertResponseStatus(blocked, 403, await describeResponse(blocked));
    assertStringEndsWith(blocked.headers.get("via") ?? "", "(CloudFront)");
    assertResponseStatus(allowed, 200, await describeResponse(allowed));
  });
});
