import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import type { SimSesTemplateStore } from "../../template/sim-ses-template-store.js";
import type { SimSesReadContent } from "./sim-ses-read-content.js";
import { readSimSesSimpleMessage } from "./sim-ses-simple-content.js";
import { SimSesTemplateSendReader } from "./sim-ses-template-send.js";
import type { SimSesEmailContent } from "./send.command.js";

interface SimSesContentReaderProperties {
  readonly templates: SimSesTemplateStore;
}

/**
 * Reads the content of a simple or templated send.
 *
 * A raw message is read before it gets here, as its headers say who sent it.
 */
export class SimSesContentReader {
  readonly #templateSends: SimSesTemplateSendReader;

  constructor(properties: SimSesContentReaderProperties) {
    this.#templateSends = new SimSesTemplateSendReader({
      templates: properties.templates,
    });
  }

  /**
   * Read the content of a send, refusing what SES would refuse.
   */
  read(content: SimSesEmailContent | undefined): SimSesReadContent {
    if (content === undefined) {
      throw new SimSesBadRequestException(
        "1 validation error detected: Value at 'content' failed to satisfy " +
          "constraint: Member must not be null",
      );
    }

    if (content.Template !== undefined) {
      return this.#templateSends.read(content.Template);
    }

    if (content.Simple === undefined) {
      throw new SimSesBadRequestException(
        "Content must specify one of Simple, Raw or Template.",
      );
    }

    return readSimSesSimpleMessage(content.Simple);
  }
}
