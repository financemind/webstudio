import { json, type ActionFunctionArgs } from "@remix-run/server-runtime";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { guardCms } from "~/services/cms/cms-guard.server";
import { readJson, requireId } from "~/services/cms/cms-http.server";
import { fetchImportImage } from "~/services/cms/cms-image-fetch.server";
import {
  importRows,
  parseImportRequest,
  type ImportCollection,
} from "~/services/cms/cms-import.server";
import { getCollection } from "~/services/cms/cms-ops.server";
import {
  fail,
  methodNotAllowed,
  respond,
} from "~/services/cms/cms-respond.server";

export const action = async ({ request, params }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["POST"]);
  }
  const { projectId, client } = await guardCms(request, "build");
  const collectionId = requireId(params.collectionId, "collectionId");
  const parsed = parseImportRequest(await readJson<unknown>(request));
  if (parsed.ok === false) {
    return fail(400, parsed.message);
  }
  const collection = await getCollection(client, projectId, collectionId);
  if (collection.ok === false) {
    return respond(collection);
  }
  if (collection.data.archived === true) {
    return fail(400, "Collection is archived");
  }
  const extraHosts = new Set(parsed.imageHosts);
  const result = await importRows(
    {
      client,
      projectId,
      fetchImage: (url) =>
        fetchImportImage(url, undefined, undefined, extraHosts),
    },
    {
      collection: collection.data as unknown as ImportCollection,
      locale: parsed.locale,
      rows: parsed.rows,
    }
  );
  if (result.ok === false) {
    return fail(result.status === 400 ? 400 : 502, result.message);
  }
  return json(
    { results: result.results },
    { headers: privateNoStoreResponseHeaders }
  );
};
