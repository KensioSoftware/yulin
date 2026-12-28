import {
  isSimHttpApiPayloadFormatVersion,
  type SimHttpApiPayloadFormatVersion,
} from "../api/integration/sim-http-api-integration.js";
import { SimApiGatewayV2BadRequest } from "../error/sim-api-gateway-v2.error.js";

/**
 * Read a payload format version, refusing one API Gateway does not have.
 *
 * The option is named the way a refusal should name it, with its command.
 */
export function simHttpApiPayloadFormatVersion(
  option: string,
  version: string,
): SimHttpApiPayloadFormatVersion {
  if (!isSimHttpApiPayloadFormatVersion(version)) {
    throw new SimApiGatewayV2BadRequest(
      `${option} '${version}' is not a payload format: AWS has '1.0' and '2.0'`,
    );
  }

  return version;
}
