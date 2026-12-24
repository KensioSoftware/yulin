import {
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerResourceNotFoundException,
} from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import {
  type SimSecretsManagerSecretVersion,
  SimSecretsManagerStagingLabel,
} from "../../secret/sim-secrets-manager-secret-version.js";
import type { SimUpdateSecretVersionStageCommandInput } from "./version.command.js";

const longestStage = 256;

function invalid(message: string): Error {
  return new SimSecretsManagerInvalidParameterException(message);
}

function moveTo(
  secret: SimSecretsManagerSecret,
  stage: string,
  versionId: string,
): void {
  const version = secret.versions.byId(versionId);

  if (version === undefined) {
    throw new SimSecretsManagerResourceNotFoundException(
      `Secrets Manager can't find the specified secret version ${versionId}`,
    );
  }

  if (
    stage === SimSecretsManagerStagingLabel.Current &&
    version.content === undefined
  ) {
    throw invalid(
      `Version ${versionId} has no value, so it cannot become ${stage}`,
    );
  }

  secret.versions.requireRoomFor([stage], version);
  secret.versions.moveStage(stage, version);
}

/**
 * Refuse a request that does not name the version holding the label.
 */
function requireHolderNamed(
  stage: string,
  holder: SimSecretsManagerSecretVersion | undefined,
  input: SimUpdateSecretVersionStageCommandInput,
): void {
  const { MoveToVersionId: moveToId, RemoveFromVersionId: removeFromId } =
    input;

  if (removeFromId !== undefined && removeFromId !== holder?.versionId) {
    throw invalid(
      `Staging label ${stage} is not attached to version ${removeFromId}`,
    );
  }

  if (
    removeFromId === undefined &&
    holder !== undefined &&
    holder.versionId !== moveToId
  ) {
    throw invalid(
      `The parameter RemoveFromVersionId can't be empty. Staging label ` +
        `${stage} is currently attached to version ${holder.versionId}, so ` +
        `you must explicitly reference that version in RemoveFromVersionId.`,
    );
  }
}

/**
 * Move a staging label between two versions of a secret, attach it to one or
 * take it off one.
 *
 * A label on another version only moves when the request names that version.
 * Two callers racing to move one label cannot both succeed.
 */
export function simSecretsManagerMoveStage(
  secret: SimSecretsManagerSecret,
  input: SimUpdateSecretVersionStageCommandInput,
): void {
  const { VersionStage: stage, MoveToVersionId: moveToId } = input;

  if (stage === undefined || stage === "" || stage.length > longestStage) {
    throw invalid(
      `VersionStage is required, and has at most ${String(longestStage)} characters`,
    );
  }

  if (moveToId === undefined && input.RemoveFromVersionId === undefined) {
    throw invalid(
      "Either MoveToVersionId or RemoveFromVersionId must be supplied",
    );
  }

  const holder = secret.versions.byStage(stage);
  requireHolderNamed(stage, holder, input);

  if (moveToId !== undefined) {
    moveTo(secret, stage, moveToId);

    return;
  }

  if (stage === SimSecretsManagerStagingLabel.Current) {
    throw invalid(
      `You can only move staging label ${stage} to a different secret ` +
        `version. It can't be completely removed.`,
    );
  }

  holder?.removeStage(stage);
}
