import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";

type Matcher = (secret: SimSecretsManagerSecret, value: string) => boolean;

function startsWith(attribute: string | undefined, value: string): boolean {
  return attribute?.startsWith(value) === true;
}

function lower(text = ""): string {
  return text.toLowerCase();
}

/**
 * The words Secrets Manager breaks a search value into, in lower case.
 *
 * A word ends at punctuation, between a letter and a number, and where lower
 * case turns to upper. `credsDatabase#892` is three words.
 */
function wordsOf(value: string): readonly string[] {
  return (value.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/gu) ?? []).map((word) =>
    lower(word),
  );
}

/**
 * Whether every word of a value appears somewhere in the secret's name,
 * description or tags.
 */
function matchesAll(secret: SimSecretsManagerSecret, value: string): boolean {
  const attributes = [
    secret.name,
    secret.description,
    ...secret.tags.flatMap((tag) => [tag.Key, tag.Value]),
  ].map((attribute) => lower(attribute));

  return wordsOf(value).every((word) =>
    attributes.some((attribute) => attribute.includes(word)),
  );
}

/**
 * How each filter key matches a secret.
 *
 * No simulated secret is replicated or managed by another service. A
 * primary-region or owning-service filter therefore matches none.
 */
const matchers: ReadonlyMap<string, Matcher> = new Map<string, Matcher>([
  [
    "description",
    (secret, value): boolean =>
      startsWith(lower(secret.description), lower(value)),
  ],
  ["name", (secret, value): boolean => startsWith(secret.name, value)],
  [
    "tag-key",
    (secret, value): boolean =>
      secret.tags.some((tag) => startsWith(tag.Key, value)),
  ],
  [
    "tag-value",
    (secret, value): boolean =>
      secret.tags.some((tag) => startsWith(tag.Value, value)),
  ],
  ["primary-region", (): boolean => false],
  ["owning-service", (): boolean => false],
  ["all", matchesAll],
]);

/**
 * What a filter key compares its values with.
 */
export function simSecretsManagerFilterMatcher(
  key: string | undefined,
): Matcher {
  const matcher = matchers.get(key ?? "");

  if (matcher === undefined) {
    throw new SimSecretsManagerInvalidParameterException(
      `Filter Key '${String(key)}' must be one of ${matchers.keys().toArray().join(", ")}`,
    );
  }

  return matcher;
}
