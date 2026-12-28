import {
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
} from "@aws-sdk/client-lambda";
import {
  assertObjectEquals,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { grantPublicFunctionUrl } from "../../../../test/lambda/public-url-fixture.js";
import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { SimAws } from "../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../function/code/lambda-zip-file-input.js";

const megabyte = 1024 * 1024;

describe("the size a Function URL request and response may be", () => {
  /** A URL whose function answers with as many bytes as `?answer=` asks. */
  async function sizedUrl(invokeMode: "BUFFERED" | "RESPONSE_STREAM") {
    const simAws = new SimAws();
    const received: number[] = [];
    await simAws.lambda().createFunction(
      new CreateFunctionCommand({
        FunctionName: "sized",
        Role: `arn:aws:iam::${simAws.defaultAccountId}:role/SizedRole`,
        Code: {
          ZipFile: makeLambdaZipFileInput(
            (event: {
              body?: string;
              queryStringParameters?: { answer?: string };
            }) => {
              received.push(event.body?.length ?? 0);

              return "x".repeat(
                Number(event.queryStringParameters?.answer ?? 0),
              );
            },
          ),
        },
      }),
    );
    const { FunctionUrl } = await simAws.lambda().createFunctionUrlConfig(
      new CreateFunctionUrlConfigCommand({
        FunctionName: "sized",
        AuthType: "NONE",
        InvokeMode: invokeMode,
      }),
    );
    await grantPublicFunctionUrl(simAws.lambda(), "sized");
    const url = new SimAwsLocalUrl({ input: FunctionUrl }).toString();
    const http = new SimAwsHttp({ simAws });

    return {
      received,
      post: async (
        body: string | Uint8Array<ArrayBuffer>,
        contentType: string,
      ) =>
        await http.fetch(url, {
          method: "POST",
          body,
          headers: { "content-type": contentType },
        }),
      answering: async (bytes: number) =>
        await http.fetch(`${url}?answer=${String(bytes)}`),
    };
  }

  it("refuses a binary body whose base64 is over 6 MB", async () => {
    // Given a function behind a URL.
    const { post, received } = await sizedUrl("BUFFERED");

    // When it is sent 5 MB as text, and then as binary.
    const text = await post("x".repeat(5 * megabyte), "text/plain");
    const binary = await post(
      new Uint8Array(5 * megabyte),
      "application/octet-stream",
    );

    // Then the binary body never reached the handler, since base64 makes the
    // event over 6 MB.
    assertResponseStatus(text, 200, await describeResponse(text));
    assertResponseStatus(binary, 413, await describeResponse(binary));
    assertObjectEquals(await binary.json(), {
      Message: "Request Entity Too Large",
    });
    assertObjectEquals(received, [5 * megabyte]);
  });

  it("holds a buffered response to 6 MB, and a streamed one to more", async () => {
    // Given the function behind a buffered URL and a streaming one.
    const buffered = await sizedUrl("BUFFERED");
    const streaming = await sizedUrl("RESPONSE_STREAM");

    // When each answers with 7 MB.
    const refused = await buffered.answering(7 * megabyte);
    const answered = await streaming.answering(7 * megabyte);

    // Then only the buffered URL reports a bad gateway.
    assertResponseStatus(refused, 502, await describeResponse(refused));
    assertResponseStatus(answered, 200, await describeResponse(answered));
  });
});
