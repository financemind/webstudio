import type { Instance, Prop, WebstudioFragment } from "@webstudio-is/sdk";
import { camelCaseProperty } from "@webstudio-is/css-data";
import { parseTemplateCss } from "@webstudio-is/template";
import { read } from "./binding";
import { visibleFields } from "./model";
import type { FieldDefinition, Locale } from "./types";

export type ImageShape = "wide" | "square" | "portrait";

type Child = FragmentNode | { text: string } | { expression: string };
export type FragmentNode = {
  component: string;
  tag?: string;
  label?: string;
  props?: Record<string, string | boolean | { expression: string }>;
  style?: string;
  children?: Child[];
};

const BASE_BREAKPOINT = "base";

/** Plain fragment records with local ids (n0, n1, …); the runtime remaps every id on insert. */
export const buildFragment = (roots: FragmentNode[]): WebstudioFragment => {
  const fragment: WebstudioFragment = {
    children: [],
    instances: [],
    props: [],
    dataSources: [],
    resources: [],
    styleSources: [],
    styleSourceSelections: [],
    styles: [],
    breakpoints: [],
    assets: [],
  };
  let next = 0;
  const add = (node: FragmentNode): string => {
    const id = `n${next++}`;
    const instance: Instance = {
      type: "instance",
      id,
      component: node.component,
      children: [],
    };
    if (node.tag !== undefined) {
      instance.tag = node.tag;
    }
    if (node.label !== undefined) {
      instance.label = node.label;
    }
    fragment.instances.push(instance);
    for (const [name, value] of Object.entries(node.props ?? {})) {
      const base = { id: `${id}:${name}`, instanceId: id, name };
      const prop: Prop =
        typeof value === "string"
          ? { ...base, type: "string", value }
          : typeof value === "boolean"
            ? { ...base, type: "boolean", value }
            : { ...base, type: "expression", value: value.expression };
      fragment.props.push(prop);
    }
    if (node.style !== undefined) {
      const styleSourceId = `${id}:style`;
      fragment.styleSources.push({ type: "local", id: styleSourceId });
      fragment.styleSourceSelections.push({
        instanceId: id,
        values: [styleSourceId],
      });
      for (const decl of parseTemplateCss(node.style)) {
        fragment.styles.push({
          styleSourceId,
          breakpointId: BASE_BREAKPOINT,
          property: camelCaseProperty(decl.property),
          value: decl.value,
          ...(decl.state === undefined ? {} : { state: decl.state }),
        });
      }
    }
    for (const child of node.children ?? []) {
      if ("text" in child) {
        instance.children.push({ type: "text", value: child.text });
      } else if ("expression" in child) {
        instance.children.push({ type: "expression", value: child.expression });
      } else {
        instance.children.push({ type: "id", value: add(child) });
      }
    }
    return id;
  };
  for (const root of roots) {
    fragment.children.push({ type: "id", value: add(root) });
  }
  if (fragment.styles.length > 0) {
    fragment.breakpoints.push({ id: BASE_BREAKPOINT, label: "" });
  }
  return fragment;
};

const CARD_STYLE =
  "display: flex; flex-direction: column; row-gap: 8px; padding: 16px; border: 1px solid #e5e5e5; border-radius: 8px;";
const imageStyle = (shape: ImageShape) =>
  `width: 100%; height: auto; aspect-ratio: ${
    { wide: "16 / 9", square: "1 / 1", portrait: "4 / 5" }[shape]
  }; object-fit: cover; border-radius: 4px;`;
const BODY_STYLE =
  "display: flex; flex-direction: column; row-gap: 16px; max-width: 720px; margin-left: auto; margin-right: auto; padding: 32px 16px;";

// The Content Embed descendants, as in sdk-components-react content-embed.template.tsx
const CONTENT_EMBED_DESCENDANTS: Array<[string, string]> = [
  ["Paragraph", " p"],
  ["Heading 1", " h1"],
  ["Heading 2", " h2"],
  ["Heading 3", " h3"],
  ["Heading 4", " h4"],
  ["Heading 5", " h5"],
  ["Heading 6", " h6"],
  ["Bold", " :where(strong, b)"],
  ["Italic", " :where(em, i)"],
  ["Link", " a"],
  ["Image", " img"],
  ["Blockquote", " blockquote"],
  ["Code Text", " code"],
  ["List", " :where(ul, ol)"],
  ["List Item", " li"],
  ["Separator", " hr"],
  ["Table", " table"],
  ["Table Row", " tr"],
  ["Table Header Cell", " th"],
  ["Table Cell", " td"],
];

const expr = (expression: string) => ({ expression });

