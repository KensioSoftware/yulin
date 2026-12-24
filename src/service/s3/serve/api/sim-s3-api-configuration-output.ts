import type {
  SimS3DeletedObject,
  SimS3DeleteObjectsError,
} from "../../command/delete-objects/delete-objects.command.js";
import {
  xmlDocument,
  xmlElement,
  xmlValue,
} from "../../../../util/xml/xml-writer.js";

/**
 * Writing the S3 configuration documents and the removal result.
 *
 * These are the responses that are neither a listing nor an Object, and each
 * one is the XML form of a configuration a Bucket holds.
 */

/**
 * Write a Block Public Access configuration.
 */
export function publicAccessBlockXml(output: Record<string, unknown>): string {
  const configuration = (output["PublicAccessBlockConfiguration"] ??
    {}) as Record<string, boolean | undefined>;

  return xmlDocument(
    "PublicAccessBlockConfiguration",
    xmlValue("BlockPublicAcls", configuration["BlockPublicAcls"]) +
      xmlValue("IgnorePublicAcls", configuration["IgnorePublicAcls"]) +
      xmlValue("BlockPublicPolicy", configuration["BlockPublicPolicy"]) +
      xmlValue("RestrictPublicBuckets", configuration["RestrictPublicBuckets"]),
  );
}

interface EncryptionRule {
  readonly ApplyServerSideEncryptionByDefault?:
    | { readonly SSEAlgorithm?: string; readonly KMSMasterKeyID?: string }
    | undefined;
  readonly BucketKeyEnabled?: boolean | undefined;
}

/**
 * Write a Bucket's default encryption configuration.
 */
export function encryptionConfigurationXml(
  output: Record<string, unknown>,
): string {
  const configuration = (output["ServerSideEncryptionConfiguration"] ?? {}) as {
    readonly Rules?: readonly EncryptionRule[];
  };

  return xmlDocument(
    "ServerSideEncryptionConfiguration",
    (configuration.Rules ?? [])
      .map((rule) =>
        xmlElement(
          "Rule",
          xmlElement(
            "ApplyServerSideEncryptionByDefault",
            xmlValue(
              "SSEAlgorithm",
              rule.ApplyServerSideEncryptionByDefault?.SSEAlgorithm,
            ) +
              xmlValue(
                "KMSMasterKeyID",
                rule.ApplyServerSideEncryptionByDefault?.KMSMasterKeyID,
              ),
          ) + xmlValue("BucketKeyEnabled", rule.BucketKeyEnabled),
        ),
      )
      .join(""),
  );
}

/**
 * Write the result of a multi-Object removal.
 */
export function deleteResultXml(output: Record<string, unknown>): string {
  const deleted = ((output["Deleted"] ?? []) as readonly SimS3DeletedObject[])
    .map((object) =>
      xmlElement(
        "Deleted",
        xmlValue("Key", object.Key) +
          xmlValue("VersionId", object.VersionId) +
          xmlValue("DeleteMarker", object.DeleteMarker) +
          xmlValue("DeleteMarkerVersionId", object.DeleteMarkerVersionId),
      ),
    )
    .join("");

  const errors = (
    (output["Errors"] ?? []) as readonly SimS3DeleteObjectsError[]
  )
    .map((error) =>
      xmlElement(
        "Error",
        xmlValue("Key", error.Key) +
          xmlValue("VersionId", error.VersionId) +
          xmlValue("Code", error.Code) +
          xmlValue("Message", error.Message),
      ),
    )
    .join("");

  return xmlDocument("DeleteResult", deleted + errors);
}
