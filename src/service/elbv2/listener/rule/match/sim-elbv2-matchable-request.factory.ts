import { MappedFactory } from "@kensio/part-factory";

import { simAwsProxiedSourceIp } from "../../../../../serve/http/sim-aws-proxied-connection.js";
import {
  type SimElbV2MatchableRequest,
  simElbV2MatchableRequest,
} from "./sim-elbv2-matchable-request.js";

/**
 * The parts of a request a condition test states.
 */
interface SimElbV2MatchableRequestParts {
  readonly host: string;
  readonly path: string;
  /** The query string, without its leading question mark. */
  readonly query: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly sourceIp: string;
}

/**
 * Builds the request a rule condition is matched against, reading it the way
 * a served request is read.
 */
export const simElbV2MatchableRequestFactory = new MappedFactory<
  SimElbV2MatchableRequestParts,
  SimElbV2MatchableRequest
>(
  () => ({
    host: "shop.example.com",
    path: "/",
    query: "",
    method: "GET",
    headers: {},
    sourceIp: simAwsProxiedSourceIp,
  }),
  (parts) =>
    simElbV2MatchableRequest(
      new Request(`http://${parts.host}${parts.path}?${parts.query}`, {
        method: parts.method,
        headers: parts.headers,
      }),
      parts.sourceIp,
    ),
);
