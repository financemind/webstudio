import { describe, expect, test } from "vitest";
import { isWebflowImageUrl } from "~/services/cms/webflow";
import { CsvError, MAX_CSV_ROWS, parseCsv } from "./csv";
import {
  applyPlan,
  batchRows,
  columnIndex,
  defaultLocalized,
  detectImageHosts,
  distinctValues,
  inferType,
  parseImageHosts,
  planColumns,
  planProblems,
  rowsForImport,
  type ColumnPlan,
} from "./import-model";
import type { CmsCollection } from "./types";

describe("parseCsv", () => {
  test("quotes, escaped quotes, commas, newlines, CRLF and a BOM", () => {
    const text =
      '﻿Name,Slug,Body\r\n"Hej, du","hej","<p>a ""b""</p>\nrad 2"\r\nTwo,two,\r\n';
    expect(parseCsv(text)).toEqual({
      header: ["Name", "Slug", "Body"],
      rows: [
        ["Hej, du", "hej", '<p>a "b"</p>\nrad 2'],
        ["Two", "two", ""],
      ],
    });
  });
  test("short rows are padded, blank lines dropped", () => {
    expect(parseCsv("A,B\n1\n\n2,3").rows).toEqual([
      ["1", ""],
      ["2", "3"],
    ]);
  });
  test("errors: empty, unclosed quote, too many rows", () => {
    expect(() => parseCsv("")).toThrow(CsvError);
    expect(() => parseCsv('A\n"open')).toThrow(/not closed/);
    const many = `A\n${"x\n".repeat(MAX_CSV_ROWS + 1)}`;
    expect(() => parseCsv(many)).toThrow(/rows/);
  });
});

describe("webflow hosts", () => {
  test("only https on the four CDN hosts", () => {
    expect(
      isWebflowImageUrl("https://cdn.prod.website-files.com/a/b.png")
    ).toBe(true);
    expect(isWebflowImageUrl("http://cdn.prod.website-files.com/a.png")).toBe(
      false
    );
    expect(
      isWebflowImageUrl("https://evil.com/cdn.prod.website-files.com.png")
    ).toBe(false);
    expect(isWebflowImageUrl("not a url")).toBe(false);
  });
});

describe("inferType", () => {
  test.each([
    [["<p>Hi</p>", "plain"], "richText"],
    [["https://cdn.prod.website-files.com/x/y.jpg"], "image"],
    [["https://example.com/a.webp; https://example.com/b.webp"], "image"],
    [["https://example.com/page"], "link"],
    [["https://cdn.prod.website-files.com/x/doc.pdf"], "link"],
    [["true", "false", "TRUE"], "switch"],
    [["1", "2.5", "-3"], "number"],
    [["2024-02-20", "2024-03-01T10:00:00.000Z"], "date"],
    [
      ["Tue Feb 20 2024 00:00:00 GMT+0000 (Coordinated Universal Time)"],
      "date",
    ],
    [["anna; bo", "cia"], "multiReference"],
    [["Press", "Report", "Press"], "option"],
    [["Report 2024", "Something else"], "plainText"],
    [["", "  "], "plainText"],
  ] as const)("%j is %s", (values, type) => {
    expect(inferType([...values]).type).toBe(type);
  });
  test("options are gathered and sorted", () => {
    expect(inferType(["b", "a", "b"]).options).toEqual(["a", "b"]);
  });
});

const collection: CmsCollection = {
  id: "c1",
  name: "News",
  slug: "news",
  fields: [{ id: "t", key: "summary", label: "Summary", type: "plainText" }],
};
const table = parseCsv(
  [
    "Name,Slug,Collection ID,Item ID,Summary,Category,Cover,Published On",
    "First,first,c,i1,Short,Press,https://cdn.prod.website-files.com/a.png,x",
    "Second,,c,i2,,Report,,x",
    ",nameless,c,i3,,Press,,x",
  ].join("\n")
);

