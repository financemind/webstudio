import {
  MAX_IMAGE_HOSTS,
  WEBFLOW_IMAGE_HOSTS,
  isValidImageHost,
} from "~/services/cms/webflow";
import type { CsvTable } from "./csv";
import { newField, slugify, visibleFields } from "./model";
import {
  LOCALIZABLE,
  type CmsCollection,
  type FieldDefinition,
  type FieldType,
} from "./types";

const SYSTEM_COLUMN_NAMES = [
  "Name",
  "Slug",
  "Collection ID",
  "Locale ID",
  "Item ID",
  "Created On",
  "Updated On",
  "Published On",
  "Archived",
  "Draft",
];
export const WEBFLOW_SYSTEM_COLUMNS: ReadonlySet<string> = new Set(
  SYSTEM_COLUMN_NAMES
);
// Header matching is case-insensitive and ignores surrounding spaces.
const normalizeHeader = (name: string) => name.trim().toLowerCase();
const SYSTEM_COLUMNS_LOWER: ReadonlySet<string> = new Set(
  SYSTEM_COLUMN_NAMES.map(normalizeHeader)
);

export const columnIndex = (table: CsvTable, name: string): number =>
  table.header.findIndex((h) => normalizeHeader(h) === normalizeHeader(name));

export type ColumnPlan = { index: number; column: string; sample: string } & (
  | { action: "skip" }
  | { action: "existing"; fieldId: string }
  | {
      action: "new";
      type: FieldType;
      localized: boolean;
      options?: string[];
      refCollectionId?: string;
    }
);

const HTML = /<\/?[a-z][^>]*>/i;
const URL_RE = /^https?:\/\/\S+$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|avif|gif)(\?|#|$)/i;
const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
// Webflow exports dates like "Tue Feb 20 2024 00:00:00 GMT+0000 (Coordinated Universal Time)"
const WEBFLOW_DATE =
  /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4} \d{2}:\d{2}:\d{2} GMT/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

const isDate = (v: string) =>
  (ISO_DATE.test(v) || WEBFLOW_DATE.test(v)) && !Number.isNaN(Date.parse(v));

export const inferType = (
  values: string[]
): { type: FieldType; options?: string[] } => {
  const filled = values.map((v) => v.trim()).filter((v) => v !== "");
  if (filled.length === 0) {
    return { type: "plainText" };
  }
  const firsts = filled.map((v) => v.split(";")[0]!.trim());
  if (filled.some((v) => HTML.test(v))) {
    return { type: "richText" };
  }
  // Webflow CDN also serves PDFs, so the host alone never makes an image.
  if (firsts.every((v) => URL_RE.test(v) && IMAGE_EXT.test(v))) {
    return { type: "image" };
  }
  if (filled.every((v) => URL_RE.test(v))) {
    return { type: "link" };
  }
  if (filled.every((v) => /^(true|false)$/i.test(v))) {
    return { type: "switch" };
  }
  if (filled.every((v) => NUMBER_RE.test(v))) {
    return { type: "number" };
  }
  if (filled.every(isDate)) {
    return { type: "date" };
  }
  if (
    filled.some((v) => v.includes(";")) &&
    filled.every((v) => v.split(";").every((s) => SLUG_RE.test(s.trim())))
  ) {
    return { type: "multiReference" };
  }
  const distinct = [...new Set(filled)];
  if (
    distinct.length <= 20 &&
    distinct.length < filled.length &&
    distinct.every((v) => v.length <= 40)
  ) {
    return {
      type: "option",
      options: distinct.sort((a, b) => a.localeCompare(b)),
    };
  }
  return { type: "plainText" };
};

export const distinctValues = (table: CsvTable, index: number, max = 50) =>
  [
    ...new Set(
      table.rows.map((r) => (r[index] ?? "").trim()).filter((v) => v !== "")
    ),
  ]
    .sort((a, b) => a.localeCompare(b))
    .slice(0, max);

// Spec: "Localized defaults to on for text types". Images and links stay shared,
// because the CMS refuses to change localization once items exist.
export const defaultLocalized = (type: FieldType): boolean =>
  type === "plainText" || type === "richText";

export const planColumns = (
  table: CsvTable,
  collection: CmsCollection
): ColumnPlan[] => {
  const fields = visibleFields(collection.fields);
  const plans: ColumnPlan[] = [];
  table.header.forEach((column, index) => {
    if (
      SYSTEM_COLUMNS_LOWER.has(normalizeHeader(column)) ||
      column.trim() === ""
    ) {
      return;
    }
    const values = table.rows.map((r) => r[index] ?? "");
    const sample = values.find((v) => v.trim() !== "")?.slice(0, 80) ?? "";
    const match = fields.find(
      (f) =>
        f.label.toLowerCase() === column.toLowerCase() ||
        f.key === slugify(column)
    );
    if (match !== undefined) {
      plans.push({
        index,
        column,
        sample,
        action: "existing",
        fieldId: match.id,
      });
      return;
    }
    const { type, options } = inferType(values);
    plans.push({
      index,
      column,
      sample,
      action: "new",
      type,
      localized: defaultLocalized(type),
      ...(options === undefined ? {} : { options }),
    });
  });
  return plans;
};

export const planProblems = (plans: ColumnPlan[]): string[] => {
  const problems: string[] = [];
  const used = new Set<string>();
  for (const plan of plans) {
    if (
      plan.action === "new" &&
      (plan.type === "reference" || plan.type === "multiReference") &&
      plan.refCollectionId === undefined
    ) {
      problems.push(`Choose the collection that "${plan.column}" refers to.`);
    }
    if (plan.action === "existing") {
      if (used.has(plan.fieldId)) {
        problems.push(
          `"${plan.column}" maps to a field that another column already uses.`
        );
      }
      used.add(plan.fieldId);
    }
  }
  return problems;
};

