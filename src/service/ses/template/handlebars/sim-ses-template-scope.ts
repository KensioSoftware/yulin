import type { SimSesTemplateNode } from "./sim-ses-template-nodes.js";

interface SimSesTemplateScopeProperties {
  readonly value: unknown;
  readonly partials: ReadonlyMap<string, readonly SimSesTemplateNode[]>;
  readonly parent?: SimSesTemplateScope;

  /** What `@index`, `@key`, `@first` and `@last` read inside an `each`. */
  readonly variables?: Readonly<Record<string, unknown>>;
}

/**
 * The data a stretch of a template is rendered against.
 *
 * The outermost scope is the send's template data. An `each` or a `with` opens
 * another inside it, reached from there through `../`.
 */
export class SimSesTemplateScope {
  readonly value: unknown;
  readonly partials: ReadonlyMap<string, readonly SimSesTemplateNode[]>;
  readonly parent: SimSesTemplateScope | undefined;
  readonly variables: Readonly<Record<string, unknown>>;

  constructor(properties: SimSesTemplateScopeProperties) {
    this.value = properties.value;
    this.partials = properties.partials;
    this.parent = properties.parent;
    this.variables = {
      ...properties.parent?.variables,
      ...properties.variables,
      root: properties.parent?.variables["root"] ?? properties.value,
    };
  }

  /**
   * The scope an `each` or a `with` renders its body in.
   */
  child(
    value: unknown,
    variables: Readonly<Record<string, unknown>> = {},
  ): SimSesTemplateScope {
    return new SimSesTemplateScope({
      value,
      variables,
      partials: this.partials,
      parent: this,
    });
  }
}
