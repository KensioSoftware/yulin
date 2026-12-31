import type { SimSesTemplateProgram } from "./sim-ses-template-nodes.js";

type SimSesTemplatePartials = ReadonlyMap<string, SimSesTemplateProgram>;

/**
 * A value paths read from, and the one around it that `../` reaches.
 */
interface SimSesTemplateContext {
  readonly value: unknown;
  readonly parent?: SimSesTemplateContext | undefined;
}

/**
 * What `@index`, `@key`, `@first` and `@last` read inside an `each`, and the
 * frame of the `each` around it that `@../` reaches.
 */
interface SimSesTemplateFrame {
  readonly variables: Readonly<Record<string, unknown>>;
  readonly parent?: SimSesTemplateFrame | undefined;
}

interface SimSesTemplateScopeProperties {
  readonly context: SimSesTemplateContext;
  readonly frame: SimSesTemplateFrame;
  readonly partials: SimSesTemplatePartials;
}

/**
 * The data a stretch of a template is rendered against.
 *
 * The outermost scope is the send's template data. An `each` or a `with` opens
 * another inside it, reached from there through `../`.
 */
export class SimSesTemplateScope {
  readonly #properties: SimSesTemplateScopeProperties;

  private constructor(properties: SimSesTemplateScopeProperties) {
    this.#properties = properties;
  }

  /**
   * The scope a whole part is rendered in.
   */
  static of(data: Readonly<Record<string, unknown>>): SimSesTemplateScope {
    return new SimSesTemplateScope({
      context: { value: data },
      frame: { variables: { root: data } },
      partials: new Map(),
    });
  }

  get context(): SimSesTemplateContext {
    return this.#properties.context;
  }

  get frame(): SimSesTemplateFrame {
    return this.#properties.frame;
  }

  get partials(): SimSesTemplatePartials {
    return this.#properties.partials;
  }

  /**
   * The scope inside a `with`.
   *
   * A block given the value it is already in opens no new level, and `../` in
   * it reaches what it would have reached outside.
   */
  within(value: unknown): SimSesTemplateScope {
    if (value === this.context.value) {
      return this;
    }

    return new SimSesTemplateScope({
      ...this.#properties,
      context: { value, parent: this.context },
    });
  }

  /**
   * The scope of one turn of an `each`.
   */
  iterating(
    item: unknown,
    variables: Readonly<Record<string, unknown>>,
  ): SimSesTemplateScope {
    return new SimSesTemplateScope({
      ...this.within(item).#properties,
      frame: {
        variables: { ...this.frame.variables, ...variables },
        parent: this.frame,
      },
    });
  }

  /**
   * The scope of a run that defines inline partials of its own.
   */
  defining(partials: SimSesTemplatePartials): SimSesTemplateScope {
    if (partials.size === 0) {
      return this;
    }

    return new SimSesTemplateScope({
      ...this.#properties,
      partials: new Map([...this.partials, ...partials]),
    });
  }
}
