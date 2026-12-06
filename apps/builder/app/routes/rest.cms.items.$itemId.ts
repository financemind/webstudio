import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import {
  deleteItem,
  getItem,
  saveItem,
  type ItemWrite,
} from "~/services/cms/cms-ops.server";
import {
  fail,
  methodNotAllowed,
  respond,
} from "~/services/cms/cms-respond.server";
import {
  readJson,
  readLocale,
  requireId,
} from "~/services/cms/cms-http.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { projectId, client } = await guardCms(request, "view");
  const itemId = requireId(params.itemId, "itemId");
  return respond(await getItem(client, projectId, itemId, readLocale(request)));
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  switch (request.method.toUpperCase()) {
    case "PATCH": {
      const { projectId, client, can } = await guardCms(request, "edit");
      const itemId = requireId(params.itemId, "itemId");
      const mode = new URL(request.url).searchParams.get("mode");
      if (mode !== "draft" && mode !== "publish" && mode !== "unpublish") {
        return fail(400, "mode must be draft, publish or unpublish");
      }
      const body = await readJson<ItemWrite>(request);
      // changing a slug changes the public URL: that needs build, like the server enforces
      if (body.slug !== undefined && (await can("build")) === false) {
        delete body.slug;
      }
      return respond(
        await saveItem(
          client,
          projectId,
          itemId,
          readLocale(request),
          body,
          mode
        )
      );
    }
    case "DELETE": {
      const { projectId, client } = await guardCms(request, "edit");
      const itemId = requireId(params.itemId, "itemId");
      return respond(await deleteItem(client, projectId, itemId));
    }
    default:
      return methodNotAllowed(["GET", "PATCH", "DELETE"]);
  }
};
