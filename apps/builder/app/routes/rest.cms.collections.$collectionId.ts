import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import {
  deleteCollection,
  getCollection,
  updateCollection,
} from "~/services/cms/cms-ops.server";
import { methodNotAllowed, respond } from "~/services/cms/cms-respond.server";
import { readJson, requireId } from "~/services/cms/cms-http.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { projectId, client } = await guardCms(request, "view");
  const collectionId = requireId(params.collectionId, "collectionId");
  return respond(await getCollection(client, projectId, collectionId));
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  switch (request.method.toUpperCase()) {
    case "PATCH": {
      const { projectId, client } = await guardCms(request, "build");
      const collectionId = requireId(params.collectionId, "collectionId");
      const body =
        await readJson<Parameters<typeof updateCollection>[3]>(request);
      return respond(
        await updateCollection(client, projectId, collectionId, body)
      );
    }
    case "DELETE": {
      const { projectId, client } = await guardCms(request, "admin");
      const collectionId = requireId(params.collectionId, "collectionId");
      return respond(await deleteCollection(client, projectId, collectionId));
    }
    default:
      return methodNotAllowed(["GET", "PATCH", "DELETE"]);
  }
};
