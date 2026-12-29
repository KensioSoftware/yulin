import { readFile } from "node:fs/promises";
import { zipSimCdkAssetDirectory } from "./sim-cdk-asset-directory-zip.js";

/**
 * Read the publishable bytes for one CDK cloud assembly file asset.
 *
 * CDK stages two shapes of file asset in a cloud assembly. A "file" asset is
 * already a single file on disk, such as the stack template JSON or a prebuilt
 * layer zip, and publishes byte for byte. A "zip" asset is a directory that the
 * real `cdk-assets` publisher zips on its way to the staging bucket, so the
 * simulated publisher zips it here, in memory.
 */
export async function readSimCdkAssetBytes(
  sourcePath: string,
  packaging: string | undefined,
): Promise<Uint8Array> {
  if (packaging === "zip") {
    return await zipSimCdkAssetDirectory(sourcePath);
  }

  // oxlint-disable-next-line security/detect-non-literal-fs-filename
  return await readFile(sourcePath);
}