export const applyPlan = (
  plans: ColumnPlan[],
  fields: FieldDefinition[],
  makeId?: () => string
) => {
  const next = [...fields];
  const fieldIdByIndex = new Map<number, string>();
  for (const plan of plans) {
    if (plan.action === "skip") {
      continue;
    }
    if (plan.action === "existing") {
      fieldIdByIndex.set(plan.index, plan.fieldId);
      continue;
    }
    const field = newField(plan.type, plan.column, next, makeId);
    if (plan.localized && LOCALIZABLE.has(plan.type)) {
      field.localized = true;
    }
    if (plan.type === "option") {
      field.options =
        plan.options !== undefined && plan.options.length > 0
          ? plan.options
          : ["Option 1"];
    }
    if (plan.refCollectionId !== undefined) {
      field.refCollectionId = plan.refCollectionId;
    }
    next.push(field);
    fieldIdByIndex.set(plan.index, field.id);
  }
  return { fields: next, fieldIdByIndex };
};

export type ImportRow = {
  name: string;
  slug: string;
  values: Record<string, string>;
};

export const rowsForImport = (
  table: CsvTable,
  fieldIdByIndex: Map<number, string>
) => {
  const nameIndex = columnIndex(table, "Name");
  const slugIndex = columnIndex(table, "Slug");
  const rows: ImportRow[] = [];
  const skipped: number[] = [];
  const used = new Set<string>();
  const unique = (base: string) => {
    let slug = base;
    for (let n = 2; used.has(slug); n++) {
      slug = `${base.slice(0, 48 - `-${n}`.length).replace(/-+$/, "")}-${n}`;
    }
    used.add(slug);
    return slug;
  };
  table.rows.forEach((r, i) => {
    const name = (r[nameIndex] ?? "").trim();
    const baseSlug = slugify(
      (slugIndex >= 0 ? (r[slugIndex] ?? "") : "") || name
    );
    if (name === "" || baseSlug === "") {
      // Spreadsheet row number: the header is row 1, so data row i is i + 2.
      // Quoted values may span lines, so this is not a file line number.
      skipped.push(i + 2);
      return;
    }
    const values: Record<string, string> = {};
    for (const [index, fieldId] of fieldIdByIndex) {
      const value = r[index] ?? "";
      if (value.trim() !== "") {
        values[fieldId] = value;
      }
    }
    rows.push({ name: name.slice(0, 500), slug: unique(baseSlug), values });
  });
  return { rows, skipped };
};

export const referenceTokens = (value: string | undefined) =>
  value === undefined || value.trim() === "" ? 0 : value.split(";").length;

const encoder = new TextEncoder();

// The server caps the request body in bytes, so size by UTF-8 bytes, not characters.
export const batchRows = (
  rows: ImportRow[],
  maxRows = 25,
  maxBytes = 1_800_000,
  refFieldIds: ReadonlySet<string> = new Set(),
  maxRefTokens = 2000
): ImportRow[][] => {
  const batches: ImportRow[][] = [];
  let current: ImportRow[] = [];
  let bytes = 0;
  let tokens = 0;
  for (const row of rows) {
    const size = encoder.encode(JSON.stringify(row)).length;
    let rowTokens = 0;
    for (const id of refFieldIds) {
      rowTokens += referenceTokens(row.values[id]);
    }
    if (
      current.length > 0 &&
      (current.length >= maxRows ||
        bytes + size > maxBytes ||
        tokens + rowTokens > maxRefTokens)
    ) {
      batches.push(current);
      current = [];
      bytes = 0;
      tokens = 0;
    }
    current.push(row);
    bytes += size;
    tokens += rowTokens;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
};

export const detectImageHosts = (
  table: CsvTable,
  plans: ColumnPlan[],
  fields: FieldDefinition[]
): string[] => {
  const hosts: string[] = [];
  for (const plan of plans) {
    const isImage =
      plan.action === "new"
        ? plan.type === "image"
        : plan.action === "existing" &&
          fields.find((f) => f.id === plan.fieldId)?.type === "image";
    if (!isImage) continue;
    for (const row of table.rows) {
      const first = (row[plan.index] ?? "").split(";")[0]!.trim();
      let host: string;
      try {
        const url = new URL(first);
        if (url.protocol !== "https:") continue;
        host = url.hostname.toLowerCase();
      } catch {
        continue;
      }
      if (
        !WEBFLOW_IMAGE_HOSTS.has(host) &&
        isValidImageHost(host) &&
        !hosts.includes(host)
      ) {
        hosts.push(host);
      }
    }
  }
  return hosts.slice(0, MAX_IMAGE_HOSTS);
};

export const parseImageHosts = (
  text: string
): { ok: true; hosts: string[] } | { ok: false; message: string } => {
  const hosts = [
    ...new Set(
      text
        .split(/[\s,]+/)
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h !== "")
    ),
  ];
  if (hosts.length > MAX_IMAGE_HOSTS) {
    return {
      ok: false,
      message: `List at most ${MAX_IMAGE_HOSTS} image hosts`,
    };
  }
  const bad = hosts.find((h) => !isValidImageHost(h));
  if (bad !== undefined) {
    return { ok: false, message: `Invalid image host: ${bad}` };
  }
  return { ok: true, hosts };
};
