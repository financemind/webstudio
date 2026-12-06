import type { ActionFunctionArgs } from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { readBounded } from "~/services/cms/cms-http.server";
import { uploadMedia } from "~/services/cms/cms-ops.server";
import {
  fail,
  methodNotAllowed,
  respond,
} from "~/services/cms/cms-respond.server";

const MAX_FILE_BYTES = 20_000_000;
const MULTIPART_OVERHEAD = 64 * 1024;
const MAX_ALT = 500;
const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["POST"]);
  }
  const { projectId, client } = await guardCms(request, "edit");
  const contentType = request.headers.get("content-type");
  if (
    contentType === null ||
    contentType.startsWith("multipart/form-data") === false
  ) {
    return fail(400, "Expected multipart form data");
  }
  const bytes = await readBounded(request, MAX_FILE_BYTES + MULTIPART_OVERHEAD);
  let form: FormData;
  try {
    form = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": contentType },
      body: bytes.buffer as ArrayBuffer,
    }).formData();
  } catch {
    return fail(400, "Invalid form data");
  }
  const file = form.get("file");
  if (file instanceof File === false) {
    return fail(400, "A file is required");
  }
  if (IMAGE_TYPES.has(file.type) === false) {
    return fail(400, "Only jpeg, png, webp, avif and gif images are allowed");
  }
  if (file.size > MAX_FILE_BYTES) {
    return fail(413, "File too large");
  }
  const altField = form.get("alt");
  const alt = typeof altField === "string" ? altField : "";
  if (alt.length > MAX_ALT) {
    return fail(400, `alt must be at most ${MAX_ALT} characters`);
  }
  return respond(await uploadMedia(client, projectId, file, alt), 201);
};
