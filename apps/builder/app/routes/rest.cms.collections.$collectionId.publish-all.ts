import { json, type ActionFunctionArgs } from "@remix-run/server-runtime";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { guardCms } from "~/services/cms/cms-guard.server";
import { requireId } from "~/services/cms/cms-http.server";
import {
  getSchedule,
  listDraftItems,
  publishItem,
} from "~/services/cms/cms-ops.server";
import { fail, methodNotAllowed } from "~/services/cms/cms-respond.server";

export const action = async ({ request, params }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["POST"]);
  }
  const { projectId, client } = await guardCms(request, "build");
  const collectionId = requireId(params.collectionId, "collectionId");
  const drafts = await listDraftItems(client, projectId, collectionId, 50);
  if (drafts.ok === false) {
    return fail(drafts.status >= 500 ? 502 : drafts.status, drafts.message);
  }
  let published = 0;
  const failed: { slug: string; error: string }[] = [];
  const skipped: { slug: string; at: string }[] = [];
  for (const doc of drafts.data.docs ?? []) {
    const slug = String(doc.slug ?? doc.id);
    // Items with a pending scheduled publish are embargoed: leave them to their job.
    const schedule = await getSchedule(client, projectId, String(doc.id));
    if (schedule.ok === false) {
      failed.push({
        slug,
        error: `Could not check the schedule, so it was not published: ${schedule.message}`,
      });
      continue;
    }
    const pending = (schedule.data.docs ?? [])
      .filter((job) => job.type === "publish" && job.failed !== true)
      .map((job) => String(job.at ?? ""))
      .sort()[0];
    if (pending !== undefined) {
      skipped.push({ slug, at: pending });
      continue;
    }
    const result = await publishItem(client, projectId, String(doc.id));
    if (result.ok) {
      published += 1;
    } else {
      failed.push({
        slug,
        error:
          result.errors.map((e) => `${e.path}: ${e.message}`).join("; ") ||
          result.message,
      });
    }
  }
  return json(
    {
      published,
      failed,
      skipped,
      remaining: Math.max(0, (drafts.data.totalDocs ?? 0) - published),
    },
    { headers: privateNoStoreResponseHeaders }
  );
};
