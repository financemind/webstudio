import { describe, expect, test } from "vitest";
import {
  clampLimit,
  dataSourceName,
  defaultCardFields,
  descriptionExpression,
  isTemplatePath,
  itemUrlExpression,
  listPathDefault,
  listSearchParams,
  listUrlExpression,
  read,
  sortOptions,
  templatePageName,
  templatePathDefault,
} from "./binding";
import type { CmsCollection, FieldDefinition } from "./types";

const fields: FieldDefinition[] = [
  { id: "f1", key: "summary", label: "Summary", type: "plainText" },
  { id: "f2", key: "body", label: "Body", type: "richText" },
  { id: "f3", key: "cover", label: "Cover", type: "image" },
  { id: "f4", key: "published-on", label: "Published on", type: "date" },
  { id: "f5", key: "price", label: "Price", type: "number" },
  { id: "f6", key: "old", label: "Old", type: "plainText", archived: true },
];
const news: CmsCollection = { id: "c1", name: "News", slug: "news", fields };

describe("binding helpers", () => {
  test("read uses bracket access so dashed keys work", () => {
    expect(read("collectionItem", "published-on")).toBe(
      'collectionItem?.["published-on"]'
    );
  });

  test("default card fields: first image, date and plain text", () => {
    expect(defaultCardFields(fields)).toEqual(["f3", "f4", "f1"]);
    expect(defaultCardFields([])).toEqual([]);
  });

  test("paths and names per locale", () => {
    expect(listPathDefault(news, "sv")).toBe("/news");
    expect(listPathDefault(news, "en")).toBe("/en/news");
    expect(templatePathDefault(news, "sv")).toBe("/news/:slug");
    expect(templatePathDefault(news, "en")).toBe("/en/news/:slug");
    expect(templatePageName(news, "en")).toBe("News template (en)");
    expect(isTemplatePath("/news/:slug")).toBe(true);
    expect(isTemplatePath("/news")).toBe(false);
    expect(isTemplatePath("news/:slug")).toBe(false);
  });

  test("data source names are camel case, per locale, and unique", () => {
    const blog: CmsCollection = { ...news, slug: "blog-posts" };
    expect(dataSourceName(blog, "sv", [])).toBe("blogPostsSv");
    expect(dataSourceName(blog, "en", [], "Item")).toBe("blogPostsEnItem");
    expect(dataSourceName(blog, "sv", ["blogPostsSv"])).toBe("blogPostsSv2");
    expect(dataSourceName({ ...news, slug: "2024-report" }, "sv", [])).toBe(
      "cms2024ReportSv"
    );
  });

  test("public urls and expressions", () => {
    expect(listUrlExpression("https://cms.x/", "p 1", news)).toBe(
      '"https://cms.x/api/public/p%201/news"'
    );
    expect(itemUrlExpression("https://cms.x", "p1", news)).toBe(
      '"https://cms.x/api/public/p1/news/" + system.params.slug'
    );
  });

  test("sort options, limit and search params", () => {
    expect(sortOptions(fields).map((o) => o.value)).toEqual([
      "-createdAt",
      "createdAt",
      "-published-on",
      "published-on",
      "-price",
      "price",
    ]);
    expect(clampLimit(0)).toBe(12);
    expect(clampLimit(Number.NaN)).toBe(12);
    expect(clampLimit(500)).toBe(100);
    expect(clampLimit(7.8)).toBe(7);
    expect(listSearchParams("en", 12, "-createdAt")).toEqual([
      { name: "locale", value: "en" },
      { name: "limit", value: "12" },
      { name: "sort", value: "-createdAt" },
    ]);
  });

  test("description reads the first plain text field", () => {
    expect(descriptionExpression(fields, "newsSvItem.data")).toBe(
      'newsSvItem.data?.["summary"] ?? ""'
    );
    expect(descriptionExpression([], "x.data")).toBeUndefined();
  });
});
