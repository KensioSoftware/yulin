import type { SimQueryFields } from "../../../../serve/http/api/query/sim-query-request.js";
import type { SimQueryOutput } from "../../../../serve/http/api/query/sim-query-result.js";
import {
  queryList,
  queryMembers,
} from "../../../../serve/http/api/query/sim-query-result.js";
import { elbV2QueryStated } from "./sim-elbv2-query-input.js";
import { elbV2QueryStructure } from "./sim-elbv2-query-result.js";

/**
 * The configurations a transform states its rewrites in, one per type.
 */
const rewriteConfigs = ["HostHeaderRewriteConfig", "UrlRewriteConfig"];

/**
 * Read the transforms a rule rewrites a request with.
 */
export function elbV2QueryTransforms(
  fields: SimQueryFields,
): readonly Record<string, unknown>[] | undefined {
  return fields.list("Transforms", (transform) => ({
    ...Object.fromEntries(
      rewriteConfigs.map((config) => [
        config,
        elbV2QueryStated({
          Rewrites: transform.list(`${config}.Rewrites`, (rewrite) => ({
            Regex: rewrite.text("Regex"),
            Replace: rewrite.text("Replace"),
          })),
        }),
      ]),
    ),
    Type: transform.text("Type"),
  }));
}

/**
 * Write one transform as ELB reports it back.
 */
export function elbV2QueryTransformMembers(transform: SimQueryOutput): string {
  const configs = rewriteConfigs
    .map((config) =>
      elbV2QueryStructure(transform, config, (rewrites) =>
        queryList(rewrites, "Rewrites", (rewrite) =>
          queryMembers(rewrite, ["Regex", "Replace"]),
        ),
      ),
    )
    .join("");

  return queryMembers(transform, ["Type"]) + configs;
}
