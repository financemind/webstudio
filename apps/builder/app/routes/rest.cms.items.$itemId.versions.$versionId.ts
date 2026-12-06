import type { ActionFunctionArgs } from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { getVersion, restoreVersion } from "~/services/cms/cms-ops.server";
import {
  fail,
  methodNotAllowed,
  respond,
} from "~/services/cms/cms-respond.server";
import { requireId } from "~/services/cms/cms-http.server";

export const action = async ({ request, params }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["POST"]);
  }
  const { projectId, client } = await guardCms(request, "edit");
  const itemId = requireId(params.itemId, "itemId");
  const versionId = requireId(params.versionId, "versionId");
  // the version must belong to the item in the route
  const found = await getVersion(client, projectId, versionId);
  if (found.ok === false) {
    return respond(found);
  }
  if (found.data?.parent !== itemId) {
    return fail(404, "Version not found");
  }
  return respond(await restoreVersion(client, projectId, versionId));
};
