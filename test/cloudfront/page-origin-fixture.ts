/**
 * An Origin serving one page that a test can change or take down, for tests
 * about what a Distribution does once its copy of the page has expired.
 *
 * This lives under `test/` for the same reasons as the rest of
 * `test/cloudfront/`.
 */

import { DynamicFactory } from "@kensio/part-factory";
import { faker } from "@faker-js/faker";

import type { SimPayload2Event } from "../../src/serve/payload-2/sim-payload-2-event.type.js";
import type { SimAws } from "../../src/service/aws/sim-aws.js";
import { functionUrlHostname } from "./edge-origin-fixture.js";

/**
 * The page as the Origin holds it now, which a test can write to.
 */
export interface OriginPage {
  body: string;
  statusCode: number;
  headers: Record<string, string>;

  /** The headers of every request the Origin has been sent, oldest first. */
  readonly requests: Record<string, string | undefined>[];

  /** What happens elsewhere while the Origin is answering. */
  onRequest?: () => void;
}

/**
 * A page with an ETag, which the Origin asks to have held for a minute.
 */
export const originPageFactory = new DynamicFactory<OriginPage>(() => ({
  body: faker.lorem.sentence(),
  statusCode: 200,
  headers: {
    "cache-control": "max-age=60",
    etag: `"${faker.string.uuid()}"`,
  },
  requests: [],
}));

/**
 * An Origin answering with the page, or with a 304 where the request names the
 * page's own ETag.
 */
export async function pageOrigin(
  simAws: SimAws,
  page: OriginPage,
): Promise<string> {
  return await functionUrlHostname(
    simAws,
    `page-origin-${faker.string.alphanumeric(8)}`,
    (event: SimPayload2Event) => {
      // A Function URL event holds the cookies apart from the other headers.
      page.requests.push({
        ...event.headers,
        cookie: event.cookies?.join("; "),
      });
      page.onRequest?.();

      const { statusCode, headers, body } = page;
      const isHeld =
        statusCode === 200 &&
        headers["etag"] !== undefined &&
        event.headers["if-none-match"] === headers["etag"];

      return isHeld
        ? { statusCode: 304, headers }
        : { statusCode, headers, body };
    },
  );
}
