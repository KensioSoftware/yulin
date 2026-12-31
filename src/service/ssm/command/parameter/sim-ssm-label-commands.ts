import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import type { SimSsmParameterEvents } from "../../event/sim-ssm-parameter-events.js";
import { SimSsmParameterLabels } from "../../parameter/label/sim-ssm-parameter-labels.js";
import type { SimSsmParameter } from "../../parameter/sim-ssm-parameter.js";
import { SimSsmParameterName } from "../../parameter/sim-ssm-parameter-name.js";
import type { SimSsmParameterStore } from "../../parameter/sim-ssm-parameter-store.js";
import type { SimSsmAuthorizer } from "../authorize/sim-ssm-authorizer.js";
import type {
  SimLabelParameterVersionCommand,
  SimLabelParameterVersionCommandInput,
  SimLabelParameterVersionCommandOutput,
  SimUnlabelParameterVersionCommand,
  SimUnlabelParameterVersionCommandOutput,
} from "./label.command.js";

/**
 * The most labels one request names, and the longest a label may be.
 */
const maxLabels = 10;
const maxLabelLength = 100;

interface SimSsmLabelCommandsProperties {
  readonly parameters: SimSsmParameterStore;
  readonly authorizer: SimSsmAuthorizer;
  readonly events: SimSsmParameterEvents;
}

interface SimSsmLabelCommandsOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * The commands that attach labels to a parameter version and take them off.
 *
 * A label that breaks the naming rules comes back in `InvalidLabels` and the
 * request succeeds. The labels that follow the rules are still attached.
 */
export class SimSsmLabelCommands {
  private readonly parameters: SimSsmParameterStore;
  private readonly authorizer: SimSsmAuthorizer;
  private readonly events: SimSsmParameterEvents;

  constructor(properties: SimSsmLabelCommandsProperties) {
    this.parameters = properties.parameters;
    this.authorizer = properties.authorizer;
    this.events = properties.events;
  }

  /**
   * Attach labels to a version, or to the latest one if none is named.
   */
  label(
    command: SimLabelParameterVersionCommand,
    options?: SimSsmLabelCommandsOptions,
  ): SimLabelParameterVersionCommandOutput {
    const { input } = command;
    const labels = this.requestedLabels(input);
    const parameter = this.authorizedParameter(
      "ssm:LabelParameterVersion",
      input.Name,
      options?.caller,
    );
    const { version } =
      input.ParameterVersion === undefined
        ? parameter.currentVersion
        : parameter.versionNumbered(input.ParameterVersion);
    const valid = labels.filter((label) =>
      SimSsmParameterLabels.isValid(label),
    );

    parameter.labels.attach(version, valid);

    if (valid.length > 0) {
      this.events.changed(parameter, "LabelParameterVersion");
    }

    return {
      $metadata: {},
      InvalidLabels: labels.filter((label) => !valid.includes(label)),
      ParameterVersion: version,
    };
  }

  /**
   * Take labels off a version.
   *
   * A label the version does not hold comes back in `InvalidLabels`.
   */
  unlabel(
    command: SimUnlabelParameterVersionCommand,
    options?: SimSsmLabelCommandsOptions,
  ): SimUnlabelParameterVersionCommandOutput {
    const { input } = command;
    const labels = this.requestedLabels(input);

    if (input.ParameterVersion === undefined) {
      throw new SimSsmValidationException(
        "UnlabelParameterVersion requires a ParameterVersion",
      );
    }

    const parameter = this.authorizedParameter(
      "ssm:UnlabelParameterVersion",
      input.Name,
      options?.caller,
    );
    const { version } = parameter.versionNumbered(input.ParameterVersion);
    const removed = labels.filter((label) =>
      parameter.labels.detach(version, label),
    );

    return {
      $metadata: {},
      InvalidLabels: labels.filter((label) => !removed.includes(label)),
      RemovedLabels: removed,
    };
  }

  private requestedLabels(
    input: SimLabelParameterVersionCommandInput,
  ): readonly string[] {
    const labels = input.Labels ?? [];

    if (labels.length === 0 || labels.length > maxLabels) {
      throw new SimSsmValidationException(
        `Labels must hold between 1 and ${String(maxLabels)} labels`,
      );
    }

    if (labels.some((label) => label === "" || label.length > maxLabelLength)) {
      throw new SimSsmValidationException(
        `A label must be between 1 and ${String(maxLabelLength)} characters`,
      );
    }

    return [...new Set(labels)];
  }

  private authorizedParameter(
    action: string,
    name: string | undefined,
    caller: SimAwsCaller | undefined,
  ): SimSsmParameter {
    if (name === undefined || name.trim() === "") {
      throw new SimSsmValidationException("A parameter Name is required");
    }

    this.authorizer.authorizeParameterResource(
      action,
      SimSsmParameterName.resourceFor(name),
      caller,
    );

    return this.parameters.require(name);
  }
}
