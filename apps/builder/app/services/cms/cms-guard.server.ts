import { parseBuilderUrl } from "@webstudio-is/protocol";
import {
  authorizeProject,
  type ProjectPermit,
} from "@webstudio-is/trpc-interface/index.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import { getCmsEnv, type CmsEnv } from "./cms-env.server";
import { createCmsClient, type CmsClient } from "./cms-client.server";
import { fail } from "./cms-respond.server";

export type CmsGuardDeps = {
  getEnv: () => CmsEnv | undefined;
  createContext: (
    request: Request
  ) => Promise<{ authorization: { type: string } }>;
  hasProjectPermit: (
    props: { projectId: string; permit: ProjectPermit },
    context: never
  ) => Promise<boolean>;
  ensureApiCsrf: (request: Request) => Promise<void>;
  createClient: (env: CmsEnv) => CmsClient;
};

// Created on first use so importing this module stays cheap (the builder
// context and CSRF modules pull in heavy server code).
let defaultDeps: CmsGuardDeps | undefined;
const getDefaultDeps = async (): Promise<CmsGuardDeps> => {
  if (defaultDeps === undefined) {
    const [{ createContext }, { ensureApiCsrf }] = await Promise.all([
      import("~/shared/context.server"),
      import("~/services/api-auth.server"),
    ]);
    defaultDeps = {
      getEnv: () => getCmsEnv(),
      createContext,
      hasProjectPermit:
        authorizeProject.hasProjectPermit as CmsGuardDeps["hasProjectPermit"],
      ensureApiCsrf: (request) => ensureApiCsrf(request),
      createClient: (env) => createCmsClient(env),
    };
  }
  return defaultDeps;
};

const MUTATING = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/** Authorize a CMS route for the project whose builder host the request came from. Throws a Response on failure. */
export const guardCms = async (
  request: Request,
  minPermit: ProjectPermit,
  deps?: CmsGuardDeps
) => {
  const d = deps ?? (await getDefaultDeps());
  preventCrossOriginCookie(request);
  const env = d.getEnv();
  if (env === undefined) {
    throw fail(404, "CMS is not configured");
  }
  const { projectId } = parseBuilderUrl(request.url);
  if (projectId === undefined) {
    throw fail(404, "Project not found");
  }
  const context = await d.createContext(request);
  const type = context.authorization.type;
  if (type === "anonymous" || type === "service") {
    throw fail(401, "Authentication required");
  }
  if (MUTATING.has(request.method.toUpperCase())) {
    await d.ensureApiCsrf(request);
  }
  if (
    (await d.hasProjectPermit(
      { projectId, permit: minPermit },
      context as never
    )) === false
  ) {
    throw fail(403, "You don't have access to this");
  }
  return { projectId, client: d.createClient(env), env };
};
