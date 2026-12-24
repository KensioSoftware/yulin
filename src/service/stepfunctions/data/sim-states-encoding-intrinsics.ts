import { createHash } from "node:crypto";

import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimStatesIntrinsicFunction } from "./sim-states-intrinsic-function.type.js";
import type { SimStatesIntrinsicValues } from "./sim-states-intrinsic-values.js";

const hashAlgorithms = new Map([
  ["MD5", "md5"],
  ["SHA-1", "sha1"],
  ["SHA-256", "sha256"],
  ["SHA-384", "sha384"],
  ["SHA-512", "sha512"],
]);

/**
 * The intrinsic functions that encode and hash strings.
 */
export const simStatesEncodingIntrinsics: readonly (readonly [
  string,
  SimStatesIntrinsicFunction,
])[] = [
  [
    "States.Base64Encode",
    (values): JSONValue =>
      Buffer.from(values.take(1).shortString(0)).toString("base64"),
  ],
  [
    "States.Base64Decode",
    (values): JSONValue =>
      Buffer.from(values.take(1).shortString(0), "base64").toString(),
  ],
  ["States.Hash", hash],
];

function hash(values: SimStatesIntrinsicValues): JSONValue {
  const data = values.take(2).shortString(0);
  const algorithm = hashAlgorithms.get(values.string(1));

  return algorithm === undefined
    ? values.fail(
        `needs one of ${hashAlgorithms.keys().toArray().join(", ")} as its ` +
          "algorithm",
      )
    : createHash(algorithm).update(data).digest("hex");
}
