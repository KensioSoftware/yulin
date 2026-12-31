import {
  SimSesBadRequestException,
  SimSesUnsupportedOperationException,
} from "../../error/sim-ses.error.js";

/**
 * A template uses Handlebars this simulator does not render.
 *
 * Raised where the template is written. A tag left in place would reach the
 * sent message and let a test pass on wording SES would never produce.
 */
export class SimSesTemplateSyntaxUnsupported extends SimSesUnsupportedOperationException {
  constructor(expression: string) {
    super(
      `The Handlebars expression {{${expression}}} is not simulated. ` +
        `Templates render values, if, unless, each, with, inline partials ` +
        `and comments.`,
    );
  }
}

/**
 * A template is not well formed, such as a block with no closing tag.
 */
export class SimSesTemplateMalformed extends SimSesBadRequestException {
  constructor(problem: string) {
    super(`The template could not be parsed. ${problem}`);
  }
}
