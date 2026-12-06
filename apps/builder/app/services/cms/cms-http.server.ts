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

export const readJson = async <T>(request: Request): Promise<T> => {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 2_000_000) {
    throw fail(413, "Request too large");
  }
  try {
    return (await request.json()) as T;
  } catch {
    throw fail(400, "Invalid JSON");
  }
};

export const readInt = (request: Request, name: string, fallback: number) => {
  const value = Number.parseInt(
    new URL(request.url).searchParams.get(name) ?? "",
    10
  );
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