const fieldNode = (
  field: FieldDefinition,
  base: string,
  mode: "card" | "page",
  shape: ImageShape = "wide"
): FragmentNode | undefined => {
  const value = read(base, field.key);
  switch (field.type) {
    case "image":
      return {
        component: "Image",
        label: field.label,
        props: {
          src: expr(`${value}?.url ?? ""`),
          alt: expr(`${value}?.alt ?? ""`),
          optimize: false,
        },
        style: imageStyle(shape),
      };
    case "richText":
      return mode === "page"
        ? {
            component: "HtmlEmbed",
            label: field.label,
            props: { code: expr(`${value} ?? ""`) },
            children: CONTENT_EMBED_DESCENDANTS.map(([label, selector]) => ({
              component: "ws:descendant",
              label,
              props: { selector },
            })),
          }
        : undefined;
    case "link":
      return {
        component: "ws:element",
        tag: "a",
        label: field.label,
        props: { href: expr(`${value}?.url ?? "#"`) },
        children: [expr(`${value}?.label ?? ${value}?.url ?? ""`)],
      };
    case "reference":
      return {
        component: "ws:element",
        tag: "p",
        label: field.label,
        children: [expr(`${value}?.name ?? ""`)],
      };
    case "date":
      // The public item formats dates in Stockholm time; fall back to the raw value.
      return {
        component: "ws:element",
        tag: "p",
        label: field.label,
        children: [
          expr(
            `${read(read(base, "_formatted"), field.key)} ?? ${value} ?? ""`
          ),
        ],
      };
    case "plainText":
    case "option":
    case "number":
      return {
        component: "ws:element",
        tag: "p",
        label: field.label,
        children: [expr(`${value} ?? ""`)],
      };
    default:
      // switch and multiReference are not placed in v1
      return undefined;
  }
};

export const cardFragment = ({
  fields,
  cardFieldIds,
  linkPath,
  imageShape,
  locale,
}: {
  fields: FieldDefinition[];
  cardFieldIds: string[];
  linkPath?: string;
  imageShape?: ImageShape;
  locale?: Locale;
}) => {
  const item = "collectionItem";
  const chosen = visibleFields(fields).filter((f) =>
    cardFieldIds.includes(f.id)
  );
  const image = chosen.find((f) => f.type === "image");
  const children: FragmentNode[] = [];
  if (image !== undefined) {
    children.push(fieldNode(image, item, "card", imageShape ?? "wide")!);
  }
  children.push({
    component: "ws:element",
    tag: "h3",
    label: "Name",
    children: [expr(`${read(item, "name")} ?? ""`)],
  });
  for (const field of chosen) {
    if (field === image) {
      continue;
    }
    const node = fieldNode(field, item, "card");
    if (node !== undefined) {
      children.push(node);
    }
  }
  if (linkPath !== undefined) {
    const prefix = `${linkPath.replace(/\/+$/, "")}/`;
    children.push({
      component: "ws:element",
      tag: "a",
      label: "Link",
      props: {
        href: expr(`${JSON.stringify(prefix)} + ${read(item, "slug")}`),
      },
      children: [{ text: locale === "en" ? "Read more" : "Läs mer" }],
    });
  }
  return buildFragment([
    {
      component: "ws:element",
      tag: "article",
      label: "Card",
      style: CARD_STYLE,
      children,
    },
  ]);
};

// auto-fill columns of at least 260px; min() keeps one column from overflowing a narrow parent
const LIST_GRID_STYLE =
  "display: grid; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr)); column-gap: 24px; row-gap: 24px;";

/** The box Add list puts its Collection in, so cards sit in a responsive grid. */
export const listGridFragment = () =>
  buildFragment([
    {
      component: "ws:element",
      tag: "div",
      label: "List",
      style: LIST_GRID_STYLE,
    },
  ]);

export const templateBodyFragment = ({
  fields,
  base,
}: {
  fields: FieldDefinition[];
  base: string;
}) => {
  const children: FragmentNode[] = [
    {
      component: "ws:element",
      tag: "h1",
      label: "Name",
      children: [expr(`${read(base, "name")} ?? ""`)],
    },
  ];
  for (const field of visibleFields(fields)) {
    const node = fieldNode(field, base, "page");
    if (node !== undefined) {
      children.push(node);
    }
  }
  return buildFragment([
    {
      component: "ws:element",
      tag: "main",
      label: "Item",
      style: BODY_STYLE,
      children,
    },
  ]);
};

export const notPlacedFields = (fields: FieldDefinition[]) =>
  visibleFields(fields).filter(
    (f) => f.type === "multiReference" || f.type === "switch"
  );

export const collectionProbeFragment = buildFragment([
  { component: "ws:collection" },
]);
