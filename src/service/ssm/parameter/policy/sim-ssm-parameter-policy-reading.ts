import { jsonStringify } from "../../../../util/type-guard/json.js";
import { isRecord } from "../../../../util/type-guard/record.js";
import {
  SimSsmInvalidPolicyAttributeException,
  SimSsmInvalidPolicyTypeException,
} from "../../error/sim-ssm-policy.error.js";
import { SimSsmParameterPolicy } from "./sim-ssm-parameter-policy.js";

const hourMilliseconds = 60 * 60 * 1000;

const unitMilliseconds: ReadonlyMap<unknown, number> = new Map([
  ["Hours", hourMilliseconds],
  ["Days", 24 * hourMilliseconds],
]);

/**
 * ISO_INSTANT or ISO_OFFSET_DATE_TIME, the two formats an expiration takes.
 */
const timestampPattern =
  // The optional parts each start with a different character.
  // oxlint-disable-next-line security/detect-unsafe-regex
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+\-]\d{2}:\d{2})$/v;

/**
 * Read one policy object out of a PutParameter request.
 */
export function simSsmParameterPolicyFrom(
  policy: Readonly<Record<string, unknown>>,
): SimSsmParameterPolicy {
  const attributes = isRecord(policy["Attributes"]) ? policy["Attributes"] : {};
  const text = jsonStringify(policy);

  switch (policy["Type"]) {
    case "Expiration": {
      return new SimSsmParameterPolicy({
        type: "Expiration",
        text,
        milliseconds: timestamp(attributes["Timestamp"]),
      });
    }
    case "ExpirationNotification": {
      return new SimSsmParameterPolicy({
        type: "ExpirationNotification",
        text,
        milliseconds: duration(
          "Before",
          attributes["Before"],
          attributes["Unit"],
        ),
      });
    }
    case "NoChangeNotification": {
      return new SimSsmParameterPolicy({
        type: "NoChangeNotification",
        text,
        milliseconds: duration(
          "After",
          attributes["After"],
          attributes["Unit"],
        ),
      });
    }
    default: {
      throw new SimSsmInvalidPolicyTypeException(
        "The policy type isn't supported. Parameter Store supports the " +
          "following policy types: Expiration, ExpirationNotification, and " +
          "NoChangeNotification.",
      );
    }
  }
}

function timestamp(value: unknown): number {
  const milliseconds =
    typeof value === "string" && timestampPattern.test(value)
      ? Date.parse(value)
      : NaN;

  if (Number.isNaN(milliseconds)) {
    throw new SimSsmInvalidPolicyAttributeException(
      "An Expiration policy needs a Timestamp in ISO_INSTANT or " +
        "ISO_OFFSET_DATE_TIME format, such as 2030-01-31T09:00:00.000Z",
    );
  }

  return milliseconds;
}

function duration(
  attribute: "After" | "Before",
  count: unknown,
  unitName: unknown,
): number {
  const unit = unitMilliseconds.get(unitName);

  if (
    unit === undefined ||
    typeof count !== "string" ||
    !/^[1-9]\d{0,5}$/v.test(count)
  ) {
    throw new SimSsmInvalidPolicyAttributeException(
      `A notification policy needs ${attribute} as a whole number in a ` +
        `string, and a Unit of Days or Hours`,
    );
  }

  return Number(count) * unit;
}
