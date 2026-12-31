import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import { simSsmParameterNameInArn } from "../../parameter/sim-ssm-parameter-arn-name.js";
import type { SimSsmParameterEncryption } from "../../parameter/sim-ssm-parameter-encryption.js";
import { SimSsmParameterName } from "../../parameter/sim-ssm-parameter-name.js";
import type { SimSsmParameterStore } from "../../parameter/sim-ssm-parameter-store.js";
import type { SimSsmAuthorizer } from "../authorize/sim-ssm-authorizer.js";
import type {
  SimGetParameterHistoryCommand,
  SimGetParameterHistoryCommandOutput,
} from "./history.command.js";
import { SimSsmParameterPage } from "./sim-ssm-parameter-page.js";
import { SimSsmParameterView } from "./sim-ssm-parameter-view.js";

/**
 * The page size real Parameter Store uses for a parameter's history.
 */
const maxResults = 50;

interface SimSsmGetParameterHistoryProperties {
  readonly parameters: SimSsmParameterStore;
  readonly encryption: SimSsmParameterEncryption;
  readonly authorizer: SimSsmAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

interface SimSsmGetParameterHistoryOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * The GetParameterHistory command.
 *
 * It has its own IAM action. A policy denying `ssm:GetParameter` alone leaves
 * every value readable through here.
 */
export class SimSsmGetParameterHistory {
  private readonly parameters: SimSsmParameterStore;
  private readonly encryption: SimSsmParameterEncryption;
  private readonly authorizer: SimSsmAuthorizer;
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly view = new SimSsmParameterView();

  constructor(properties: SimSsmGetParameterHistoryProperties) {
    this.parameters = properties.parameters;
    this.encryption = properties.encryption;
    this.authorizer = properties.authorizer;
    this.accountRegionScope = properties.accountRegionScope;
  }

  /**
   * List the versions of one parameter, oldest first.
   */
  async handle(
    command: SimGetParameterHistoryCommand,
    options?: SimSsmGetParameterHistoryOptions,
  ): Promise<SimGetParameterHistoryCommandOutput> {
    const { input } = command;

    if (input.Name === undefined || input.Name.trim() === "") {
      throw new SimSsmValidationException(
        "GetParameterHistory requires a parameter Name",
      );
    }

    const name = simSsmParameterNameInArn(input.Name, this.accountRegionScope);

    this.authorizer.authorizeParameterResource(
      "ssm:GetParameterHistory",
      SimSsmParameterName.resourceFor(name),
      options?.caller,
    );

    const parameter = this.parameters.require(name);
    const page = new SimSsmParameterPage(parameter.history, input, {
      operation: "GetParameterHistory",
      maxResults,
    });

    return {
      $metadata: {},
      Parameters: await Promise.all(
        page.items.map(async (version) =>
          this.view.history(
            parameter,
            version,
            await this.encryption.reported(
              parameter,
              version,
              input.WithDecryption,
              options?.caller,
            ),
          ),
        ),
      ),
      NextToken: page.nextToken,
    };
  }
}
