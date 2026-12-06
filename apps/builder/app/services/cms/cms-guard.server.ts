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

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Authorize a CMS route for the project whose builder host the request came from. Throws a Response on failure. */
export const guardCms = async (
  request: Request,
  minPermit: ProjectPermit,
  deps?: CmsGuardDeps
) => {
  const d = deps ?? (await getDefaultDeps());
  preventCrossOriginCookie(request);
  const { projectId } = parseBuilderUrl(request.url);
  if (projectId === undefined) {
    throw fail(404, "Project not found");
  }
  let context: Awaited<ReturnType<CmsGuardDeps["createContext"]>>;
  try {
    context = await d.createContext(request);
  } catch (error) {
    const unauthorized =
      (error instanceof Response && error.status === 401) ||
      (error as { code?: string } | null)?.code === "UNAUTHORIZED";
    if (unauthorized) {
      throw fail(401, "Authentication required");
    }
    console.error(
      "CMS authorization failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    throw fail(500, "Authorization failed");
  }
  const type = context.authorization.type;
  if (type !== "user" && type !== "token") {
    throw fail(401, "Authentication required");
  }
  let env: CmsEnv | undefined;
  try {
    env = d.getEnv();
  } catch (error) {
    console.error(
      "CMS is invalid or misconfigured:",
      error instanceof Error ? error.message : "unknown error"
    );
    throw fail(500, "CMS is misconfigured");
  }
  if (env === undefined) {
    throw fail(404, "CMS is not configured");
  }
  if (SAFE_METHODS.has(request.method.toUpperCase()) === false) {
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
  return {
    projectId,
    client: d.createClient(env),
    env,
    /** Whether the user also has a higher permit than the route's minimum. */
    can: (permit: ProjectPermit) =>
      d.hasProjectPermit({ projectId, permit }, context as never),
  };
};
