import { SimSesBadRequestException } from "../error/sim-ses.error.js";
import { SimSesTemplateParser } from "./handlebars/sim-ses-template-parser.js";

/**
 * What a template says, with its placeholders still in it.
 *
 * All three parts are optional on real SES, and a template needs at least one
 * of them to be worth sending.
 */
export interface SimSesTemplateContent {
  readonly subject: string | undefined;
  readonly text: string | undefined;
  readonly html: string | undefined;
}

/**
 * Read the content a template is being given, refusing what real SES refuses
 * and what this simulator does not render.
 */
export function readSimSesTemplateContent(content: {
  readonly Subject?: string | undefined;
  readonly Text?: string | undefined;
  readonly Html?: string | undefined;
}): SimSesTemplateContent {
  const { Subject: subject, Text: text, Html: html } = content;

  if (subject === undefined && text === undefined && html === undefined) {
    throw new SimSesBadRequestException(
      "1 validation error detected: Value at 'templateContent' failed to " +
        "satisfy constraint: Member must specify Subject, Text or Html",
    );
  }

  for (const part of [subject, text, html]) {
    // Parsed for the refusals alone. A template that cannot be rendered is
    // reported where it is written, ahead of any send.
    new SimSesTemplateParser(part ?? "").parse();
  }

  return { subject, text, html };
}
