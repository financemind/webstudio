import { describe, expect, test } from "vitest";
import type { FieldDefinition } from "./types";
import {
  canEditItems,
  canEditStructure,
  canHardDelete,
  errorsByField,
  fieldLocked,
  formatDateTime,
  formFromItem,
  itemWriteFromForm,
  newField,
  bannerFrom,
  isLive,
  isoToLocalInput,
  statusLabel,
  isSafeLinkUrl,
  localInputToIso,
  slugify,
  visibleFields,
} from "./model";

const fields: FieldDefinition[] = [
  {
    id: "t",
    key: "title",
    label: "Title",
    type: "plainText",
    localized: true,
    required: true,
  },
  {
    id: "c",
    key: "category",
    label: "Category",
    type: "option",
    options: ["Press", "Report"],
  },
  { id: "x", key: "old", label: "Old", type: "plainText", archived: true },
];

describe("permits", () => {
  test("map to structure, items and hard delete", () => {
    expect(
      ["view", "edit", "build", "admin", "own"].map((p) =>
        canEditItems(p as never)
      )
    ).toEqual([false, true, true, true, true]);
    expect(
      ["view", "edit", "build", "admin", "own"].map((p) =>
        canEditStructure(p as never)
      )
    ).toEqual([false, false, true, true, true]);
    expect(
      ["build", "admin", "own"].map((p) => canHardDelete(p as never))
    ).toEqual([false, true, true]);
  });
});

describe("newField", () => {
  test("derives a unique key from the label and a fresh id", () => {
    const f = newField("plainText", "Title", fields, () => "id-1");
    expect(f).toEqual({
      id: "id-1",
      key: "title-2",
      label: "Title",
      type: "plainText",
    });
    expect(newField("richText", "Brödtext", fields, () => "id-2").key).toBe(
      "brodtext"
    );
    expect(newField("number", "Slug", fields, () => "id-3").key).toBe("slug-2");
    expect(newField("number", "123", fields, () => "id-4").key).toBe(
      "field-123"
    );
  });
  test("option fields start with one option", () => {
    expect(newField("option", "Kind", [], () => "i").options).toEqual([
      "Option 1",
    ]);
  });
});

describe("forms", () => {
  const item = {
    id: "i",
    name: "Hej",
    slug: "hej",
    localizedData: { t: "Hej" },
    sharedData: { c: "Press", x: "kept" },
  };
  test("formFromItem reads values per field from the right bag", () => {
    expect(formFromItem(item, fields)).toEqual({
      name: "Hej",
      slug: "hej",
      values: { t: "Hej", c: "Press" },
    });
  });
  test("itemWriteFromForm splits bags and keeps archived values from the base", () => {
    const write = itemWriteFromForm(
      { name: "Hej2", slug: "hej", values: { t: "Hej2", c: "Report" } },
      fields,
      item
    );
    expect(write).toEqual({
      name: "Hej2",
      localizedData: { t: "Hej2" },
      sharedData: { c: "Report", x: "kept" },
    });
  });
  test("itemWriteFromForm sends slug only when it changed, and drops empty optional values", () => {
    const write = itemWriteFromForm(
      { name: "A", slug: "new-slug", values: { t: "A", c: "" } },
      fields,
      item
    );
    expect(write.slug).toBe("new-slug");
    expect(write.sharedData).toEqual({ x: "kept" });
  });
});

describe("errorsByField", () => {
  test("maps keys and fields.<id> to field ids, keeps name/slug, collects the rest under _form", () => {
    expect(
      errorsByField(
        [
          { path: "title", message: "Required" },
          { path: "fields.c", message: "Duplicate option" },
          { path: "slug", message: "Taken" },
          { path: "_status", message: "Save as draft or publish explicitly" },
        ],
        fields
      )
    ).toEqual({
      t: "Required",
      c: "Duplicate option",
      slug: "Taken",
      _form: "Save as draft or publish explicitly",
    });
  });
});

describe("helpers", () => {
  test("visibleFields hides archived", () => {
    expect(visibleFields(fields).map((f) => f.id)).toEqual(["t", "c"]);
  });
  test("fieldLocked follows the server rules", () => {
    expect(fieldLocked(fields[0]!, true)).toEqual({
      type: true,
      localized: true,
      ref: true,
      remove: true,
    });
    expect(fieldLocked(fields[0]!, false)).toEqual({
      type: false,
      localized: false,
      ref: false,
      remove: false,
    });
  });
  test("slugify handles Swedish letters", () => {
    expect(slugify("Årsstämma Ö")).toBe("arsstamma-o");
  });
  test("datetime-local conversion round-trips", () => {
    const iso = "2030-05-06T07:08:00.000Z";
    expect(localInputToIso(isoToLocalInput(iso))).toBe(iso);
    expect(isoToLocalInput(undefined)).toBe("");
    expect(isoToLocalInput("nope")).toBe("");
    expect(localInputToIso("")).toBeUndefined();
  });
  test("isSafeLinkUrl accepts only safe targets", () => {
    for (const ok of [
      "https://a.se",
      "http://a.se",
      "mailto:a@b.se",
      "tel:+4670",
      "/om-oss",
    ]) {
      expect(isSafeLinkUrl(ok)).toBe(true);
    }
    for (const bad of [
      "javascript:alert(1)",
      "//evil.com",
      "data:text/html,x",
      "ftp://x",
    ]) {
      expect(isSafeLinkUrl(bad)).toBe(false);
    }
  });
  test("isSafeLinkUrl rejects backslash and protocol-relative forms", () => {
    expect(isSafeLinkUrl("/\\evil.com")).toBe(false);
    expect(isSafeLinkUrl("/ok/path")).toBe(true);
  });
  test("bannerFrom prefers the form error and falls back to the message", () => {
    expect(bannerFrom({ message: "m" }, { _form: "f" })).toBe("f");
    expect(bannerFrom({ message: "m" }, {})).toBe("m");
    expect(bannerFrom({ message: "m" }, { name: "x" })).toBeUndefined();
  });
  test("statusLabel and isLive use publishedStatus over the draft status", () => {
    const live = {
      id: "1",
      _status: "draft" as const,
      publishedStatus: "published" as const,
    };
    expect(statusLabel(live)).toBe("Published · unpublished changes");
    expect(isLive(live)).toBe(true);
    expect(statusLabel({ ...live, _status: "published" })).toBe("Published");
    expect(
      statusLabel({ id: "1", _status: "draft", publishedStatus: "draft" })
    ).toBe("Draft");
    expect(
      isLive({ id: "1", _status: "draft", publishedStatus: "draft" })
    ).toBe(false);
    // older responses without publishedStatus fall back to _status
    expect(statusLabel({ id: "1", _status: "published" })).toBe("Published");
    expect(isLive(undefined)).toBe(false);
  });
});

describe("formatDateTime", () => {
  test("shows an ISO time as local date and time", () => {
    expect(
      formatDateTime("2026-12-08T06:00:00.000Z", "en-US", "Europe/Stockholm")
    ).toBe("12/8/2026, 7:00:00 AM");
    expect(
      formatDateTime("2026-12-08T06:00:00.000Z", "sv-SE", "Europe/Stockholm")
    ).toBe("2026-12-08 07:00:00");
  });

  test("empty stays empty and unparseable values pass through", () => {
    expect(formatDateTime(undefined)).toBe("");
    expect(formatDateTime(null)).toBe("");
    expect(formatDateTime("")).toBe("");
    expect(formatDateTime("not a date")).toBe("not a date");
  });
});
