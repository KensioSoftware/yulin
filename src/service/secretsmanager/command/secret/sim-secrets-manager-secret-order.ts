import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimListSecretsCommandInput } from "./secret.command.js";

type SortValue = (secret: SimSecretsManagerSecret) => number | string;

const sortValues: ReadonlyMap<string, SortValue> = new Map<string, SortValue>([
  ["created-date", (secret): number => secret.createdDate.getTime()],
  [
    "last-accessed-date",
    (secret): number => secret.lastAccessedDate?.getTime() ?? 0,
  ],
  ["last-changed-date", (secret): number => secret.lastChangedDate.getTime()],
  ["name", (secret): string => secret.name],
]);

function invalid(name: string, value: string, allowed: string[]): Error {
  return new SimSecretsManagerInvalidParameterException(
    `${name} '${value}' must be one of ${allowed.join(", ")}`,
  );
}

/**
 * Put listed secrets in the order a ListSecrets request asks for.
 *
 * Secrets are listed by creation date, oldest first, unless the request says
 * otherwise. Secrets that tie stay in creation order.
 */
export function simSecretsManagerSecretsInOrder(
  secrets: readonly SimSecretsManagerSecret[],
  input: SimListSecretsCommandInput,
): readonly SimSecretsManagerSecret[] {
  const { SortBy: sortBy = "created-date", SortOrder: order = "asc" } = input;
  const valueOf = sortValues.get(sortBy);

  if (valueOf === undefined) {
    throw invalid("SortBy", sortBy, sortValues.keys().toArray());
  }

  if (order !== "asc" && order !== "desc") {
    throw invalid("SortOrder", order, ["asc", "desc"]);
  }

  const direction = order === "asc" ? 1 : -1;

  return secrets.toSorted((left, right) => {
    const [one, other] = [valueOf(left), valueOf(right)];

    if (one === other) {
      return 0;
    }

    return one < other ? -direction : direction;
  });
}
