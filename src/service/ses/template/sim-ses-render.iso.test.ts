import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSesUnsupportedOperationException } from "../error/sim-ses.error.js";
import { SimSesTemplateRenderingError } from "./handlebars/sim-ses-template-rendering-error.js";
import { renderSimSesTemplatePart } from "./sim-ses-render.js";

describe("renderSimSesTemplatePart", () => {
  it("substitutes a value everywhere its placeholder appears", () => {
    // Given a part naming one value twice, once with spaces in the braces.
    const part = "Hi {{name}}, welcome {{  name  }}.";

    // When it is rendered.
    const rendered = renderSimSesTemplatePart(part, { name: "Ada" });

    assertIdentical(rendered, "Hi Ada, welcome Ada.");
  });

  it("leaves markup in a value unescaped", () => {
    // Given data carrying markup, for each of the ways to name a value.
    const rendered = renderSimSesTemplatePart(
      "<p>{{name}} {{{name}}} {{&name}}</p>",
      { name: "<b>Ada</b> & co" },
    );

    // Then the value goes in as it stands. The SES guide says that SES does
    // not escape HTML content when it renders a template.
    assertIdentical(
      rendered,
      "<p><b>Ada</b> & co <b>Ada</b> & co <b>Ada</b> & co</p>",
    );
  });

  it("renders numbers, booleans and null", () => {
    // Given a part naming values that are not strings.
    const rendered = renderSimSesTemplatePart(
      "{{count}} items, gift {{isGift}}{{note}}",
      { count: 3, isGift: true, note: null },
    );

    assertIdentical(rendered, "3 items, gift true");
  });

  it("walks a path into nested data", () => {
    // Given a part reading into an object and an array.
    const rendered = renderSimSesTemplatePart(
      "{{order.id}} {{this.order.lines.1.name}}",
      { order: { id: "A-1", lines: [{ name: "Tea" }, { name: "Milk" }] } },
    );

    assertIdentical(rendered, "A-1 Milk");
  });

  it.each(["name", "order.id", "order.lines.name", "constructor", "../name"])(
    "fails to render {{%s}} where the data lacks it",
    (path) => {
      // Given data without the value the part names.
      const error = assertThrowsError(() => {
        renderSimSesTemplatePart(`Hi {{${path}}}`, {
          order: { lines: "none" },
        });
      });

      // Then the failure is worded as the SES rendering failure event is.
      assertInstanceOf(error, SimSesTemplateRenderingError);
      assertIdentical(
        error.message,
        `Attribute '${path}' is not present in the rendering data.`,
      );
    },
  );

  it("refuses to put an object in a message", () => {
    // Given data holding an object where the part wants a value.
    const error = assertThrowsError(() => {
      renderSimSesTemplatePart("Hi {{name}}", { name: { first: "Ada" } });
    });

    assertInstanceOf(error, SimSesUnsupportedOperationException);
    assertStringIncludes(error.message, "{{name}}");
  });

  it("drops comments", () => {
    // Given both kinds of comment, one of them holding a tag.
    const rendered = renderSimSesTemplatePart(
      "Hi{{! greeting }} {{!-- not {{name}} --}}there",
      {},
    );

    assertIdentical(rendered, "Hi there");
  });

  it("removes the whitespace beside a tilde", () => {
    // Given a value asking for the space around it to go.
    const rendered = renderSimSesTemplatePart("[  {{~name~}} \n ]", {
      name: "Ada",
    });

    assertIdentical(rendered, "[Ada]");
  });

  describe("conditions", () => {
    it.each([
      [{ plan: "pro" }, "paid"],
      [{ plan: "" }, "free"],
      [{ plan: 0 }, "free"],
      [{ plan: [] }, "free"],
      [{ plan: ["pro"] }, "paid"],
      [{}, "free"],
    ])("renders %j as %s", (data, expected) => {
      // Given a part choosing between two branches, one way and the other.
      const rendered = renderSimSesTemplatePart(
        "{{#if plan}}paid{{else}}free{{/if}} " +
          "{{#unless plan}}free{{else}}paid{{/unless}}",
        data,
      );

      // Then an absent value counts as false instead of failing the render.
      assertIdentical(rendered, `${expected} ${expected}`);
    });

    it("renders nothing for a condition with no else", () => {
      // Given a condition that does not hold, around a value the data lacks.
      const rendered = renderSimSesTemplatePart(
        "Hi{{#if lastName}} {{lastName}}{{/if}}",
        {},
      );

      // Then the branch not taken is never rendered.
      assertIdentical(rendered, "Hi");
    });

    it("follows a chain of else ifs", () => {
      // Given a part with three branches.
      const part = "{{#if a}}A{{else if b}}B{{else}}C{{/if}}";

      assertIdentical(renderSimSesTemplatePart(part, { a: true }), "A");
      assertIdentical(renderSimSesTemplatePart(part, { b: true }), "B");
      assertIdentical(renderSimSesTemplatePart(part, {}), "C");
    });
  });

  describe("lists", () => {
    it("repeats a block for each item", () => {
      // Given the list example from the SES guide, reaching out of the item.
      const rendered = renderSimSesTemplatePart(
        "{{#each items}}{{@index}} {{name}} for {{../customer}}" +
          "{{#unless @last}}, {{/unless}}{{/each}}",
        { customer: "Ada", items: [{ name: "Tea" }, { name: "Milk" }] },
      );

      assertIdentical(rendered, "0 Tea for Ada, 1 Milk for Ada");
    });

    it("reads the item itself, the root and an object's keys", () => {
      // Given a list inside an object's values.
      const rendered = renderSimSesTemplatePart(
        "{{#each days}}{{@key}}:{{#each this}}{{.}}{{../../unit}}" +
          "{{@root.unit}} {{/each}}{{/each}}",
        { unit: "h", days: { mon: [1, 2], tue: [3] } },
      );

      assertIdentical(rendered, "mon:1hh 2hh tue:3hh ");
    });

    it("renders the else branch for a list that is empty or absent", () => {
      // Given a part with something to say when there is nothing to list.
      const part = "{{#each items}}{{this}}{{else}}Nothing{{/each}}";

      assertIdentical(renderSimSesTemplatePart(part, { items: [] }), "Nothing");
      assertIdentical(renderSimSesTemplatePart(part, {}), "Nothing");
    });

    it("fails to render a name the item lacks", () => {
      // Given an item without a name, inside data that has one.
      const error = assertThrowsError(() => {
        renderSimSesTemplatePart("{{#each items}}{{name}}{{/each}}", {
          name: "Ada",
          items: [{}],
        });
      });

      assertInstanceOf(error, SimSesTemplateRenderingError);
    });
  });

  it("reads from the value a with names", () => {
    // Given a part stepping into an object, and one absent from the data.
    const rendered = renderSimSesTemplatePart(
      "{{#with order}}{{id}} for {{../name}}{{/with}}" +
        "{{#with gift}}{{note}}{{else}}, no gift{{/with}}",
      { name: "Ada", order: { id: "A-1" } },
    );

    assertIdentical(rendered, "A-1 for Ada, no gift");
  });

  it("reads the value around the current one with two dots", () => {
    // Given a part stepping from a name into its length of service.
    const rendered = renderSimSesTemplatePart(
      "{{#with name}}{{#with ../years}}{{..}}{{/with}}{{/with}}",
      { name: "Ada", years: 3 },
    );

    assertIdentical(rendered, "Ada");
  });

  describe("inline partials", () => {
    it("renders a partial against the data where it is called", () => {
      // Given the partial from the SES guide, called on its own and in a list.
      const rendered = renderSimSesTemplatePart(
        '{{#* inline "fullName"}}{{firstName}}' +
          "{{#if lastName}} {{lastName}}{{/if}}{{/inline}}\n" +
          "Hello {{> fullName}}!\n" +
          "{{#each friends}}\n" +
          "- {{> fullName}}\n" +
          "{{/each}}",
        {
          firstName: "Ada",
          friends: [
            { firstName: "Grace", lastName: "Hopper" },
            { firstName: "Mary" },
          ],
        },
      );

      // Then the newline after the definition is left out, as the guide says,
      // and so are the lines holding only a block tag.
      assertIdentical(rendered, "Hello Ada!\n- Grace Hopper\n- Mary\n");
    });

    it("keeps the indentation before a partial on its own line", () => {
      // Given a definition trimmed with a tilde and an indented call.
      const rendered = renderSimSesTemplatePart(
        '{{#* inline "sign"}}\nAda\n{{/inline~}}\n\nFrom:\n  {{> sign}}\nEnd',
        {},
      );

      assertIdentical(rendered, "From:\n  Ada\nEnd");
    });

    it("gives up on a partial that calls itself without end", () => {
      // Given a partial with no way out.
      const error = assertThrowsError(() => {
        renderSimSesTemplatePart(
          '{{#* inline "loop"}}{{> loop}}{{/inline}}{{> loop}}',
          {},
        );
      });

      assertInstanceOf(error, SimSesTemplateRenderingError);
      assertStringIncludes(error.message, "loop");
    });
  });

  it("removes only the lines a block tag has to itself", () => {
    // Given Windows line endings, an indented tag, and a tag sharing a line.
    const rendered = renderSimSesTemplatePart(
      "\n  {{#if a}}\r\nyes\n  {{else}}\nno\n{{/if}}\nand {{#if a}}\nmore{{/if}}",
      { a: true },
    );

    assertIdentical(rendered, "\nyes\nand \nmore");
  });
});
