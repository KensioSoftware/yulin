import type {
  LambdaConfigType,
  OAuthFlowType,
  PreventUserExistenceErrorTypes,
  SchemaAttributeType,
  UsernameAttributeType,
  UserPoolMfaType,
  VerifiedAttributeType,
} from "@aws-sdk/client-cognito-identity-provider";

import type { SimLambdaHandler } from "../../src/service/lambda/function/sim-lambda-handler.type.js";

/**
 * What a test can ask the hosted domain fixture for.
 */
export interface SimCognitoHostedSetUpOptions {
  /** Whether the app client is given a secret, as a server-side one is. */
  readonly generateSecret?: boolean;

  /** The grants the app client is allowed, `code` alone by default. */
  readonly oauthFlows?: readonly OAuthFlowType[];

  /**
   * The custom scopes a resource server of the pool defines, by the
   * identifier of that resource server, none by default.
   */
  readonly resourceServers?: Readonly<Record<string, readonly string[]>>;

  /** The scopes the app client allows, `openid` and `email` by default. */
  readonly scopes?: readonly string[];

  /**
   * The providers the app client supports, the pool's own users and `Google`
   * by default.
   */
  readonly identityProviders?: readonly string[];

  /** The domain the pool is created with, the prefix form by default. */
  readonly domain?: string;

  /** What the pool asks of a second factor, `OFF` by default. */
  readonly mfaConfiguration?: UserPoolMfaType;

  /** The pool's `Schema`, which is the standard attributes by default. */
  readonly schema?: SchemaAttributeType[];

  /** How the Google provider's claims map onto pool attributes. */
  readonly attributeMapping?: Record<string, string>;

  /**
   * How a Sign in with Apple provider's claims map onto pool attributes. The
   * pool gets that provider, before its app client, only when this is set.
   */
  readonly appleAttributeMapping?: Record<string, string>;

  /**
   * The attributes the pool verifies automatically, none by default. A pool
   * with none has nowhere to send a password reset code.
   */
  readonly autoVerifiedAttributes?: readonly VerifiedAttributeType[];

  /** What the app client does about a username the pool lacks. */
  readonly preventUserExistenceErrors?: PreventUserExistenceErrorTypes;

  /**
   * What the pool signs its users in by, its own usernames by default. A pool
   * given one of these generates a username for every user and signs it in by
   * the attribute instead.
   */
  readonly usernameAttributes?: readonly UsernameAttributeType[];

  /**
   * The `LambdaConfig` the pool is created with, none by default.
   *
   * A pool given one gets the fixture's trigger function created first and
   * permitted afterwards, in the order a real deployment needs.
   */
  readonly triggers?: LambdaConfigType;

  /** What that function does when a trigger invokes it. */
  readonly handler?: SimLambdaHandler;
}