describe("mapping", () => {
  test("system columns ignored, existing fields matched, new fields inferred", () => {
    const plans = planColumns(table, collection);
    expect(plans.map((p) => [p.column, p.action])).toEqual([
      ["Summary", "existing"],
      ["Category", "new"],
      ["Cover", "new"],
    ]);
    expect(plans[1]).toMatchObject({
      type: "option",
      options: ["Press", "Report"],
      localized: false,
    });
    expect(plans[2]).toMatchObject({ type: "image", localized: false });
    expect(plans[0]).toMatchObject({ sample: "Short" });
  });

  test("applyPlan adds fields and maps columns to field ids", () => {
    let n = 0;
    const { fields, fieldIdByIndex } = applyPlan(
      planColumns(table, collection),
      collection.fields,
      () => `new-${++n}`
    );
    expect(fields.map((f) => [f.key, f.type])).toEqual([
      ["summary", "plainText"],
      ["category", "option"],
      ["cover", "image"],
    ]);
    expect(fields[1]!.options).toEqual(["Press", "Report"]);
    expect(fields[2]!.localized).toBeFalsy();
    expect(Object.fromEntries(fieldIdByIndex)).toEqual({
      4: "t",
      5: "new-1",
      6: "new-2",
    });
  });

  test("only text fields default to localized", () => {
    expect(defaultLocalized("plainText")).toBe(true);
    expect(defaultLocalized("richText")).toBe(true);
    expect(defaultLocalized("image")).toBe(false);
    expect(defaultLocalized("link")).toBe(false);
    expect(defaultLocalized("number")).toBe(false);
    const t = parseCsv("Name,Body,Link\nA,<p>x</p>,https://example.com/a");
    const plans = planColumns(t, collection);
    expect(plans[0]).toMatchObject({ type: "richText", localized: true });
    expect(plans[1]).toMatchObject({ type: "link", localized: false });
  });

  test("problems: reference without target, a field mapped twice", () => {
    const plans: ColumnPlan[] = [
      {
        index: 1,
        column: "A",
        sample: "",
        action: "new",
        type: "reference",
        localized: false,
      },
      { index: 2, column: "B", sample: "", action: "existing", fieldId: "t" },
      { index: 3, column: "C", sample: "", action: "existing", fieldId: "t" },
    ];
    expect(planProblems(plans)).toEqual([
      'Choose the collection that "A" refers to.',
      '"C" maps to a field that another column already uses.',
    ]);
  });

  test("rows: slug from Slug or Name, empty values left out, nameless rows skipped", () => {
    const { fieldIdByIndex } = applyPlan(
      planColumns(table, collection),
      collection.fields,
      () => "id"
    );
    const { rows, skipped } = rowsForImport(table, fieldIdByIndex);
    expect(rows.map((r) => r.slug)).toEqual(["first", "second"]);
    expect(rows[1]!.values).toEqual({ id: "Report" });
    expect(skipped).toEqual([4]);
  });

  test("distinct values", () => {
    expect(distinctValues(table, 5)).toEqual(["Press", "Report"]);
  });

  test("batches by row count and size", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      name: `n${i}`,
      slug: `s${i}`,
      values: {},
    }));
    expect(batchRows(rows).map((b) => b.length)).toEqual([25, 5]);
    expect(batchRows(rows, 10).map((b) => b.length)).toEqual([10, 10, 10]);
    const big = [
      { name: "a", slug: "a", values: { x: "y".repeat(100) } },
      { name: "b", slug: "b", values: { x: "y".repeat(100) } },
    ];
    expect(batchRows(big, 25, 150).map((b) => b.length)).toEqual([1, 1]);
  });

  test("batches are sized in UTF-8 bytes, not characters", () => {
    const row = { name: "a", slug: "a", values: { x: "å".repeat(100) } };
    const chars = JSON.stringify(row).length;
    const bytes = new TextEncoder().encode(JSON.stringify(row)).length;
    expect(bytes).toBeGreaterThan(chars);
    // Two rows fit by character count but not by bytes.
    const rows = [row, { ...row, slug: "b" }];
    expect(batchRows(rows, 25, chars * 2).map((b) => b.length)).toEqual([1, 1]);
    expect(batchRows(rows, 25, bytes * 2).map((b) => b.length)).toEqual([2]);
  });
});

describe("header case and whitespace", () => {
  test("columnIndex matches trimmed, case-insensitively", () => {
    const t = parseCsv(" name ,SLUG,Summary");
    expect(columnIndex(t, "Name")).toBe(0);
    expect(columnIndex(t, "Slug")).toBe(1);
    expect(columnIndex(t, "Missing")).toBe(-1);
  });
  test("name, SLUG and Summary are system or existing columns regardless of case", () => {
    const t = parseCsv("name,SLUG,Summary\nFirst,first,Short");
    const plans = planColumns(t, collection);
    expect(plans.map((p) => [p.column, p.action])).toEqual([
      ["Summary", "existing"],
    ]);
  });
  test("rows take name and slug from case-insensitive headers", () => {
    const t = parseCsv("name,SLUG,Summary\nFirst,first-one,Short\n,,x");
    const { rows, skipped } = rowsForImport(t, new Map([[2, "id"]]));
    expect(rows).toEqual([
      { name: "First", slug: "first-one", values: { id: "Short" } },
    ]);
    expect(skipped).toEqual([3]);
  });
});

