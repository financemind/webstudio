// Mirror of financemind/velvic-cms src/cms/fieldTypes.ts. Keep the two in sync.
export const FIELD_TYPES = [
  "plainText",
  "richText",
  "image",
  "link",
  "number",
  "date",
  "switch",
  "option",
  "reference",
  "multiReference",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type Locale = "sv" | "en";

export type FieldDefinition = {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  localized?: boolean;
  helpText?: string;
  options?: string[];
  refCollectionId?: string;
  archived?: boolean;
};

export type CmsCollection = {
  id: string;
  name: string;
  slug: string;
  itemNameSingular?: string;
  fields: FieldDefinition[];
  archived?: boolean;
  // set by velvic-cms for collections the IR services fill: fi-insider, mfn-shares, ir-owners
  source?: string | null;
};

export type CmsItem = {
  id: string;
  name?: string;
  slug?: string;
  _status?: "draft" | "published";
  // whether a published version is live (a draft read hides this in _status)
  publishedStatus?: "draft" | "published";
  updatedAt?: string;
  localizedData?: Record<string, unknown>;
  sharedData?: Record<string, unknown>;
};

export type FieldErrors = Record<string, string>;

export const LOCALIZABLE: ReadonlySet<FieldType> = new Set<FieldType>([
  "plainText",
  "richText",
  "link",
  "image",
]);
export const KEY_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;
export const RESERVED_KEYS: ReadonlySet<string> = new Set([
  "id",
  "name",
  "slug",
  "status",
  "created-at",
  "updated-at",
  "published-at",
]);
