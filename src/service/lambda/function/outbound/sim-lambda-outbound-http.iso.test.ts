import {
  CreateAccessKeyCommand,
  CreateUserCommand,
  PutUserPolicyCommand,
} from "@aws-sdk/client-iam";
import { CreateBucketCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertFalse,
  assertIdentical,
  assertResponseStatus,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { signAwsRequest } from "../../../../../test/sigv4/sign-aws-request.js";
import { simCognitoHosted } from "../../../../../test/cognito/federation-fixture.js";
import { simHttpApiLambdaProxyFactory } from "../../../apigatewayv2/api/sim-http-api-lambda-proxy.factory.js";
import { simWebSocketApiLambdaProxyFactory } from "../../../apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimElbV2Result } from "../../../elbv2/serve/sim-elbv2-event.type.js";
import { simElbV2LambdaTargetFactory } from "../../../elbv2/serve/sim-elbv2-lambda-target.factory.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import { makeSimLambdaOutboundHttp } from "./sim-lambda-outbound-http.factory.js";

describe("What a simulated environment answers its functions for", () => {
  it("serves the AWS service API endpoints and the hostnames it resolves", async () => {
    // Given a simulation with a pool served on a hosted domain.
    const setUp = await simCognitoHosted();
    const outbound = makeSimLambdaOutboundHttp({
      simAws: setUp.simAws,
      regionName: "eu-west-2",
    });

    // Then an AWS service API endpoint is the simulation's to answer.
    assertTrue(outbound.serves("dynamodb.eu-west-2.amazonaws.com"));

    // And so is the hostname the pool's domain is served on, which is not one
    // of those.
    assertTrue(outbound.serves(setUp.domainHost));

    // And a hostname the simulation serves nothing at is not.
    assertFalse(outbound.serves("api.example.com"));
  });

  it("answers a hostname simulated Route53 resolves", async () => {
    // Given the same simulation.
    const setUp = await simCognitoHosted();
    const outbound = makeSimLambdaOutboundHttp({ simAws: setUp.simAws });

    // When a request arrives for the pool's hosted domain.
    const response = await outbound.fetch(
      new Request(`https://${setUp.domainHost}/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "grant_type=authorization_code",
      }),
    );

    // Then the simulated domain answered it, as it answers a browser: the
    // request named no app client, so it is refused rather than routed
    // somewhere else.
    assertResponseStatus(response, 400, await describeResponse(response));
    assertIdentical(
      ((await response.json()) as { error: string }).error,
      "invalid_client",
    );
  });

  it("serves a document an AWS service API endpoint publishes", async () => {
    // Given a simulation with a user pool.
    const setUp = await simCognitoHosted();
    const outbound = makeSimLambdaOutboundHttp({ simAws: setUp.simAws });

    // When a request arrives for the pool's JWKS at the regional Cognito
    // endpoint, carrying no Command and nothing to sign it with.
    const response = await outbound.fetch(
      new Request(
        `https://cognito-idp.eu-west-2.amazonaws.com/${setUp.userPoolId}/.well-known/jwks.json`,
      ),
    );

    // Then the pool published it, as it publishes it to a browser.
    assertResponseStatus(response, 200, await describeResponse(response));
  });

  it("answers a signed request to S3's own endpoint from the Bucket", async () => {
    // Given a simulation holding an Object, and a request signed the way a
    // bundled SDK signs one inside a function, with credentials nothing in
    // the simulation would verify.
    const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
    const bucketName = faker.string.alpha({ length: 10, casing: "lower" });
    const greeting = faker.lorem.sentence();
    await simAws
      .s3()
      .createBucket(new CreateBucketCommand({ Bucket: bucketName }));
    await simAws.s3().putObject(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: "greeting.txt",
        Body: greeting,
      }),
    );
    const outbound = makeSimLambdaOutboundHttp({ simAws });

    // When it arrives.
    const response = await outbound.fetch(
      new Request(
        `https://${bucketName}.s3.eu-west-2.amazonaws.com/greeting.txt`,
        {
          headers: {
            authorization:
              "AWS4-HMAC-SHA256 Credential=ASIAEXAMPLE/20260818/eu-west-2/" +
              "s3/aws4_request, SignedHeaders=host, Signature=00",
          },
        },
      ),
    );

    // Then it was read as the AWS API request it is, and simulated S3
    // answered it with the Object.
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), greeting);
  });

  it("answers from the Bucket when its name is the id of a WebSocket API", async () => {
    // Given a Bucket named after a WebSocket API, holding an Object whose Key
    // looks like a connection
    const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
    const { apiId } = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    const greeting = faker.lorem.sentence();
    await simAws.s3().createBucket(new CreateBucketCommand({ Bucket: apiId }));
    await simAws.s3().putObject(
      new PutObjectCommand({
        Bucket: apiId,
        Key: "dev/@connections/one",
        Body: greeting,
      }),
    );

    // And a User who may read it
    const iam = simAws.iam();
    const username = faker.internet.username();
    await iam.createUser(new CreateUserCommand({ UserName: username }));
    await iam.putUserPolicy(
      new PutUserPolicyCommand({
        UserName: username,
        PolicyName: "ReadObjects",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: "s3:GetObject", Resource: "*" },
        }),
      }),
    );
    const { AccessKey } = await iam.createAccessKey(
      new CreateAccessKeyCommand({ UserName: username }),
    );

    // When a function sends the User's signed request for the Object
    const { request } = await signAwsRequest({
      url: `https://${apiId}.s3.eu-west-2.sim-aws.localhost/dev/@connections/one`,
      credentials: {
        accessKeyId: AccessKey.AccessKeyId,
        secretAccessKey: AccessKey.SecretAccessKey,
      },
      service: "s3",
      region: "eu-west-2",
      signingDate: simAws.now(),
    });
    const response = await makeSimLambdaOutboundHttp({ simAws }).fetch(request);

    // Then S3 answers with the Object
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), greeting);
  });

  it("leaves a signed request to a service endpoint to be routed as a Command", async () => {
    // Given a simulation, and a signed request to a service whose serialized
    // requests it cannot read back.
    const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
    const outbound = makeSimLambdaOutboundHttp({ simAws });

    // When it arrives.
    const error = await assertThrowsErrorAsync(async () =>
      outbound.fetch(
        new Request(
          "https://email.eu-west-2.amazonaws.com/v2/email/outbound-emails",
          {
            method: "POST",
            headers: {
              authorization:
                "AWS4-HMAC-SHA256 Credential=ASIAEXAMPLE/20260818/eu-west-2/" +
                "ses/aws4_request, SignedHeaders=host, Signature=00",
            },
          },
        ),
      ),
    );

    // Then it was read as the AWS API request it is, and refused as one, so
    // that a bundled SDK is told what to do about the protocol its requests
    // cannot be routed back from.
    assertStringIncludes(error.message, "request to ses");
    assertStringIncludes(error.message, "AWS JSON protocol");
  });

  it("refuses an endpoint it serves nothing at with what a Command would say", async () => {
    // Given a simulation, and an unsigned request to a service endpoint
    // nothing in it answers for.
    const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
    const outbound = makeSimLambdaOutboundHttp({ simAws });

    // When it arrives.
    const error = await assertThrowsErrorAsync(async () =>
      outbound.fetch(new Request("https://sts.eu-west-2.amazonaws.com/")),
    );

    // Then the refusal names the endpoint and says why, rather than reporting
    // a local hostname the request never named.
    assertStringIncludes(error.message, "sts.eu-west-2.amazonaws.com");
  });

  it("prefers a hostname it resolves to the AWS suffix that hostname ends with", async () => {
    // Given a load balancer, whose own DNS name AWS issues under
    // `.elb.amazonaws.com`.
    const simAws = new SimAws();
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      {
        handler: (): SimElbV2Result => ({
          statusCode: 200,
          body: JSON.stringify({ ordered: true }),
        }),
      },
      simAws,
    );
    const outbound = makeSimLambdaOutboundHttp({ simAws });

    // When a request arrives for it.
    const response = await outbound.fetch(
      new Request(`http://${loadBalancer.dnsName}/orders`),
    );

    // Then the load balancer answered, because the hostname it resolves to is
    // the more specific answer to what serves it.
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), '{"ordered":true}');
  });

  it("serves the endpoint of an API it holds, and no other API's", async () => {
    // Given a simulation with an HTTP API
    const simAws = new SimAws();
    const greeting = faker.lorem.sentence();
    const api = await simHttpApiLambdaProxyFactory.make(
      { routeKeys: ["GET /greeting"], handler: (): string => greeting },
      simAws,
    );
    const outbound = makeSimLambdaOutboundHttp({ simAws });

    // Then the endpoint AWS would issue the API is the simulation's to answer.
    assertTrue(outbound.serves(api.hostname));

    // And the endpoint of an API it does not hold is left to the network.
    assertFalse(
      outbound.serves("abcdefghij.execute-api.us-east-1.amazonaws.com"),
    );

    // And when a request arrives for the API, its route answers.
    const response = await outbound.fetch(
      new Request(`${api.apiEndpoint}/greeting`),
    );
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.json(), greeting);
  });

  it("leaves an unsigned request to manage a connection unauthorized", async () => {
    // Given a simulation with a WebSocket API
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    const outbound = makeSimLambdaOutboundHttp({ simAws });

    // When a request nothing signed asks for a connection
    const response = await outbound.fetch(
      new Request(`https://${api.hostname}/dev/@connections/abc%3D`),
    );

    // Then it is refused, because only an SDK call runs as the function's Role
    assertResponseStatus(response, 403, await describeResponse(response));
  });
});
