/**
 * Helpers for the suites that sign in through an identity linked to a user
 * with `AdminLinkProviderForUser`.
 *
 * They live under `test/` because a test file cannot export helpers alongside
 * its own `describe` calls.
 */

import {
  AdminLinkProviderForUserCommand,
  ListUsersCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { assertNonNullable } from "@kensio/smartass";
import { CognitoJwtVerifier } from "aws-jwt-verify";

import { DEFAULT_SIM_AWS_ACCOUNT_ID } from "../../src/service/aws/sim-aws-account.js";
import { simIamPolicyDocumentFactory } from "../../src/service/iam/policy/sim-iam-policy-document.factory.js";
import type { SimCognitoIdentityProvider } from "../../src/service/cognito/index.js";
import type { SimLambdaHandler } from "../../src/service/lambda/function/sim-lambda-handler.type.js";
import {
  simCognitoCallbackUrl,
  simCognitoHosted,
  simCognitoLocalUser,
  type SimCognitoHostedSetUp,
} from "./federation-fixture.js";
import { triggerFunctionArnIn } from "./trigger-fixture.js";

/**
 * Sign in through a provider at managed login, and answer with the
 * verified claims of the id token the code is exchanged for.
 */
export async function simCognitoSignInThrough(
  setUp: SimCognitoHostedSetUp,
  providerName: string,
): Promise<Record<string, unknown>> {
  const pool = setUp.cognito.userPool(setUp.userPoolId);
  const redirect = await setUp.cognito.hostedAuthorize(pool, {
    response_type: "code",
    client_id: setUp.clientId,
    redirect_uri: simCognitoCallbackUrl,
    identity_provider: providerName,
  });
  const code = new URL(redirect.location).searchParams.get("code");
  assertNonNullable(code);

  const tokens = await setUp.cognito.hostedToken(pool, {
    grant_type: "authorization_code",
    client_id: setUp.clientId,
    code,
    redirect_uri: simCognitoCallbackUrl,
  });
  const verifier = CognitoJwtVerifier.create({
    userPoolId: setUp.userPoolId,
    tokenUse: "id",
    clientId: setUp.clientId,
  });
  verifier.cacheJwks(pool.jwks());
  assertNonNullable(tokens.id_token);

  return await verifier.verify(tokens.id_token);
}

/** The usernames a pool holds, in creation order. */
export function simCognitoUsernamesIn(
  setUp: SimCognitoHostedSetUp,
): readonly string[] {
  return setUp.cognito
    .userPool(setUp.userPoolId)
    .users.map((user) => user.username);
}

/** The parts of a pre-sign-up event the linking handler reads. */
interface PreSignUpEvent {
  readonly triggerSource: string;
  readonly userPoolId: string;
  readonly userName: string;
  readonly request: { readonly userAttributes: Record<string, string> };
}

/**
 * A pre-sign-up handler that links a first federated sign-in to the
 * confirmed user at the same address, the way AWS suggests: it looks the
 * address up with ListUsers and links with AdminLinkProviderForUser.
 */
function linkingHandler(reach: {
  cognito?: SimCognitoIdentityProvider;
}): SimLambdaHandler<PreSignUpEvent, PreSignUpEvent> {
  return async (event: PreSignUpEvent): Promise<PreSignUpEvent> => {
    if (event.triggerSource !== "PreSignUp_ExternalProvider") {
      return event;
    }

    const { cognito } = reach;
    assertNonNullable(cognito);
    const email = event.request.userAttributes["email"] ?? "";
    const listed = await cognito.listUsers(
      new ListUsersCommand({
        UserPoolId: event.userPoolId,
        Filter: `email = "${email}"`,
      }),
    );
    const destination = listed.Users?.find(
      (user) => user.UserStatus === "CONFIRMED",
    );

    if (destination?.Username !== undefined) {
      const split = event.userName.indexOf("_");
      await cognito.adminLinkProviderForUser(
        new AdminLinkProviderForUserCommand({
          UserPoolId: event.userPoolId,
          DestinationUser: {
            ProviderName: "Cognito",
            ProviderAttributeValue: destination.Username,
          },
          SourceUser: {
            ProviderName: event.userName.slice(0, split),
            ProviderAttributeName: "Cognito_Subject",
            ProviderAttributeValue: event.userName.slice(split + 1),
          },
        }),
      );
    }

    return event;
  };
}

/**
 * A pool offering Apple, whose PreSignUp trigger runs the linking handler
 * as a Role allowed the two calls it makes, holding alice.
 */
export async function simCognitoLinkingPool(): Promise<SimCognitoHostedSetUp> {
  const reach: { cognito?: SimCognitoIdentityProvider } = {};
  const setUp = await simCognitoHosted({
    identityProviders: ["COGNITO", "Google", "SignInWithApple"],
    appleAttributeMapping: { email: "email" },
    triggers: {
      PreSignUp: triggerFunctionArnIn("eu-west-2", DEFAULT_SIM_AWS_ACCOUNT_ID),
    },
    handler: linkingHandler(reach),
  });
  reach.cognito = setUp.cognito;

  await setUp.simAws.iam().createRole(
    new CreateRoleCommand({
      RoleName: "TriggerRole",
      AssumeRolePolicyDocument: simIamPolicyDocumentFactory.make({
        Statement: {
          Principal: { Service: "lambda.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      }),
    }),
  );
  await setUp.simAws.iam().putRolePolicy(
    new PutRolePolicyCommand({
      RoleName: "TriggerRole",
      PolicyName: "Linking",
      PolicyDocument: simIamPolicyDocumentFactory.make({
        Statement: {
          Action: [
            "cognito-idp:ListUsers",
            "cognito-idp:AdminLinkProviderForUser",
          ],
          Resource: "*",
        },
      }),
    }),
  );
  await simCognitoLocalUser(setUp);

  return setUp;
}
