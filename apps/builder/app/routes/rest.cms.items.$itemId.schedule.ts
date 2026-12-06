import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { addSchedule, getSchedule } from "~/services/cms/cms-ops.server";
import { methodNotAllowed, respond } from "~/services/cms/cms-respond.server";
import { readJson, requireId } from "~/services/cms/cms-http.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { projectId, client } = await guardCms(request, "view");
  const itemId = requireId(params.itemId, "itemId");
  return respond(await getSchedule(client, projectId, itemId));
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["GET", "POST"]);
  }
  const { projectId, client } = await guardCms(request, "edit");
  const itemId = requireId(params.itemId, "itemId");
  const body = await readJson<Parameters<typeof addSchedule>[3]>(request);
  return respond(await addSchedule(client, projectId, itemId, body), 201);
};
