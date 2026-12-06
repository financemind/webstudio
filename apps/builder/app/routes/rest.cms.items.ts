import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import {
  createItem,
  listItems,
  type ItemWrite,
} from "~/services/cms/cms-ops.server";
import { methodNotAllowed, respond } from "~/services/cms/cms-respond.server";
import {
  readInt,
  readJson,
  readLocale,
  requireId,
} from "~/services/cms/cms-http.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { projectId, client } = await guardCms(request, "view");
  const query = new URL(request.url).searchParams;
  const collectionId = requireId(query.get("collectionId"), "collectionId");
  return respond(
    await listItems(client, projectId, {
      collectionId,
      locale: readLocale(request),
      page: readInt(request, "page", 1),
      limit: readInt(request, "limit", 50),
      search: query.get("search") ?? undefined,
    })
  );
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["GET", "POST"]);
  }
  const { projectId, client } = await guardCms(request, "edit");
  const body = await readJson<ItemWrite>(request);
  if (body.cmsCollection !== undefined) {
    requireId(body.cmsCollection, "cmsCollection");
  }
  return respond(
    await createItem(client, projectId, readLocale(request), body),
    201
  );
};
