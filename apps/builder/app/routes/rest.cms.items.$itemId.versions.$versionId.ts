import type { ActionFunctionArgs } from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { restoreVersion } from "~/services/cms/cms-ops.server";
import { methodNotAllowed, respond } from "~/services/cms/cms-respond.server";
import { requireId } from "~/services/cms/cms-http.server";

export const action = async ({ request, params }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["POST"]);
  }
  const { projectId, client } = await guardCms(request, "edit");
  requireId(params.itemId, "itemId");
  const versionId = requireId(params.versionId, "versionId");
  return respond(await restoreVersion(client, projectId, versionId));
};
