import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimCognitoResourceServerScopeType } from "../../user-pool/resource-server/sim-cognito-resource-server-scopes.js";

/**
 * A resource server as sim Cognito reports it.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_ResourceServerType.html
 */
export interface SimCognitoResourceServerType {
  readonly UserPoolId?: string | undefined;
  readonly Identifier?: string | undefined;
  readonly Name?: string | undefined;
  readonly Scopes?: readonly SimCognitoResourceServerScopeType[] | undefined;
}

/**
 * The inputs `CreateResourceServer` and `UpdateResourceServer` both take.
 */
export interface SimCognitoResourceServerCommandInput {
  readonly UserPoolId?: string | undefined;
  readonly Identifier?: string | undefined;
  readonly Name?: string | undefined;
  readonly Scopes?: readonly SimCognitoResourceServerScopeType[] | undefined;
}

/**
 * The inputs that name one resource server of a pool.
 */
export interface SimCognitoNamedResourceServerInput {
  readonly UserPoolId?: string | undefined;
  readonly Identifier?: string | undefined;
}

/**
 * What the commands that answer with one resource server answer with.
 */
export interface SimCognitoResourceServerCommandOutput {
  readonly ResourceServer?: SimCognitoResourceServerType | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Cognito CreateResourceServer command.
 */
export interface SimCreateResourceServerCommand {
  readonly input: SimCognitoResourceServerCommandInput;
}

/**
 * Minimal structural sim Cognito UpdateResourceServer command.
 */
export interface SimUpdateResourceServerCommand {
  readonly input: SimCognitoResourceServerCommandInput;
}

/**
 * Minimal structural sim Cognito DescribeResourceServer command.
 */
export interface SimDescribeResourceServerCommand {
  readonly input: SimCognitoNamedResourceServerInput;
}

/**
 * Minimal structural sim Cognito DeleteResourceServer command.
 */
export interface SimDeleteResourceServerCommand {
  readonly input: SimCognitoNamedResourceServerInput;
}

export interface SimDeleteResourceServerCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Cognito ListResourceServers command.
 */
export interface SimListResourceServersCommand {
  readonly input: SimListResourceServersCommandInput;
}

export interface SimListResourceServersCommandInput {
  readonly UserPoolId?: string | undefined;
  readonly MaxResults?: number | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimListResourceServersCommandOutput {
  readonly ResourceServers?:
    | readonly SimCognitoResourceServerType[]
    | undefined;
  readonly NextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
