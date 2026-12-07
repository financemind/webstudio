import { describe, expect, test } from "vitest";
import { webstudioFragment } from "@webstudio-is/sdk";
import { executeBuilderRuntimeOperation } from "@webstudio-is/project-build/runtime";
import {
  calendarBlock,
  calendarCollection,
  hasIrCollections,
  insiderBlock,
  irBlockComponent,
  irBlocksFor,
  ownersBlock,
  pageLocale,
  shareBlock,
  syncedFrom,
} from "./ir-blocks";
import type { CmsCollection } from "./types";
// the runtime's own test state (a page whose root is "body")
import { state } from "../../../../../../packages/project-build/src/runtime/runtime.test-fixtures";

const col = (
  slug: string,
  source?: string,
  fields: CmsCollection["fields"] = []
): CmsCollection => ({
  id: `id-${slug}`,
  name: slug,
  slug,
  fields,
  ...(source ? { source } : {}),
});
const insider = col("insider-transactions", "fi-insider");
const share = col("share", "mfn-shares");
const owners = col("largest-shareholders", "ir-owners");
const events = col("events", undefined, [
  { id: "d", key: "date", label: "Date", type: "date" },
]);
const news = col("news", undefined, [
  { id: "p", key: "published-on", label: "Published", type: "date" },
]);

const expressions = (
  fragment: ReturnType<typeof insiderBlock>["itemFragment"]
) =>
  fragment.instances.flatMap((i) =>
    i.children.flatMap((c) => (c.type === "expression" ? [c.value] : []))
  );

describe("IR blocks", () => {
  test("only projects with IR collections get blocks", () => {
    expect(hasIrCollections([news, events])).toBe(false);
    expect(
      irBlocksFor({
        collections: [news, events],
        publicUrl: "https://cms",
        projectId: "p1",
      })
    ).toEqual([]);
    const ids = irBlocksFor({
      collections: [news, events, insider, share, owners],
      publicUrl: "https://cms",
      projectId: "p1",
    }).map((b) => b.id);
    expect(ids).toEqual(["insider", "share", "owners", "calendar"]);
  });

  test("the calendar accepts collections whose source is null (as the CMS sends it)", () => {
    expect(
      calendarCollection([{ ...events, source: null }, insider])?.slug
    ).toBe("events");
  });

  test("the calendar uses an events-like dated collection, never an IR one", () => {
    expect(calendarCollection([news, events, insider])?.slug).toBe("events");
    expect(calendarCollection([news, insider])?.slug).toBe("news");
    expect(calendarCollection([insider, share])).toBeUndefined();
  });

  test("synced collections are named by source", () => {
    expect(syncedFrom(insider)).toBe("FI");
    expect(syncedFrom(share)).toBe("MFN");
    expect(syncedFrom(owners)).toBeUndefined();
    expect(irBlockComponent("insider")).toBe("velvic:ir-insider");
  });

  test("every block is a valid fragment with one wrapper root and one item root", () => {
    for (const block of [
      insiderBlock(insider, "sv"),
      shareBlock(share, "en"),
      ownersBlock(owners, "sv"),
      calendarBlock(events, "en", "https://cms.example", "p1"),
    ]) {
      expect(webstudioFragment.safeParse(block.wrapperFragment).success).toBe(
        true
      );
      expect(webstudioFragment.safeParse(block.itemFragment).success).toBe(
        true
      );
      expect(block.wrapperFragment.children).toHaveLength(1);
      expect(block.itemFragment.children).toHaveLength(1);
    }
  });

  test("insider table: header in the page language, formatted values in rows", () => {
    const sv = insiderBlock(insider, "sv");
    const texts = sv.wrapperFragment.instances.flatMap((i) =>
      i.children.flatMap((c) => (c.type === "text" ? [c.value] : []))
    );
    expect(texts).toEqual([
      "Datum",
      "Person",
      "Befattning",
      "Transaktion",
      "Antal",
      "Pris",
    ]);
    expect(expressions(sv.itemFragment)).toContain(
      '(collectionItem?.["_formatted"]?.["volume"] ?? collectionItem?.["volume"] ?? "")'
    );
    // the currency follows the price, whichever value the price comes from
    expect(expressions(sv.itemFragment)).toContain(
      '(collectionItem?.["_formatted"]?.["price"] ?? collectionItem?.["price"] ?? "") + " " + (collectionItem?.["currency"] ?? "")'
    );
    expect(sv.searchParams).toContainEqual({
      name: "sort",
      value: "-transaction-date",
    });
    expect(
      insiderBlock(insider, "en").wrapperFragment.props.find(
        (p) => p.name === "aria-label"
      )
    ).toMatchObject({ value: "Insider transactions" });
  });

  test("calendar links to the .ics of upcoming dates", () => {
    const block = calendarBlock(events, "sv", "https://cms.example/", "p1");
    const href = block.wrapperFragment.props.find((p) => p.name === "href");
    expect(href).toMatchObject({
      type: "string",
      value:
        "https://cms.example/api/public/p1/events/calendar.ics?locale=sv&where%5Bdate%5D%5Bgte%5D=today",
    });
    expect(block.searchParams).toContainEqual({
      name: "where[date][gte]",
      value: "today",
    });
  });

  test("page language comes from the setting, then an /en path", () => {
    expect(pageLocale({ meta: { language: '"en"' } })).toBe("en");
    expect(pageLocale({ path: "/en/investors" })).toBe("en");
    expect(pageLocale({ path: "/investerare" })).toBe("sv");
    expect(pageLocale(undefined)).toBe("sv");
  });

  test("system.insertCmsList accepts a block", () => {
    const block = insiderBlock(insider, "sv");
    let n = 0;
    const result = executeBuilderRuntimeOperation({
      id: "system.insertCmsList",
      state,
      context: { createId: () => `id-${++n}` },
      input: {
        parentInstanceId: "body",
        wrapperFragment: block.wrapperFragment,
        resources: [
          {
            resource: {
              name: "insiderSv",
              method: "get",
              url: '"https://cms/api/public/p1/insider-transactions"',
              searchParams: block.searchParams.map(({ name, value }) => ({
                name,
                value: { type: "literal" as const, value },
              })),
              headers: [],
            },
            dataSourceName: "insiderSv",
            exposeAsDataSource: true,
          },
        ],
        data: { type: "expression", value: "insiderSv.data?.docs ?? []" },
        itemFragment: block.itemFragment,
      },
    }) as { kind: string };
    expect(result.kind).toBe("mutation");
  });
});
