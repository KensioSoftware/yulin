import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSesTemplateRenderingError } from "./handlebars/sim-ses-template-rendering-error.js";
import { renderSimSesTemplatePart } from "./sim-ses-render.js";

/**
 * The finer points of Handlebars, each checked against its own source.
 *
 * https://github.com/handlebars-lang/handlebars.js/tree/v4.7.8/lib/handlebars
 */
describe("renderSimSesTemplatePart, as Handlebars does it", () => {
  it("takes zero as a value in a with and as false in an if", () => {
    // Given a count of nothing, read by both kinds of block.
    const rendered = renderSimSesTemplatePart(
      "{{#with count}}{{this}}{{else}}missing{{/with}} " +
        "{{#if count}}some{{else}}none{{/if}}",
      { count: 0 },
    );

    assertIdentical(rendered, "0 none");
  });

  it("numbers the keys of an array, so the first one is false", () => {
    // Given a list that puts a comma before every item but the first.
    const rendered = renderSimSesTemplatePart(
      "{{#each items}}{{#if @key}}, {{/if}}{{this}}{{/each}}",
      { items: ["tea", "cake"] },
    );

    assertIdentical(rendered, "tea, cake");
  });

  it("takes a literal as the argument of a block", () => {
    // Given conditions written out, with nothing in the data to read.
    const rendered = renderSimSesTemplatePart(
      "{{#if true}}a{{/if}}{{#if false}}b{{/if}}{{#if null}}c{{/if}}" +
        "{{#if undefined}}d{{/if}}{{#if 0}}e{{/if}}{{#if -1.5}}f{{/if}}",
      {},
    );

    assertIdentical(rendered, "af");
  });

  it("reads the index of the each around the current one", () => {
    // Given one list inside another.
    const rendered = renderSimSesTemplatePart(
      "{{#each rows}}{{#each this}}{{@../index}}{{@index}} {{/each}}{{/each}}",
      { rows: [["a", "b"], ["c"]] },
    );

    assertIdentical(rendered, "00 01 10 ");
  });

  it("opens no level for a block given the value it is already in", () => {
    // Given a with inside a with, both of them reading the order.
    const rendered = renderSimSesTemplatePart(
      "{{#with order}}{{#with this}}{{../name}} {{id}}{{/with}}{{/with}}",
      { name: "Ada", order: { id: "A-1" } },
    );

    // Then two dots reach out of the order.
    assertIdentical(rendered, "Ada A-1");
  });

  it("indents every line of a partial called on a line of its own", () => {
    // Given a partial of two lines, called two spaces in.
    const rendered = renderSimSesTemplatePart(
      [
        '{{#*inline "sign"}}',
        "Ada",
        "Grace",
        "{{/inline}}",
        "From:",
        "  {{> sign}}",
        "Bye",
      ].join("\n"),
      {},
    );

    assertIdentical(rendered, "From:\n  Ada\n  Grace\nBye");
  });

  describe("inline partials", () => {
    const outer = '{{#*inline "p"}}outer{{/inline}}';
    const inner = '{{#*inline "p"}}inner{{/inline}}';

    it("keeps a definition to the block it is in", () => {
      // Given a partial defined twice, once inside a block.
      const part = `${outer}{{#if show}}${inner}{{> p}} {{/if}}{{> p}}`;

      // Then the inner one is used inside the block, and nowhere else.
      assertIdentical(
        renderSimSesTemplatePart(part, { show: true }),
        "inner outer",
      );
      assertIdentical(renderSimSesTemplatePart(part, { show: false }), "outer");
    });

    it("fails to render a call outside the block of the only definition", () => {
      // Given a partial that only a block defines.
      const error = assertThrowsError(() =>
        renderSimSesTemplatePart(`{{#if true}}${inner}{{/if}}{{> p}}`, {}),
      );

      assertInstanceOf(error, SimSesTemplateRenderingError);
      assertStringIncludes(error.message, "The partial p could not be found");
    });
  });

  it("refuses three braces closed by two", () => {
    // Given an unescaped value with a brace missing.
    const error = assertThrowsError(() =>
      renderSimSesTemplatePart("{{#if show}}{{{name}}{{/if}}", {}),
    );

    assertStringIncludes(error.message, "opens with three braces");
  });
});
