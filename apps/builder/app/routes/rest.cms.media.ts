import type { ActionFunctionArgs } from "@remix-run/server-runtime";
import { guardCms } from "~/services/cms/cms-guard.server";
import { uploadMedia } from "~/services/cms/cms-ops.server";
import {
  fail,
  methodNotAllowed,
  respond,
} from "~/services/cms/cms-respond.server";

const MAX_BYTES = 20 * 1024 * 1024;

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method.toUpperCase() !== "POST") {
    return methodNotAllowed(["POST"]);
  }
  const { projectId, client } = await guardCms(request, "edit");
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES + 1024 * 1024) {
    return fail(413, "File too large");
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "Invalid form data");
  }
  const file = form.get("file");
  if (file instanceof File === false) {
    return fail(400, "A file is required");
  }
  if (file.size > MAX_BYTES) {
    return fail(413, "File too large");
  }
  const alt = form.get("alt");
  return respond(
    await uploadMedia(
      client,
      projectId,
      file,
      typeof alt === "string" ? alt : ""
    ),
    201
  );
};
