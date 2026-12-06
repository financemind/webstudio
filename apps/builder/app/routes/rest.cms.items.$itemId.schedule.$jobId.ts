import type { ActionFunctionArgs } from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { cancelSchedule } from "~/services/cms/cms-ops.server";
import { methodNotAllowed, respond } from "~/services/cms/cms-respond.server";
import { requireId } from "~/services/cms/cms-http.server";

export const action = async ({ request, params }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "DELETE") {
    return methodNotAllowed(["DELETE"]);
  }
  const { projectId, client } = await guardCms(request, "edit");
  const itemId = requireId(params.itemId, "itemId");
  const jobId = requireId(params.jobId, "jobId");
  return respond(await cancelSchedule(client, projectId, itemId, jobId));
};
