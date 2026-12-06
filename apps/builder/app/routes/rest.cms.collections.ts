import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import {
  createCollection,
  listCollections,
} from "~/services/cms/cms-ops.server";
import { methodNotAllowed, respond } from "~/services/cms/cms-respond.server";
import { readJson } from "~/services/cms/cms-http.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { projectId, client } = await guardCms(request, "view");
  return respond(await listCollections(client, projectId));
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["GET", "POST"]);
  }
  const { projectId, client } = await guardCms(request, "build");
  const body = await readJson<Parameters<typeof createCollection>[2]>(request);
  return respond(await createCollection(client, projectId, body), 201);
};
