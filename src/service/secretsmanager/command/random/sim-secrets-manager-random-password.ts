import { SimSecretsManagerPasswordGenerator } from "../../secret/generate/sim-secrets-manager-password-generator.js";
import { SimSecretsManagerPasswordSpec } from "../../secret/generate/sim-secrets-manager-password-spec.js";
import type { SimSecretsManagerAuthorizer } from "../authorize/sim-secrets-manager-authorizer.js";
import type { SimSecretsManagerCommandOptions } from "../sim-secrets-manager-command-options.js";
import type {
  SimGetRandomPasswordCommand,
  SimGetRandomPasswordCommandOutput,
} from "./random-password.command.js";

/**
 * The GetRandomPassword command.
 *
 * A rotation function calls this to make the secret's next value. It takes the
 * options GenerateSecretString takes, and stores nothing.
 */
export class SimSecretsManagerRandomPassword {
  private readonly authorizer: SimSecretsManagerAuthorizer;
  private readonly generator = new SimSecretsManagerPasswordGenerator();

  constructor(authorizer: SimSecretsManagerAuthorizer) {
    this.authorizer = authorizer;
  }

  /**
   * Generate a password.
   */
  handle(
    command: SimGetRandomPasswordCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimGetRandomPasswordCommandOutput {
    const { input = {} } = command;

    this.authorizer.authorizeAny(
      "secretsmanager:GetRandomPassword",
      options?.caller,
    );

    return {
      $metadata: {},
      RandomPassword: this.generator.generate(
        new SimSecretsManagerPasswordSpec({
          passwordLength: input.PasswordLength,
          excludeCharacters: input.ExcludeCharacters,
          excludeNumbers: input.ExcludeNumbers,
          excludePunctuation: input.ExcludePunctuation,
          excludeUppercase: input.ExcludeUppercase,
          excludeLowercase: input.ExcludeLowercase,
          includeSpace: input.IncludeSpace,
          requireEachIncludedType: input.RequireEachIncludedType,
        }),
      ),
    };
  }
}
