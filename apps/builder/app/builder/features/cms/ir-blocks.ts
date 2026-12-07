import type { WebstudioFragment } from "@webstudio-is/sdk";
import { publicListUrl, read } from "./binding";
import { buildFragment, type FragmentNode } from "./fragments";
import type { CmsCollection, Locale } from "./types";

// The Investors blocks in the Components panel. Each one is a wrapper, a CMS resource and a Collection,
// inserted in one step through the internal `system.insertCmsList` (the same path as Add list). The result
// is ordinary elements bound to CMS data: restyle or remove any part like other content.
// Collections come from velvic-cms `src/ir/collections.ts` (sources and field keys are fixed there).

export type IrBlockId = "insider" | "share" | "owners" | "calendar";
export const IR_BLOCK_PREFIX = "velvic:ir-";
export const irBlockComponent = (id: IrBlockId) => `${IR_BLOCK_PREFIX}${id}`;

export const IR_SOURCES = ["fi-insider", "mfn-shares", "ir-owners"] as const;
export const SYNCED_SOURCES: ReadonlySet<string> = new Set([
  "fi-insider",
  "mfn-shares",
]);

/** "FI" or "MFN" for a collection the IR jobs fill, otherwise undefined. */
export const syncedFrom = (collection: CmsCollection | undefined) =>
  collection?.source === "fi-insider"
    ? "FI"
    : collection?.source === "mfn-shares"
      ? "MFN"
      : undefined;

export const hasIrCollections = (collections: CmsCollection[]) =>
  collections.some((c) =>
    (IR_SOURCES as readonly string[]).includes(c.source ?? "")
  );

const bySource = (collections: CmsCollection[], source: string) =>
  collections.find((c) => c.source === source && c.archived !== true);

/** The events collection for the calendar block: a dated collection named like events, else any dated one
 *  that isn't an IR collection. */
export const calendarCollection = (collections: CmsCollection[]) => {
  const dated = collections.filter(
    (c) =>
      c.archived !== true &&
      !c.source && // the CMS sends null for collections without a source
      c.fields.some((f) => f.type === "date" && f.archived !== true)
  );
  return (
    dated.find((c) => /event|calendar|kalender|händelse/i.test(c.slug)) ??
    dated[0]
  );
};

const L = (locale: Locale, sv: string, en: string) =>
  locale === "en" ? en : sv;
const expr = (expression: string) => ({ expression });
const item = "collectionItem";
/** The CMS's per-locale formatted value (dates, numbers), falling back to the raw value. */
const shown = (key: string) =>
  `(${read(read(item, "_formatted"), key)} ?? ${read(item, key)} ?? "")`;

const TABLE_STYLE = "display: block; overflow-x: auto; width: 100%;";
// minmax(0, …) keeps columns fixed; break-word wraps only a word too long for its column (e.g. FI's longest role names)
const gridColumns = (columns: string) =>
  columns
    .split(" ")
    .map((fr) => `minmax(0, ${fr})`)
    .join(" ");
const rowStyle = (columns: string) =>
  `display: grid; grid-template-columns: ${gridColumns(columns)}; column-gap: 16px; overflow-wrap: break-word; min-width: 760px; padding-top: 10px; padding-bottom: 10px; border-bottom: 1px solid #e5e5e5;`;
const HEAD_STYLE = "font-weight: 600;";

const cell = (label: string, content: FragmentNode["children"]) => ({
  component: "ws:element",
  tag: "div",
  label,
  props: { role: "cell" },
  children: content,
});

const headerRow = (columns: string, labels: string[]): FragmentNode => ({
  component: "ws:element",
  tag: "div",
  label: "Header row",
  props: { role: "row" },
  style: `${rowStyle(columns)} ${HEAD_STYLE}`,
  children: labels.map((text) => ({
    component: "ws:element",
    tag: "div",
    label: text,
    props: { role: "columnheader" },
    children: [{ text }],
  })),
});

export type IrBlock = {
  collection: CmsCollection;
  wrapperFragment: WebstudioFragment;
  itemFragment: WebstudioFragment;
  searchParams: Array<{ name: string; value: string }>;
};

// the date column fits "September 30," on one line at the minimum table width
const INSIDER_COLUMNS = "1.2fr 1.4fr 1.4fr 1fr 1fr 1fr";
const OWNERS_COLUMNS = "2fr 1fr 1fr 1fr";

