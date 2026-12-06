import { json, type LoaderFunctionArgs } from "@remix-run/server-runtime";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { guardCms } from "~/services/cms/cms-guard.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { projectId, env } = await guardCms(request, "view");
  return json(
    { projectId, publicUrl: env.publicUrl, locales: ["sv", "en"] },
    { headers: privateNoStoreResponseHeaders }
  );
};
