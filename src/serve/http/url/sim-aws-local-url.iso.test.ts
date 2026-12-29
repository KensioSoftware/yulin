import { assertIdentical, assertInstanceOf } from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAwsLocalUrl } from "./sim-aws-local-url.js";

describe("Simulated AWS local URL", () => {
  it("adds local URL details to a simulated AWS URL", () => {
    const url = new SimAwsLocalUrl({
      input: "https://my-site.s3-website.eu-west-2.sim-aws.localhost/foo/",
      port: "12345",
    });

    assertIdentical(
      url.toString(),
      "http://my-site.s3-website.eu-west-2.sim-aws.localhost:12345/foo/",
    );
  });

  it("replaces an AWS S3 hostname suffix with the local hostname suffix", () => {
    const url = new SimAwsLocalUrl({
      input: "https://my-site.s3.eu-west-2.amazonaws.com/foo/index.html",
      port: "12345",
    });

    assertIdentical(
      url.toString(),
      "http://my-site.s3.eu-west-2.sim-aws.localhost:12345/foo/index.html",
    );
  });

  it("replaces an AWS Lambda Function URL suffix with the local hostname suffix", () => {
    const url = new SimAwsLocalUrl({
      input:
        "https://2sn5f1tes4o11qsj5ue6cb5ndltmgute.lambda-url.eu-west-2.on.aws/hello",
      port: "12345",
    });

    assertIdentical(
      url.toString(),
      "http://2sn5f1tes4o11qsj5ue6cb5ndltmgute.lambda-url.eu-west-2" +
        ".sim-aws.localhost:12345/hello",
    );
  });

  it("replaces an AWS Cognito hostname suffix with the local hostname suffix", () => {
    const url = new SimAwsLocalUrl({
      input:
        "https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_aBcDeFgHi/.well-known/jwks.json",
      port: "12345",
    });

    assertIdentical(
      url.toString(),
      "http://cognito-idp.eu-west-2.sim-aws.localhost:12345" +
        "/eu-west-2_aBcDeFgHi/.well-known/jwks.json",
    );
  });

  it("adds the local hostname suffix to other hostnames", () => {
    const url = new SimAwsLocalUrl({
      input: "https://www.example.test/foo/",
      port: "12345",
    });

    assertIdentical(
      url.toString(),
      "http://www.example.test.sim-aws.localhost:12345/foo/",
    );
  });

  it.each([
    "wss://a1b2c3d4e5.execute-api.eu-west-2.amazonaws.com/dev",
    "wss://a1b2c3d4e5.execute-api.eu-west-2.sim-aws.localhost/dev",
    "ws://a1b2c3d4e5.execute-api.eu-west-2.sim-aws.localhost:8787/dev",
  ])("keeps a WebSocket URL one for a WebSocket client, from %s", (input) => {
    // Given a stage URL of a WebSocket API
    // When it is made local
    const url = new SimAwsLocalUrl({ input, port: "12345" });

    // Then it is a ws URL at the port of the local server
    assertIdentical(
      url.toString(),
      "ws://a1b2c3d4e5.execute-api.eu-west-2.sim-aws.localhost:12345/dev",
    );
  });

  it("converts to a URL instance", () => {
    const simAwsLocalUrl = new SimAwsLocalUrl({
      input: new URL(
        "https://my-site.s3-website.eu-west-2.sim-aws.localhost/foo/",
      ),
      port: "12345",
    });
    const url = simAwsLocalUrl.toURL();

    assertInstanceOf(url, URL);
    assertIdentical(
      url.toString(),
      "http://my-site.s3-website.eu-west-2.sim-aws.localhost:12345/foo/",
    );
  });

  it("removes the localhost suffix from a URL", () => {
    const originalUrl = new SimAwsLocalUrl({
      input: "http://ed4k18jw3kpctq.cloudfront.net.sim-aws.localhost/foo/",
    });
    assertIdentical(
      originalUrl.toString(),
      "http://ed4k18jw3kpctq.cloudfront.net.sim-aws.localhost/foo/",
    );

    const trimmedUrl = originalUrl.withoutLocalhostSuffix();
    assertIdentical(
      trimmedUrl.toString(),
      "http://ed4k18jw3kpctq.cloudfront.net/foo/",
    );
  });
});
