import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";

/**
 * The most characters an identifier holds.
 */
const mostCharacters = 256;

/**
 * What an identifier is made of. It is usually the URL of the API it stands
 * for, but any printable text without a space, a quote or a backslash works.
 */
// oxlint-disable-next-line security/detect-unsafe-regex -- no nested quantifier.
const identifierPattern = /^[\u{21}\u{23}-\u{5B}\u{5D}-\u{7E}]+$/u;

/**
 * The identifier Cognito keeps for its own scopes, such as
 * `aws.cognito.signin.user.admin`.
 */
const reservedIdentifier = "aws.cognito";

/**
 * Resolve the identifier a resource server request carries, or refuse.
 */
export function requireSimCognitoResourceServerIdentifier(
  requested: string | undefined,
): string {
  if (
    requested === undefined ||
    requested.length > mostCharacters ||
    !identifierPattern.test(requested)
  ) {
    throw new SimCognitoInvalidParameterException(
      `Identifier '${String(requested)}' must be 1 to ` +
        `${String(mostCharacters)} printable characters with no space, quote ` +
        `or backslash`,
    );
  }

  const [name] = requested.toLowerCase().split("/", 1);

  if (name === reservedIdentifier) {
    throw new SimCognitoInvalidParameterException(
      `Identifier '${requested}' is reserved: ${reservedIdentifier} belongs ` +
        `to Cognito's own scopes`,
    );
  }

  return requested;
}