export const insiderBlock = (
  collection: CmsCollection,
  locale: Locale
): IrBlock => ({
  collection,
  wrapperFragment: buildFragment([
    {
      component: "ws:element",
      tag: "div",
      label: "Insider transactions",
      props: {
        role: "table",
        "aria-label": L(locale, "Insynshandel", "Insider transactions"),
      },
      style: TABLE_STYLE,
      children: [
        headerRow(INSIDER_COLUMNS, [
          L(locale, "Datum", "Date"),
          L(locale, "Person", "Person"),
          L(locale, "Befattning", "Position"),
          L(locale, "Transaktion", "Transaction"),
          L(locale, "Antal", "Volume"),
          L(locale, "Pris", "Price"),
        ]),
      ],
    },
  ]),
  itemFragment: buildFragment([
    {
      component: "ws:element",
      tag: "div",
      label: "Row",
      props: { role: "row" },
      style: rowStyle(INSIDER_COLUMNS),
      children: [
        cell("Date", [expr(shown("transaction-date"))]),
        cell("Person", [expr(`${read(item, "person")} ?? ""`)]),
        cell("Position", [expr(`${read(item, "role")} ?? ""`)]),
        cell("Transaction", [expr(`${read(item, "nature")} ?? ""`)]),
        cell("Volume", [expr(shown("volume"))]),
        cell("Price", [
          expr(`${shown("price")} + " " + (${read(item, "currency")} ?? "")`),
        ]),
      ],
    },
  ]),
  searchParams: [
    { name: "locale", value: locale },
    { name: "limit", value: "50" },
    { name: "sort", value: "-transaction-date" },
  ],
});

export const shareBlock = (
  collection: CmsCollection,
  locale: Locale
): IrBlock => {
  const pair = (key: string, sv: string, en: string, value = shown(key)) => [
    {
      component: "ws:element",
      tag: "dt",
      label: en,
      style: "font-weight: 600;",
      children: [{ text: L(locale, sv, en) }],
    },
    {
      component: "ws:element",
      tag: "dd",
      label: `${en} value`,
      style: "margin-left: 0;",
      children: [expr(value)],
    },
  ];
  return {
    collection,
    wrapperFragment: buildFragment([
      {
        component: "ws:element",
        tag: "div",
        label: "Share facts",
      },
    ]),
    itemFragment: buildFragment([
      {
        component: "ws:element",
        tag: "dl",
        label: "Facts",
        style:
          "display: grid; grid-template-columns: max-content 1fr; column-gap: 24px; row-gap: 8px; margin-top: 0; margin-bottom: 0;",
        children: [
          ...pair("total-shares", "Antal aktier", "Shares"),
          ...pair("total-votes", "Antal röster", "Votes"),
          ...pair("share-capital", "Aktiekapital (SEK)", "Share capital (SEK)"),
          ...pair("isin", "ISIN", "ISIN", `${read(item, "isin")} ?? ""`),
          ...pair(
            "ticker",
            "Kortnamn",
            "Ticker",
            `${read(item, "ticker")} ?? ""`
          ),
          ...pair("as-of", "Per", "As of"),
        ],
      },
    ]),
    searchParams: [
      { name: "locale", value: locale },
      { name: "limit", value: "1" },
    ],
  };
};

export const ownersBlock = (
  collection: CmsCollection,
  locale: Locale
): IrBlock => ({
  collection,
  wrapperFragment: buildFragment([
    {
      component: "ws:element",
      tag: "div",
      label: "Largest shareholders",
      props: {
        role: "table",
        "aria-label": L(locale, "Största aktieägare", "Largest shareholders"),
      },
      style: TABLE_STYLE,
      children: [
        headerRow(OWNERS_COLUMNS, [
          L(locale, "Aktieägare", "Shareholder"),
          L(locale, "Antal aktier", "Shares"),
          L(locale, "Kapital (%)", "Capital (%)"),
          L(locale, "Röster (%)", "Votes (%)"),
        ]),
      ],
    },
  ]),
  itemFragment: buildFragment([
    {
      component: "ws:element",
      tag: "div",
      label: "Row",
      props: { role: "row" },
      style: rowStyle(OWNERS_COLUMNS),
      children: [
        cell("Shareholder", [expr(`${read(item, "name")} ?? ""`)]),
        cell("Shares", [expr(shown("shares"))]),
        cell("Capital", [expr(shown("capital-pct"))]),
        cell("Votes", [expr(shown("votes-pct"))]),
      ],
    },
  ]),
  searchParams: [
    { name: "locale", value: locale },
    { name: "limit", value: "20" },
    { name: "sort", value: "rank" },
  ],
});

