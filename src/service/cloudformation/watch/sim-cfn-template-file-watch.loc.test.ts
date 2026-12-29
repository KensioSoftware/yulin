import { readFile } from "node:fs/promises";
import {
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { TemporaryDirectory } from "../../../util/filesystem/temporary-directory.js";
import { simWatchConfig } from "../../../watch/sim-watch.config.js";
import { SimCfnTemplateFileWatch } from "./sim-cfn-template-file-watch.js";
import {
  putSitePage,
  sitePage,
  siteTemplate,
  templatePause,
  untilAppliedContent,
  WatchedTemplate,
} from "../../../../test/cloudformation/watched-template.js";

describe("a deployed template file that changes", () => {
  it("goes on watching when applying a change throws", async () => {
    // Given a watch whose change handler fails outright, rather than answering
    // a failed update the way the update itself does
    const directory = new TemporaryDirectory();
    await directory.writeFile("Site.template.json", "{}");
    await templatePause(250);

    const applied: string[] = [];
    const templatePath = directory.join("Site.template.json");
    const watch = new SimCfnTemplateFileWatch({
      templatePath,
      settleMs: 100,
      onChanged: async (): Promise<void> => {
        // oxlint-disable-next-line security/detect-non-literal-fs-filename
        applied.push(await readFile(templatePath, "utf8"));

        throw new Error("the watch itself is broken");
      },
    });
    watch.start();

    try {
      // When the file is written, applying it throws, and it is written again
      await directory.writeFile("Site.template.json", '{"Resources":{}}');
      await untilAppliedContent(applied, '{"Resources":{}}');
      await directory.writeFile("Site.template.json", '{"Description":"a"}');

      // Then the second save is applied too, rather than being refused by a
      // queue the first one left rejected
      await untilAppliedContent(applied, '{"Description":"a"}');
    } finally {
      watch.close();
    }
  });

  it("updates the Stack in place", async () => {
    // Given a Stack deployed from a watched template file, holding an Object
    const watched = await WatchedTemplate.of(siteTemplate());
    await putSitePage(watched.simAws);

    // Whatever runs on an update, such as reloading a page, sees the Stack as
    // it is by then
    let uploadsWhenUpdated = false;
    watched.whenUpdated(() => {
      uploadsWhenUpdated =
        watched.simAws.s3().getSimBucketByName("site-uploads") !== undefined;
    });

    try {
      // When the template is synthesized again with another Bucket in it
      await watched.write(siteTemplate({ withUploads: true }));
      await watched.updated();

      // Then the Bucket the change added is in simulated S3, and was already
      // there when the update was announced rather than when the write landed
      assertNonNullable(watched.simAws.s3().getSimBucketByName("site-uploads"));
      assertTrue(uploadsWhenUpdated);

      // And the Bucket it did not change still holds its Object, which is what
      // restarting the process for the change could not have done
      assertIdentical(await sitePage(watched.simAws), "<h1>Hello</h1>");
    } finally {
      watched.stop();
    }
  });

  it("makes one update out of a burst of writes", async () => {
    // Given a Stack deployed from a watched template file, watched with the
    // window a real save gets. The window has to outlast the gaps between the
    // writes below, and those gaps belong to the machine. A single write takes
    // tens of milliseconds on a loaded runner, long enough to step over the
    // short window the rest of these tests run on. The burst is then applied in
    // pieces, one update for each template it was written with.
    const watched = await WatchedTemplate.of(siteTemplate(), {
      settleMs: simWatchConfig.settleMs,
    });

    try {
      // When it is written several times in a row, as one save does
      await watched.write(siteTemplate({ description: "one" }));
      await watched.write(siteTemplate({ description: "two" }));
      await watched.write(siteTemplate({ withUploads: true }));

      // A second update would settle in one more window. Waiting that out is
      // what makes a burst applied in pieces show up in the count below.
      await watched.updated();
      await templatePause(simWatchConfig.settleMs * 2);

      // Then the Stack is updated once, to the template that was left there
      assertIdentical(watched.updateCount(), 1);
      assertNonNullable(watched.simAws.s3().getSimBucketByName("site-uploads"));
    } finally {
      watched.stop();
    }
  });

  it("leaves the Resources it did not reach serving when an update fails", async () => {
    // Given a Stack deployed from a watched template file, holding an Object,
    // and a Bucket outside the Stack with the name the change wants
    const watched = await WatchedTemplate.of(siteTemplate());
    await putSitePage(watched.simAws);
    await watched.simAws
      .s3()
      .createBucket({ input: { Bucket: "site-uploads" } });

    try {
      // When the changed template asks for a Bucket that cannot be created
      await watched.write(siteTemplate({ withUploads: true }));
      await watched.failedUpdates();

      // Then the reason is reported
      assertStringIncludes(
        watched.failed().at(0)?.message ?? "",
        "site-uploads",
      );

      // And the Resource the failed update never got to is still serving,
      // which a restart on a template that no longer deploys could not have
      // managed
      assertIdentical(await sitePage(watched.simAws), "<h1>Hello</h1>");
    } finally {
      watched.stop();
    }
  });
});
