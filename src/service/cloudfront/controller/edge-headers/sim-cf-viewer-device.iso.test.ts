import { assertObjectEquals } from "@kensio/smartass";
import { describe, it } from "vitest";

import { simCfViewerDeviceHeaders } from "./sim-cf-viewer-device.js";

describe("The device headers CloudFront reads from a User-Agent", () => {
  it.each([
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36",
      ["desktop"],
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1",
      ["ios", "mobile"],
    ],
    [
      "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1",
      ["ios", "tablet"],
    ],
    [
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0.0.0 Mobile Safari/537.36",
      ["android", "mobile"],
    ],
    [
      "Mozilla/5.0 (Linux; Android 15; SM-X910) Chrome/140.0.0.0 Safari/537.36",
      ["android", "tablet"],
    ],
    [
      "Mozilla/5.0 (SMART-TV; Linux; Tizen 8.0) Version/8.0 TV Safari/537.36",
      ["smarttv"],
    ],
  ])("reads %s", (userAgent, kinds) => {
    // Given the User-Agent one kind of browser sends.
    // When CloudFront reads it.
    const headers = simCfViewerDeviceHeaders(userAgent);

    // Then every device header says whether the viewer is that kind.
    assertObjectEquals(
      headers,
      Object.fromEntries(
        ["android", "desktop", "ios", "mobile", "smarttv", "tablet"].map(
          (kind) => [
            `cloudfront-is-${kind}-viewer`,
            String(kinds.includes(kind)),
          ],
        ),
      ),
    );
  });
});
