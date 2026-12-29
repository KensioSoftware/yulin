import { assertIdentical } from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simAwsSourceIpHeaderName } from "../../../iam/request/sim-aws-source-ip-header.js";
import type { LambdaAtEdge } from "../../typings/lambda-at-edge.namespace.js";
import {
  countingOrigin,
  distributionServing,
} from "../../../../../test/cloudfront/cache-fixture.js";
import { makeEdgeFunctionVersionArn } from "../../../../../test/cloudfront/edge-function-fixture.js";

describe("The clientIp a simulated Lambda@Edge origin event reports", () => {
  it("stays the viewer's where a handler rewrites X-Forwarded-For", async () => {
    // Given an origin-request function claiming another address, and an
    // origin-response function that reports the clientIp it reads.
    const simAws = new SimAws();
    const requestFunctionArn = await makeEdgeFunctionVersionArn({
      simAws,
      functionName: "claim-address",
      handler: (event: LambdaAtEdge.OriginRequestEvent) => {
        const { request } = event.Records[0].cf;
        request.headers["x-forwarded-for"] = [
          { key: "X-Forwarded-For", value: "203.0.113.9" },
        ];

        return request;
      },
    });
    const responseFunctionArn = await makeEdgeFunctionVersionArn({
      simAws,
      functionName: "report-client",
      handler: (event: LambdaAtEdge.OriginResponseEvent) => {
        const { request, response } = event.Records[0].cf;

        return {
          ...response,
          headers: {
            ...response.headers,
            "x-client-ip": [{ key: "X-Client-Ip", value: request.clientIp }],
          },
        };
      },
    });
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      {
        LambdaFunctionAssociations: {
          Quantity: 2,
          Items: [
            {
              EventType: "origin-request",
              LambdaFunctionARN: requestFunctionArn,
            },
            {
              EventType: "origin-response",
              LambdaFunctionARN: responseFunctionArn,
            },
          ],
        },
      },
    );
    const viewerIp = faker.internet.ipv4({ network: "test-net-2" });

    // When a viewer asks for a page.
    const response = await new SimAwsHttp({ simAws }).fetch(
      `https://${distributionId}.cloudfront.net/page`,
      { headers: { [simAwsSourceIpHeaderName]: viewerIp } },
    );

    // Then the origin-response function read the viewer's own address.
    assertIdentical(response.headers.get("x-client-ip"), viewerIp);
  });
});
