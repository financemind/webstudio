import { json } from "@remix-run/server-runtime";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import type { CmsResult } from "./cms-client.server";

export const respond = <T>(
  result: CmsResult<T>,
  successStatus?: number
): Response =>
  result.ok && result.data === null
    ? new Response(null, {
        status: 204,
        headers: privateNoStoreResponseHeaders,
      })
    : result.ok
      ? json(result.data, {
          status: successStatus ?? result.status,
          headers: privateNoStoreResponseHeaders,
        })
      : json(
          { message: result.message, errors: result.errors },
          { status: result.status, headers: privateNoStoreResponseHeaders }
        );

export const methodNotAllowed = (allowed: string[]): Response =>
  json(
    { message: "Method not allowed" },
    {
      status: 405,
      headers: { ...privateNoStoreResponseHeaders, Allow: allowed.join(", ") },
    }
  );

export const fail = (status: number, message: string): Response =>
  json(
    { message, errors: [] },
    { status, headers: privateNoStoreResponseHeaders }
  );
