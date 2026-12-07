import { visibleFields } from "./model";
import type {
  CmsCollection,
  FieldDefinition,
  FieldType,
  Locale,
} from "./types";

/** An expression reading one key of `base`. Bracket access, because field keys may contain dashes. */
export const read = (base: string, key: string) =>
  `${base}?.[${JSON.stringify(key)}]`;

/** Field types a list card can show (rich text belongs on the template page). */
export const CARD_TYPES: ReadonlySet<FieldType> = new Set<FieldType>([
  "image",
  "plainText",
  "date",
  "option",
  "number",
  "link",
  "reference",
]);

export const defaultCardFields = (fields: FieldDefinition[]): string[] => {
  const visible = visibleFields(fields);
  const first = (type: FieldType) => visible.find((f) => f.type === type)?.id;
  return [first("image"), first("date"), first("plainText")].filter(
    (id): id is string => id !== undefined
  );
};

export const listPathDefault = (collection: CmsCollection, locale: Locale) =>
  locale === "en" ? `/en/${collection.slug}` : `/${collection.slug}`;

export const templatePathDefault = (
  collection: CmsCollection,
  locale: Locale
) => `${listPathDefault(collection, locale)}/:slug`;

export const templatePageName = (collection: CmsCollection, locale: Locale) =>
  `${collection.name} template (${locale})`;

export const isTemplatePath = (path: string) =>
  path.startsWith("/") && path.endsWith("/:slug") && path.length > 6;

export const dataSourceName = (
  collection: CmsCollection,
  locale: Locale,
  taken: Iterable<string>,
  suffix = ""
) => {
  const camel = collection.slug
    .split("-")
    .filter(Boolean)
    .map((word, index) =>
      index === 0 ? word : word[0]!.toUpperCase() + word.slice(1)
    )
    .join("")
    .replace(/[^A-Za-z0-9_]/g, "");
  const start = /^[a-z]/.test(camel)
    ? camel
    : `cms${camel[0]?.toUpperCase() ?? ""}${camel.slice(1)}`;
  const base = `${start}${locale === "en" ? "En" : "Sv"}${suffix}`;
  const used = new Set(taken);
  let name = base;
  for (let n = 2; used.has(name); n++) {
    name = `${base}${n}`;
  }
  return name;
};

export const publicListUrl = (
  publicUrl: string,
  projectId: string,
  collection: CmsCollection
) =>
  `${publicUrl.replace(/\/+$/, "")}/api/public/${encodeURIComponent(
    projectId
  )}/${encodeURIComponent(collection.slug)}`;

export const listUrlExpression = (
  publicUrl: string,
  projectId: string,
  collection: CmsCollection
) => JSON.stringify(publicListUrl(publicUrl, projectId, collection));

export const itemUrlExpression = (
  publicUrl: string,
  projectId: string,
  collection: CmsCollection
) =>
  `${JSON.stringify(
    `${publicListUrl(publicUrl, projectId, collection)}/`
  )} + system.params.slug`;

export const sortOptions = (fields: FieldDefinition[]) => {
  const visible = visibleFields(fields);
  return [
    ...visible
      .filter((f) => f.type === "date")
      .flatMap((f) => [
        { value: `-${f.key}`, label: `${f.label}, newest first` },
        { value: f.key, label: `${f.label}, oldest first` },
      ]),
    ...visible
      .filter((f) => f.type === "number")
      .flatMap((f) => [
        { value: `-${f.key}`, label: `${f.label}, high to low` },
        { value: f.key, label: `${f.label}, low to high` },
      ]),
    { value: "-createdAt", label: "Recently added" },
    { value: "createdAt", label: "First added" },
  ];
};

/** A list filter: equality on one field and/or a lower bound on one date field. */
export type ListFilter = {
  equals?: { key: string; value: string };
  upcoming?: string;
};

/** Field types a filter can compare for equality. */
export const FILTER_EQUALS_TYPES: ReadonlySet<FieldType> = new Set<FieldType>([
  "option",
  "switch",
]);

export const filterValues = (field: FieldDefinition): string[] =>
  field.type === "switch" ? ["true", "false"] : (field.options ?? []);

export const filterSearchParams = (filter: ListFilter) => [
  ...(filter.equals
    ? [{ name: `where[${filter.equals.key}]`, value: filter.equals.value }]
    : []),
  ...(filter.upcoming
    ? [{ name: `where[${filter.upcoming}][gte]`, value: "today" }]
    : []),
];

export const clampLimit = (value: number) =>
  Math.min(Math.max(Math.floor(value) || 12, 1), 100);

export const listSearchParams = (
  locale: Locale,
  limit: number,
  sort: string
) => [
  { name: "locale", value: locale },
  { name: "limit", value: String(limit) },
  { name: "sort", value: sort },
];

export const descriptionExpression = (
  fields: FieldDefinition[],
  base: string
) => {
  const field = visibleFields(fields).find((f) => f.type === "plainText");
  return field === undefined ? undefined : `${read(base, field.key)} ?? ""`;
};
