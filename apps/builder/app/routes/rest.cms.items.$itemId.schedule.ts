import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { addSchedule, getSchedule } from "~/services/cms/cms-ops.server";
import { methodNotAllowed, respond } from "~/services/cms/cms-respond.server";
import { jsonFail, readJson, requireId } from "~/services/cms/cms-http.server";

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
  const body = await readJson<Record<string, unknown>>(request);
  const errors: Array<{ path: string; message: string }> = [];
  if (body.type !== "publish" && body.type !== "unpublish") {
    errors.push({ path: "type", message: "Must be publish or unpublish" });
  }
  const at = typeof body.at === "string" ? new Date(body.at) : undefined;
  if (at === undefined || Number.isNaN(at.getTime())) {
    errors.push({ path: "at", message: "Must be an ISO date" });
  } else if (at.getTime() <= Date.now()) {
    errors.push({ path: "at", message: "Must be in the future" });
  }
  if (
    body.locale !== undefined &&
    body.locale !== "sv" &&
    body.locale !== "en"
  ) {
    errors.push({ path: "locale", message: "Must be sv or en" });
  }
  if (errors.length > 0) {
    return jsonFail(400, "Invalid schedule", errors);
  }
  return respond(
    await addSchedule(client, projectId, itemId, {
      type: body.type as "publish" | "unpublish",
      at: body.at as string,
      locale: body.locale as "sv" | "en" | undefined,
    }),
    201
  );
};
