import { json } from "@remix-run/server-runtime";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { fail } from "./cms-respond.server";
import type { Locale } from "./cms-ops.server";

const ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every id that ends up in a CMS path or filter must be a uuid. Throws a 400 Response otherwise. */
export const requireId = (value: string | null | undefined, _name: string) => {
  if (
    value === undefined ||
    value === null ||
    ID_PATTERN.test(value) === false
  ) {
    throw fail(400, "Invalid id");
  }
  return value;
};

export const readLocale = (request: Request): Locale =>
  new URL(request.url).searchParams.get("locale") === "en" ? "en" : "sv";

/** Read the body through a counting reader, whatever content-length says. Throws a 413 Response past the cap. */
export const readBounded = async (
  request: Request,
  maxBytes: number
): Promise<Uint8Array> => {
  if (request.body === null) {
    return new Uint8Array(0);
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        throw fail(413, "Request too large");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof Response) {
      await reader.cancel().catch(() => {});
      throw error;
    }
    throw fail(400, "Could not read the request body");
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
};

export const jsonFail = (
  status: number,
  message: string,
  errors: Array<{ path: string; message: string }>
): Response =>
  json({ message, errors }, { status, headers: privateNoStoreResponseHeaders });

/** The request body as a plain JSON object (not null, an array or a primitive), at most 2 MB. */
export const readJson = async <T>(request: Request): Promise<T> => {
  const bytes = await readBounded(request, 2_000_000);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw fail(400, "Invalid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw fail(400, "Body must be a JSON object");
  }
  return value as T;
};

export const readInt = (request: Request, name: string, fallback: number) => {
  const value = Number.parseInt(
    new URL(request.url).searchParams.get(name) ?? "",
    10
  );
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
