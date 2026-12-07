import { describe, expect, test } from "vitest";
import { webstudioFragment } from "@webstudio-is/sdk";
import { parseTemplateCss } from "@webstudio-is/template";
import {
  buildFragment,
  cardFragment,
  collectionProbeFragment,
  listGridFragment,
  notPlacedFields,
  templateBodyFragment,
} from "./fragments";
import type { FieldDefinition } from "./types";

const fields: FieldDefinition[] = [
  { id: "f1", key: "summary", label: "Summary", type: "plainText" },
  { id: "f2", key: "body", label: "Body", type: "richText" },
  { id: "f3", key: "cover", label: "Cover", type: "image" },
  { id: "f4", key: "published-on", label: "Published on", type: "date" },
  { id: "f5", key: "site", label: "Site", type: "link" },
  { id: "f6", key: "author", label: "Author", type: "reference" },
  { id: "f7", key: "tags", label: "Tags", type: "multiReference" },
  { id: "f8", key: "featured", label: "Featured", type: "switch" },
  { id: "f9", key: "gone", label: "Gone", type: "plainText", archived: true },
];

const expressions = (fragment: ReturnType<typeof buildFragment>) => [
  ...fragment.instances.flatMap((i) =>
    i.children.flatMap((c) => (c.type === "expression" ? [c.value] : []))
  ),
  ...fragment.props.flatMap((p) => (p.type === "expression" ? [p.value] : [])),
];

describe("buildFragment", () => {
  test("ids, children, props and local styles", () => {
    const fragment = buildFragment([
      {
        component: "ws:element",
        tag: "div",
        style: "display: flex; row-gap: 8px;",
        children: [
          { text: "Hi" },
          { expression: "x" },
          {
            component: "ws:element",
            tag: "a",
            props: { href: { expression: '"/a"' }, title: "t", hidden: false },
          },
        ],
      },
    ]);
    expect(fragment.children).toEqual([{ type: "id", value: "n0" }]);
    expect(fragment.instances[0]).toMatchObject({
      id: "n0",
      component: "ws:element",
      tag: "div",
      children: [
        { type: "text", value: "Hi" },
        { type: "expression", value: "x" },
        { type: "id", value: "n1" },
      ],
    });
    expect(fragment.props).toEqual([
      {
        id: "n1:href",
        instanceId: "n1",
        name: "href",
        type: "expression",
        value: '"/a"',
      },
      {
        id: "n1:title",
        instanceId: "n1",
        name: "title",
        type: "string",
        value: "t",
      },
      {
        id: "n1:hidden",
        instanceId: "n1",
        name: "hidden",
        type: "boolean",
        value: false,
      },
    ]);
    expect(fragment.breakpoints).toEqual([{ id: "base", label: "" }]);
    expect(fragment.styleSourceSelections).toEqual([
      { instanceId: "n0", values: ["n0:style"] },
    ]);
    expect(fragment.styles.map((s) => s.property)).toEqual(
      expect.arrayContaining(["display", "rowGap"])
    );
    expect(webstudioFragment.safeParse(fragment).success).toBe(true);
  });
});

