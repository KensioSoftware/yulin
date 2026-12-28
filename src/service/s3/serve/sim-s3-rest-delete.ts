import type { SimAwsServiceRequest } from "../../../serve/controller/sim-service-controller.js";
import type { SimDeleteObjectCommandInput } from "../command/delete-object/delete-object.command.js";
import type { SimS3RestObjectRoute } from "./sim-s3-route.js";
import { simS3ServedDeleteInput } from "./sim-s3-served-object-input.js";

/**
 * The deletion a `DELETE` over the S3 REST endpoint asks for.
 */
export function simS3RestDeleteInput(
  route: SimS3RestObjectRoute,
  serviceRequest: SimAwsServiceRequest,
): SimDeleteObjectCommandInput {
  const { request } = serviceRequest;

  return {
    Bucket: route.bucket.bucketName,
    Key: route.objectKey,
    ...simS3ServedDeleteInput(
      new URL(request.url).searchParams,
      request.headers,
    ),
  };
}
