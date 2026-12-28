import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { requireSimCognitoResourceServerIdentifier } from "../../user-pool/resource-server/sim-cognito-resource-server-identifier.js";
import { SimCognitoResourceServer } from "../../user-pool/resource-server/sim-cognito-resource-server.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import { SimCognitoPage } from "../sim-cognito-page.js";
import type { SimCognitoRequestResolver } from "../sim-cognito-request-resolver.js";
import type {
  SimCognitoNamedResourceServerInput,
  SimCognitoResourceServerCommandOutput,
  SimCognitoResourceServerType,
  SimCreateResourceServerCommand,
  SimDeleteResourceServerCommand,
  SimDeleteResourceServerCommandOutput,
  SimDescribeResourceServerCommand,
  SimListResourceServersCommand,
  SimListResourceServersCommandOutput,
  SimUpdateResourceServerCommand,
} from "./resource-server.command.js";

/**
 * The most resource servers one page holds, and how many it holds when the
 * request does not say.
 */
const mostResults = 50;

interface SimCognitoResourceServerCommandsProperties {
  readonly resolver: SimCognitoRequestResolver;
}

interface SimCognitoCommandOptions {
  readonly caller?: SimAwsCaller;
}

interface SimCognitoResourceServerInPool {
  readonly pool: SimCognitoUserPool;
  readonly server: SimCognitoResourceServer;
}

function described(
  server: SimCognitoResourceServer,
): SimCognitoResourceServerType {
  return {
    UserPoolId: server.userPoolId,
    Identifier: server.identifier,
    Name: server.name,
    Scopes: server.scopes.toOutput(),
  };
}

/**
 * The commands that configure the resource servers of a pool.
 *
 * Each authorizes against the pool's ARN, because a resource server has no ARN
 * of its own.
 */
export class SimCognitoResourceServerCommands {
  private readonly resolver: SimCognitoRequestResolver;

  constructor(properties: SimCognitoResourceServerCommandsProperties) {
    this.resolver = properties.resolver;
  }

  /**
   * Add a resource server and its custom scopes to a pool.
   */
  create(
    command: SimCreateResourceServerCommand,
    options?: SimCognitoCommandOptions,
  ): SimCognitoResourceServerCommandOutput {
    const { input } = command;
    const pool = this.resolver.pool(
      "cognito-idp:CreateResourceServer",
      input.UserPoolId,
      options,
    );
    const server = new SimCognitoResourceServer({
      identifier: requireSimCognitoResourceServerIdentifier(input.Identifier),
      userPoolId: pool.id,
      settings: input,
    });

    pool.auth.resourceServers.add(server);

    return { $metadata: {}, ResourceServer: described(server) };
  }

  /**
   * Describe a resource server and its scopes.
   */
  describe(
    command: SimDescribeResourceServerCommand,
    options?: SimCognitoCommandOptions,
  ): SimCognitoResourceServerCommandOutput {
    const { server } = this.named(
      "cognito-idp:DescribeResourceServer",
      command.input,
      options,
    );

    return { $metadata: {}, ResourceServer: described(server) };
  }

  /**
   * Replace a resource server's name and scopes.
   *
   * An app client allowed a scope this takes away keeps it in its
   * `AllowedOAuthScopes`, as on real Cognito, and no token carries it.
   */
  update(
    command: SimUpdateResourceServerCommand,
    options?: SimCognitoCommandOptions,
  ): SimCognitoResourceServerCommandOutput {
    const { server } = this.named(
      "cognito-idp:UpdateResourceServer",
      command.input,
      options,
    );

    server.update(command.input);

    return { $metadata: {}, ResourceServer: described(server) };
  }

  /**
   * Take a resource server off a pool, along with its scopes.
   */
  delete(
    command: SimDeleteResourceServerCommand,
    options?: SimCognitoCommandOptions,
  ): SimDeleteResourceServerCommandOutput {
    const { pool, server } = this.named(
      "cognito-idp:DeleteResourceServer",
      command.input,
      options,
    );

    pool.auth.resourceServers.remove(server);

    return { $metadata: {} };
  }

  /**
   * List a pool's resource servers, in creation order.
   */
  list(
    command: SimListResourceServersCommand,
    options?: SimCognitoCommandOptions,
  ): SimListResourceServersCommandOutput {
    const { input } = command;
    const pool = this.resolver.pool(
      "cognito-idp:ListResourceServers",
      input.UserPoolId,
      options,
    );
    const page = new SimCognitoPage(pool.auth.resourceServers.all, {
      maxResults: input.MaxResults ?? mostResults,
      nextToken: input.NextToken,
      mostResults,
    });

    return {
      $metadata: {},
      ResourceServers: page.items.map((server) => described(server)),
      NextToken: page.nextToken,
    };
  }

  private named(
    action: string,
    input: SimCognitoNamedResourceServerInput,
    options: SimCognitoCommandOptions | undefined,
  ): SimCognitoResourceServerInPool {
    const pool = this.resolver.pool(action, input.UserPoolId, options);

    return {
      pool,
      server: pool.auth.resourceServers.require(input.Identifier ?? ""),
    };
  }
}