describe("cardFragment", () => {
  test("one article root: image first, name, chosen fields, link", () => {
    const fragment = cardFragment({
      fields,
      cardFieldIds: ["f4", "f3", "f1"],
      linkPath: "/news/",
    });
    expect(webstudioFragment.safeParse(fragment).success).toBe(true);
    expect(fragment.children).toHaveLength(1);
    const root = fragment.instances.find(
      (i) => i.id === fragment.children[0]!.value
    )!;
    expect(root.tag).toBe("article");
    const tags = root.children.map((c) =>
      fragment.instances.find((i) => i.id === c.value)?.component === "Image"
        ? "Image"
        : fragment.instances.find((i) => i.id === c.value)?.tag
    );
    expect(tags).toEqual(["Image", "h3", "p", "p", "a"]);
    expect(expressions(fragment)).toEqual(
      expect.arrayContaining([
        'collectionItem?.["name"] ?? ""',
        'collectionItem?.["_formatted"]?.["published-on"] ?? collectionItem?.["published-on"] ?? ""',
        'collectionItem?.["cover"]?.url ?? ""',
        '"/news/" + collectionItem?.["slug"]',
      ])
    );
    const optimize = fragment.props.find((p) => p.name === "optimize");
    expect(optimize).toMatchObject({ type: "boolean", value: false });
    expect(fragment.styles.length).toBeGreaterThan(0);
  });

  test("image is 16 / 9 by default and follows the image shape", () => {
    const aspectRatio = (imageShape?: "wide" | "square" | "portrait") => {
      const fragment = cardFragment({
        fields,
        cardFieldIds: ["f3"],
        imageShape,
      });
      const image = fragment.instances.find((i) => i.component === "Image")!;
      const selection = fragment.styleSourceSelections.find(
        (s) => s.instanceId === image.id
      )!;
      return fragment.styles.find(
        (s) =>
          s.styleSourceId === selection.values[0] &&
          s.property === "aspectRatio"
      )?.value;
    };
    expect(aspectRatio()).toEqual(
      parseTemplateCss("aspect-ratio: 16 / 9")[0]!.value
    );
    expect(aspectRatio("square")).toEqual(
      parseTemplateCss("aspect-ratio: 1 / 1")[0]!.value
    );
    expect(aspectRatio("portrait")).toEqual(
      parseTemplateCss("aspect-ratio: 4 / 5")[0]!.value
    );
  });

  test("link text follows the locale, Swedish by default", () => {
    const linkText = (locale?: "sv" | "en") => {
      const fragment = cardFragment({
        fields,
        cardFieldIds: [],
        linkPath: "/news/",
        locale,
      });
      const link = fragment.instances.find((i) => i.tag === "a")!;
      return link.children.find((c) => c.type === "text")?.value;
    };
    expect(linkText("sv")).toBe("Läs mer");
    expect(linkText()).toBe("Läs mer");
    expect(linkText("en")).toBe("Read more");
  });

  test("no link when the link is off", () => {
    const fragment = cardFragment({ fields, cardFieldIds: [] });
    expect(fragment.instances.some((i) => i.tag === "a")).toBe(false);
    expect(fragment.instances.some((i) => i.tag === "h3")).toBe(true);
  });
});

describe("listGridFragment", () => {
  test("one grid box with responsive columns", () => {
    const fragment = listGridFragment();
    expect(webstudioFragment.safeParse(fragment).success).toBe(true);
    expect(fragment.children).toHaveLength(1);
    expect(fragment.instances).toEqual([
      expect.objectContaining({ tag: "div", label: "List", children: [] }),
    ]);
    const style = Object.fromEntries(
      fragment.styles.map((decl) => [decl.property, decl.value])
    );
    expect(style.display).toEqual({ type: "keyword", value: "grid" });
    expect(JSON.stringify(style.gridTemplateColumns)).toContain("auto-fill");
    expect(JSON.stringify(style.gridTemplateColumns)).toContain("260px");
    expect(style.columnGap).toMatchObject({ value: 24, unit: "px" });
    expect(style.rowGap).toMatchObject({ value: 24, unit: "px" });
  });
});

describe("templateBodyFragment", () => {
  test("main with h1 and every placeable field in order", () => {
    const fragment = templateBodyFragment({ fields, base: "newsSvItem.data" });
    expect(webstudioFragment.safeParse(fragment).success).toBe(true);
    const root = fragment.instances.find(
      (i) => i.id === fragment.children[0]!.value
    )!;
    expect(root.tag).toBe("main");
    const kinds = root.children.map((c) => {
      const i = fragment.instances.find((x) => x.id === c.value)!;
      return i.component === "ws:element" ? i.tag : i.component;
    });
    expect(kinds).toEqual(["h1", "p", "HtmlEmbed", "Image", "p", "a", "p"]);
    const embed = fragment.instances.find((i) => i.component === "HtmlEmbed")!;
    expect(embed.children).toHaveLength(20);
    expect(
      fragment.props.find((p) => p.instanceId === embed.id && p.name === "code")
    ).toMatchObject({
      type: "expression",
      value: 'newsSvItem.data?.["body"] ?? ""',
    });
    expect(expressions(fragment)).toEqual(
      expect.arrayContaining([
        'newsSvItem.data?.["_formatted"]?.["published-on"] ?? newsSvItem.data?.["published-on"] ?? ""',
        'newsSvItem.data?.["author"]?.name ?? ""',
        'newsSvItem.data?.["site"]?.url ?? "#"',
      ])
    );
  });

  test("not placed: switch and multi-reference", () => {
    expect(notPlacedFields(fields).map((f) => f.key)).toEqual([
      "tags",
      "featured",
    ]);
  });

  test("probe is a lone collection", () => {
    expect(collectionProbeFragment.instances).toEqual([
      expect.objectContaining({ component: "ws:collection" }),
    ]);
  });
});
