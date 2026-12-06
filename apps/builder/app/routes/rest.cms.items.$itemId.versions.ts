import type { LoaderFunctionArgs } from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { listVersions } from "~/services/cms/cms-ops.server";
import { respond } from "~/services/cms/cms-respond.server";
import { readLocale, requireId } from "~/services/cms/cms-http.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { projectId, client } = await guardCms(request, "view");
  const itemId = requireId(params.itemId, "itemId");
  return respond(
    await listVersions(client, projectId, itemId, readLocale(request))
  );
};