describe("skipped row numbers", () => {
  test("quoted newlines do not shift spreadsheet row numbers", () => {
    const t = parseCsv('Name,Body\n"a\nb",x\n,y');
    expect(rowsForImport(t, new Map()).skipped).toEqual([3]);
  });
});

describe("unique slugs and reference-aware batches", () => {
  test("repeated slugs get -2, -3", () => {
    const t = parseCsv("Name\nHej\nHej\nHej");
    expect(rowsForImport(t, new Map()).rows.map((r) => r.slug)).toEqual([
      "hej",
      "hej-2",
      "hej-3",
    ]);
  });
  test("suffix respects the 48-char limit and avoids existing slugs", () => {
    const long = "a".repeat(60);
    const t = parseCsv(
      `Name,Slug\nx,${long}\ny,${long}\nz,${"a".repeat(48)}-2`
    );
    const slugs = rowsForImport(t, new Map()).rows.map((r) => r.slug);
    expect(slugs[0]).toBe("a".repeat(48));
    expect(slugs[1]).toBe(`${"a".repeat(46)}-2`);
    expect(slugs[1]!.length).toBeLessThanOrEqual(48);
    expect(new Set(slugs).size).toBe(3);
  });
  test("batches split before reference tokens exceed the limit", () => {
    const rows = [1, 2, 3].map((i) => ({
      name: `n${i}`,
      slug: `s${i}`,
      values: { ref: "a;b;c", other: "x;y;z;w" },
    }));
    const refs = new Set(["ref"]);
    expect(
      batchRows(rows, 25, 1_800_000, refs, 7).map((b) => b.length)
    ).toEqual([2, 1]);
    expect(batchRows(rows, 25, 1_800_000, refs).map((b) => b.length)).toEqual([
      3,
    ]);
  });
});

describe("image hosts", () => {
  const table = {
    header: ["Name", "Photo", "Link"],
    rows: [
      [
        "A",
        "https://www.senzime.com/a.jpg; https://x.se/b.jpg",
        "https://l.se/p",
      ],
      ["B", "https://cdn.prod.website-files.com/c.png", "https://m.se/p"],
      ["C", "https://www.senzime.com/d.jpg", ""],
    ],
  };
  const plans: ColumnPlan[] = [
    {
      index: 1,
      column: "Photo",
      sample: "",
      action: "new",
      type: "image",
      localized: false,
    },
    {
      index: 2,
      column: "Link",
      sample: "",
      action: "new",
      type: "link",
      localized: false,
    },
  ];
  test("detectImageHosts uses first URL of image columns, skips Webflow", () => {
    expect(detectImageHosts(table, plans, [])).toEqual(["www.senzime.com"]);
  });
  test("detectImageHosts ignores http URLs", () => {
    const httpTable = {
      header: ["Name", "Photo"],
      rows: [
        ["A", "http://insecure.example.se/a.jpg"],
        ["B", "https://secure.example.se/b.jpg"],
      ],
    };
    const photo: ColumnPlan[] = [
      {
        index: 1,
        column: "Photo",
        sample: "",
        action: "new",
        type: "image",
      } as never,
    ];
    expect(detectImageHosts(httpTable, photo, [])).toEqual([
      "secure.example.se",
    ]);
  });
  test("detectImageHosts reads existing image fields", () => {
    const existing: ColumnPlan[] = [
      {
        index: 1,
        column: "Photo",
        sample: "",
        action: "existing",
        fieldId: "f1",
      },
    ];
    const fields = [{ id: "f1", type: "image" }] as never;
    expect(detectImageHosts(table, existing, fields)).toEqual([
      "www.senzime.com",
    ]);
  });
  test("parseImageHosts", () => {
    expect(parseImageHosts("www.senzime.com, media.example.se")).toEqual({
      ok: true,
      hosts: ["www.senzime.com", "media.example.se"],
    });
    expect(parseImageHosts("")).toEqual({ ok: true, hosts: [] });
    expect(parseImageHosts("localhost")).toEqual({
      ok: false,
      message: "Invalid image host: localhost",
    });
    const six = parseImageHosts("a.se b.se c.se d.se e.se f.se");
    expect(six.ok === false && six.message).toContain("at most 5");
  });
});
