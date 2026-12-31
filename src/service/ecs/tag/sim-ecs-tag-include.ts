import { SimEcsInvalidParameterException } from "../error/sim-ecs.error.js";

/**
 * Whether a described task or service reports its tags.
 */
export interface SimEcsTagInclude {
  readonly tags: boolean;
}

/**
 * Read the `include` of a `DescribeTasks` or `DescribeServices` request.
 *
 * `TAGS` is the only value either of them takes.
 */
export function simEcsTagInclude(
  include: readonly string[] | undefined,
): SimEcsTagInclude {
  const requested = include ?? [];
  const unknown = requested.find((value) => value !== "TAGS");

  if (unknown !== undefined) {
    throw new SimEcsInvalidParameterException(
      `include takes TAGS, and this request has ${unknown}.`,
    );
  }

  return { tags: requested.length > 0 };
}
