import type {
  SimCfnTemplateValue,
  SimCfnTemplateValueRecord,
} from "../../template/value/sim-cfn-template-value.js";

/**
 * The CORS configuration of an API, in the shape the expanded Resource takes.
 *
 * SAM has shorthands for it. `true` allows every origin, `false` is an API
 * with no configuration, and a string or an intrinsic function is the origins
 * alone. The long form has the members `AWS::ApiGatewayV2::Api` has, and is
 * carried as it is.
 */
export function samHttpApiCors(
  apiProperties: SimCfnTemplateValueRecord,
): SimCfnTemplateValueRecord {
  const declared = apiProperties["CorsConfiguration"];

  if (declared === undefined || declared === false) {
    return {};
  }

  return { CorsConfiguration: corsConfiguration(declared) };
}

function corsConfiguration(declared: SimCfnTemplateValue): SimCfnTemplateValue {
  if (declared === true) {
    return { AllowOrigins: ["*"] };
  }

  if (typeof declared === "string") {
    return { AllowOrigins: [declared] };
  }

  return isIntrinsic(declared) ? { AllowOrigins: declared } : declared;
}

/** Whether a value is a record holding one intrinsic function call. */
function isIntrinsic(value: SimCfnTemplateValue): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const [name, ...others] = Object.keys(value);

  return (
    others.length === 0 && (name === "Ref" || name?.startsWith("Fn::") === true)
  );
}
