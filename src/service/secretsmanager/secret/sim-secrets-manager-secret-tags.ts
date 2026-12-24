import {
  SimAwsResourceTags,
  simAwsTagPairs,
} from "../../aws/tag/sim-aws-resource-tags.js";
import { SimSecretsManagerInvalidParameterException } from "../error/sim-secrets-manager.error.js";

/**
 * A tag on a simulated secret, in the shape the SDK carries it.
 */
export interface SimSecretsManagerTag {
  readonly Key?: string | undefined;
  readonly Value?: string | undefined;
}

const greatestTagCount = 50;

function refusal(message: string): Error {
  return new SimSecretsManagerInvalidParameterException(message);
}

/**
 * The tags a secret holds once a request has added some to the ones it had.
 *
 * A tag whose key the secret already has replaces that tag's value. The rules
 * are the ones every AWS tag follows, with at most 50 tags on a secret.
 */
export function simSecretsManagerTagsWith(
  held: readonly SimSecretsManagerTag[],
  added: readonly SimSecretsManagerTag[],
): readonly SimSecretsManagerTag[] {
  const tags = new SimAwsResourceTags({
    greatest: greatestTagCount,
    invalid: refusal,
    tooMany: refusal,
  });

  tags.apply(
    simAwsTagPairs([...held, ...added].map((tag) => [tag.Key, tag.Value])),
  );

  return tags.list();
}
