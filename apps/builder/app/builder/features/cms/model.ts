import type { AuthPermit } from "@webstudio-is/trpc-interface/index.server";
import {
  type CmsItem,
  type FieldDefinition,
  type FieldErrors,
  type FieldType,
  KEY_PATTERN,
  RESERVED_KEYS,
} from "./types";

export const canEditItems = (permit: AuthPermit) => permit !== "view";
export const canEditStructure = (permit: AuthPermit) =>
  permit === "build" || permit === "admin" || permit === "own";
export const canHardDelete = (permit: AuthPermit) =>
  permit === "admin" || permit === "own";

export const slugify = (input: string): string =>
  input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 48)
    .replace(/-+$/, "");

export const newField = (
  type: FieldType,
  label: string,
  existing: FieldDefinition[],
  makeId: () => string = () => crypto.randomUUID()
): FieldDefinition => {
  let base = slugify(label) || "field";
  if (!/^[a-z]/.test(base)) {
    base = `field-${base}`.slice(0, 48);
  }
  const taken = new Set(existing.map((f) => f.key));
  let key = base;
  for (
    let n = 2;
    taken.has(key) || RESERVED_KEYS.has(key) || !KEY_PATTERN.test(key);
    n++
  ) {
    key = `${base.slice(0, 44).replace(/-+$/, "")}-${n}`;
  }
  const field: FieldDefinition = {
    id: makeId(),
    key,
    label: label.trim() || "Field",
    type,
  };
  if (type === "option") {
    field.options = ["Option 1"];
  }
  return field;
};

export type ItemForm = {
  name: string;
  slug: string;
  values: Record<string, unknown>;
};

const bagOf = (item: CmsItem | undefined, field: FieldDefinition) =>
  (field.localized ? item?.localizedData : item?.sharedData) ?? {};

export const visibleFields = (fields: FieldDefinition[]) =>
  fields.filter((f) => !f.archived);

export const formFromItem = (
  item: CmsItem,
  fields: FieldDefinition[]
): ItemForm => {
  const values: Record<string, unknown> = {};
  for (const field of visibleFields(fields)) {
    const value = bagOf(item, field)[field.id];
    if (value !== undefined) {
      values[field.id] = value;
    }
  }
  return { name: item.name ?? "", slug: item.slug ?? "", values };
};

const isEmpty = (v: unknown) =>
  v === undefined ||
  v === null ||
  v === "" ||
  (Array.isArray(v) && v.length === 0);

export const itemWriteFromForm = (
  form: ItemForm,
  fields: FieldDefinition[],
  base: CmsItem | undefined
) => {
  const localizedData: Record<string, unknown> = {};
  const sharedData: Record<string, unknown> = {};
  for (const field of fields) {
    const target = field.localized ? localizedData : sharedData;
    if (field.archived) {
      const kept = bagOf(base, field)[field.id];
      if (kept !== undefined) {
        target[field.id] = kept;
      }
      continue;
    }
    const value = form.values[field.id];
    if (!isEmpty(value)) {
      target[field.id] = value;
    }
  }
  const write: {
    name: string;
    slug?: string;
    localizedData: Record<string, unknown>;
    sharedData: Record<string, unknown>;
  } = { name: form.name, localizedData, sharedData };
  if (base?.slug !== form.slug && form.slug.trim() !== "") {
    write.slug = form.slug.trim();
  }
  return write;
};

export const errorsByField = (
  errors: { path: string; message: string }[],
  fields: FieldDefinition[]
): FieldErrors => {
  const byKey = new Map(fields.map((f) => [f.key, f.id]));
  const ids = new Set(fields.map((f) => f.id));
  const out: FieldErrors = {};
  for (const { path, message } of errors) {
    const fieldPath = path.startsWith("fields.")
      ? path.slice("fields.".length)
      : undefined;
    const target =
      path === "name" || path === "slug"
        ? path
        : fieldPath !== undefined && ids.has(fieldPath)
          ? fieldPath
          : (byKey.get(path) ?? "_form");
    out[target] = out[target] ? `${out[target]}; ${message}` : message;
  }
  return out;
};

export const fieldLocked = (_field: FieldDefinition, hasItems: boolean) => ({
  type: hasItems,
  localized: hasItems,
  ref: hasItems,
  remove: hasItems,
});

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  plainText: "Plain text",
  richText: "Rich text",
  image: "Image",
  link: "Link",
  number: "Number",
  date: "Date",
  switch: "Switch",
  option: "Option",
  reference: "Reference",
  multiReference: "Multi-reference",
};

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO string to the `YYYY-MM-DDTHH:mm` value of a datetime-local input (local time). */
export const isoToLocalInput = (iso: unknown): string => {
  if (typeof iso !== "string") {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** A datetime-local value (local time) to an ISO string, or undefined when empty or invalid. */
export const localInputToIso = (value: string): string | undefined => {
  if (value === "") {
    return undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

/** An ISO time as the viewer's local date and time, e.g. "12/8/2026, 7:00:00 AM"; unparseable values come back as they are. */
export const formatDateTime = (
  iso: string | null | undefined,
  locale?: string,
  timeZone?: string
): string => {
  if (iso === null || iso === undefined || iso === "") {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(
    locale,
    timeZone === undefined ? undefined : { timeZone }
  );
};

/** Link targets the rich text editor accepts. */
export const isSafeLinkUrl = (url: string): boolean => {
  const value = url.trim();
  return (
    /^(https?:\/\/|mailto:|tel:)/i.test(value) || /^\/(?![/\\])/.test(value)
  );
};

/** The banner text for a failed request: the form-level error, or the message when no field matched. */
export const bannerFrom = (
  error: { message: string },
  mapped: FieldErrors
): string | undefined =>
  mapped._form ??
  (Object.keys(mapped).length === 0 ? error.message : undefined);

/** Sentinel the Select uses for "nothing chosen", since Radix rejects an empty-string item value. */
export const NONE_VALUE = "__none__";

/** Whether a published version of the item is live. */
export const isLive = (item: CmsItem | undefined): boolean =>
  item?.publishedStatus === "published" ||
  (item?.publishedStatus === undefined && item?._status === "published");

/** Status text for lists and the editor header. */
export const statusLabel = (item: CmsItem | undefined): string =>
  isLive(item)
    ? item?._status === "draft"
      ? "Published · unpublished changes"
      : "Published"
    : "Draft";
