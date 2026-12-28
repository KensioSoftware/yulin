import vm from "node:vm";

import type { SimZipArchive } from "../../../../../util/zip/zip-archive.js";
import type { SimLambdaVmCommonJsModule } from "./sim-lambda-vm-module.types.js";
import { userCodeSyntaxError } from "./sim-lambda-vm-syntax-error.js";

/**
 * Sim Lambda module code runs synchronously at import time, so evaluation is
 * bounded like real Lambda bounds its init phase.
 */
const moduleEvaluationTimeoutMs = 5000;

/**
 * Compile one CommonJS module of a function code archive into the function's
 * vm context, wrapped in the function Node.js wraps a module in.
 */
export function compileSimLambdaVmModule(
  filePath: string,
  { archive, context }: { archive: SimZipArchive; context: vm.Context },
): SimLambdaVmCommonJsModule {
  const source = archive.file(filePath).toString();
  const wrapped = `(function (exports, require, module, __filename, __dirname) {\n${
    source
  }\n})`;

  let script: vm.Script;
  try {
    script = new vm.Script(wrapped, {
      filename: filePath,
      // The wrapper opens on a line of its own.
      lineOffset: -1,
    });
  } catch (error) {
    throw userCodeSyntaxError(filePath, error);
  }

  return script.runInContext(context, {
    timeout: moduleEvaluationTimeoutMs,
    breakOnSigint: true,
  }) as SimLambdaVmCommonJsModule;
}
