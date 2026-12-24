import type {
  SimFirehoseProcessingConfiguration,
  SimFirehoseProcessor,
} from "../../processing/sim-firehose-processing.command.js";
import { simFirehoseUnsimulatedProcessors } from "../../processing/sim-firehose-processing.js";
import type { SimCfnFirehoseFields } from "./sim-cfn-firehose-fields.js";

/**
 * What a destination does to its records, as the template declares it.
 *
 * A processor this simulation does not run is recorded against the Resource and
 * left out, so the processors around it still run.
 */
export function simCfnFirehoseProcessing(
  destination: SimCfnFirehoseFields,
): SimFirehoseProcessingConfiguration | undefined {
  const processing = destination.group("ProcessingConfiguration");

  return (
    processing && {
      Enabled: processing.flag("Enabled"),
      Processors: processing
        .groups("Processors")
        .flatMap((processor) => simulatedProcessor(processor)),
    }
  );
}

/**
 * A processor to run, or nothing for one that is not simulated.
 */
function simulatedProcessor(
  processor: SimCfnFirehoseFields,
): SimFirehoseProcessor[] {
  const type = processor.text("Type");
  const unsimulated = simFirehoseUnsimulatedProcessors.get(type ?? "");

  if (unsimulated !== undefined) {
    processor.ignoreAll(`${String(type)} is not simulated: ${unsimulated}`);

    return [];
  }

  return [
    {
      Type: type,
      Parameters: processor.groups("Parameters").map((parameter) => ({
        ParameterName: parameter.text("ParameterName"),
        ParameterValue: parameter.text("ParameterValue"),
      })),
    },
  ];
}
