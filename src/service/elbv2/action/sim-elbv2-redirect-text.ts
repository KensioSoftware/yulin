import type { SimElbV2RedirectActionConfig } from "../command/sim-elbv2-shared.command.js";
import { SimElbV2ValidationError } from "../error/sim-elbv2.error.js";

/**
 * One free-text component of a redirect, and what ELB takes in it.
 */
interface SimElbV2RedirectText {
  readonly name: "Host" | "Path" | "Query";
  readonly minimumLength: number;
  /** The reserved keywords the component can reuse the request's parts with. */
  readonly keywords: readonly string[];
}

/**
 * The longest host, path or query real ELB takes on a redirect.
 */
const maximumLength = 128;

/**
 * The reserved keywords, found wherever they appear in a component.
 */
const keywordPattern = /#\{(?:protocol|host|port|path|query)\}/gu;

const components: readonly SimElbV2RedirectText[] = [
  { name: "Host", minimumLength: 1, keywords: ["#{host}"] },
  {
    name: "Path",
    minimumLength: 1,
    keywords: ["#{host}", "#{path}", "#{port}"],
  },
  {
    name: "Query",
    minimumLength: 0,
    keywords: ["#{protocol}", "#{host}", "#{port}", "#{path}", "#{query}"],
  },
];

function requireText(
  component: SimElbV2RedirectText,
  value: string,
  field: string,
): void {
  const { name, minimumLength, keywords } = component;

  if (value.length < minimumLength || value.length > maximumLength) {
    throw new SimElbV2ValidationError(
      `${field} redirect action ${name} must be from ` +
        `${String(minimumLength)} to ${String(maximumLength)} characters`,
    );
  }

  for (const [keyword] of value.matchAll(keywordPattern)) {
    if (!keywords.includes(keyword)) {
      throw new SimElbV2ValidationError(
        `${field} redirect action ${name} cannot contain ${keyword}. It can ` +
          `contain ${keywords.join(", ")}.`,
      );
    }
  }
}

/**
 * Check the host, path and query of a redirect, refusing one ELB would not
 * take.
 */
export function requireSimElbV2RedirectText(
  config: SimElbV2RedirectActionConfig,
  field: string,
): void {
  for (const component of components) {
    const value = config[component.name];

    if (value !== undefined) {
      requireText(component, value, field);
    }
  }
}
