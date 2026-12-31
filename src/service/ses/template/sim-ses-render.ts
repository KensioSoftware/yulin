import { SimSesTemplateParser } from "./handlebars/sim-ses-template-parser.js";
import { SimSesTemplateScope } from "./handlebars/sim-ses-template-scope.js";

/**
 * Render one part of a template against the data a send carried.
 *
 * Throws `SimSesTemplateRenderingError` where the part names something the
 * data lacks. SES delivers no message in that case.
 */
export function renderSimSesTemplatePart(
  part: string,
  data: Readonly<Record<string, unknown>>,
): string {
  return new SimSesTemplateParser(part)
    .parse()
    .render(SimSesTemplateScope.of(data), 0);
}