export const calendarBlock = (
  collection: CmsCollection,
  locale: Locale,
  publicUrl: string,
  projectId: string
): IrBlock => {
  const dateKey =
    collection.fields.find((f) => f.type === "date" && f.archived !== true)
      ?.key ?? "date";
  const ics = `${publicListUrl(publicUrl, projectId, collection)}/calendar.ics?${new URLSearchParams(
    { locale, [`where[${dateKey}][gte]`]: "today" }
  )}`;
  return {
    collection,
    wrapperFragment: buildFragment([
      {
        component: "ws:element",
        tag: "div",
        label: "Financial calendar",
        style: "display: flex; flex-direction: column; row-gap: 12px;",
        children: [
          {
            component: "ws:element",
            tag: "a",
            label: "Add to calendar",
            props: { href: ics },
            children: [
              { text: L(locale, "Lägg till i kalendern", "Add to calendar") },
            ],
          },
        ],
      },
    ]),
    itemFragment: buildFragment([
      {
        component: "ws:element",
        tag: "div",
        label: "Event",
        style:
          "display: grid; grid-template-columns: minmax(140px, max-content) 1fr; column-gap: 24px; padding-top: 10px; padding-bottom: 10px; border-bottom: 1px solid #e5e5e5;",
        children: [
          {
            component: "ws:element",
            tag: "div",
            label: "Date",
            style: "font-weight: 600;",
            children: [expr(shown(dateKey))],
          },
          {
            component: "ws:element",
            tag: "div",
            label: "Name",
            children: [expr(`${read(item, "name")} ?? ""`)],
          },
        ],
      },
    ]),
    searchParams: [
      { name: "locale", value: locale },
      { name: "limit", value: "20" },
      { name: "sort", value: dateKey },
      { name: `where[${dateKey}][gte]`, value: "today" },
    ],
  };
};

export type IrBlockEntry = {
  id: IrBlockId;
  label: string;
  description: string;
  build: (locale: Locale) => IrBlock;
};

/** The blocks this project can use, given its CMS collections. Empty when it has no IR collections. */
export const irBlocksFor = ({
  collections,
  publicUrl,
  projectId,
}: {
  collections: CmsCollection[];
  publicUrl: string;
  projectId: string;
}): IrBlockEntry[] => {
  if (hasIrCollections(collections) === false) {
    return [];
  }
  const entries: IrBlockEntry[] = [];
  const insider = bySource(collections, "fi-insider");
  if (insider) {
    entries.push({
      id: "insider",
      label: "Insider transactions",
      description: "Table of insider transactions, synced daily from FI",
      build: (locale) => insiderBlock(insider, locale),
    });
  }
  const share = bySource(collections, "mfn-shares");
  if (share) {
    entries.push({
      id: "share",
      label: "Share facts",
      description:
        "Shares, votes, share capital, ISIN and ticker, synced from MFN",
      build: (locale) => shareBlock(share, locale),
    });
  }
  const owners = bySource(collections, "ir-owners");
  if (owners) {
    entries.push({
      id: "owners",
      label: "Largest shareholders",
      description: "Table of the largest shareholders from the CMS",
      build: (locale) => ownersBlock(owners, locale),
    });
  }
  const events = calendarCollection(collections);
  if (events) {
    entries.push({
      id: "calendar",
      label: "Financial calendar",
      description: `Upcoming dates from ${events.name}, with an "Add to calendar" link`,
      build: (locale) => calendarBlock(events, locale, publicUrl, projectId),
    });
  }
  return entries;
};

/** The language of a page: its language setting, else an /en path, else Swedish. */
export const pageLocale = (page?: {
  path?: string;
  meta?: { language?: string };
}): Locale =>
  /\ben\b/i.test(page?.meta?.language ?? "") ||
  page?.path === "/en" ||
  page?.path?.startsWith("/en/") === true
    ? "en"
    : "sv";
