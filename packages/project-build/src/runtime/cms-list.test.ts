import { describe, expect, test } from "vitest";
import { collectionComponent } from "@webstudio-is/sdk";
import { applyBuilderPatchTransactions } from "../state/patch";
import type { BuilderState } from "../state/builder-state";
import type { BuilderRuntimeMutation } from "./mutation";
import { executeBuilderRuntimeOperation } from "./registry";
import { state } from "./runtime.test-fixtures";

let nextId = 0;
const createContext = () => ({ createId: () => `cms-list-${++nextId}` });

const emptyFragment = {
  props: [],
  dataSources: [],
  resources: [],
  styleSources: [],
  styleSourceSelections: [],
  styles: [],
  breakpoints: [],
  assets: [],
};

const wrapperFragment = {
  ...emptyFragment,
  children: [{ type: "id" as const, value: "grid" }],
  instances: [
    {
      type: "instance" as const,
      id: "grid",
      component: "ws:element",
      tag: "div",
      label: "List",
      children: [],
    },
  ],
  styleSources: [{ type: "local" as const, id: "grid:style" }],
  styleSourceSelections: [{ instanceId: "grid", values: ["grid:style"] }],
  styles: [
    {
      styleSourceId: "grid:style",
      breakpointId: "base",
      property: "display" as const,
      value: { type: "keyword" as const, value: "grid" },
    },
  ],
  breakpoints: [{ id: "base", label: "" }],
};

const card = (id: string) => ({
  type: "instance" as const,
  id,
  component: "ws:element",
  tag: "article",
  children: [
    {
      type: "expression" as const,
      value: 'collectionItem?.["name"] ?? ""',
    },
  ],
});

const input = {
  parentInstanceId: "body",
  insertIndex: 0,
  wrapperFragment,
  resources: [
    {
      resource: {
        name: "newsSv",
        method: "get" as const,
        url: '"https://cms.example/api/public/p1/news"',
        searchParams: [
          { name: "locale", value: { type: "literal" as const, value: "sv" } },
        ],
        headers: [],
      },
      dataSourceName: "newsSv",
      exposeAsDataSource: true,
    },
  ],
  data: { type: "expression" as const, value: "newsSv.data?.docs ?? []" },
  itemFragment: {
    ...emptyFragment,
    children: [{ type: "id" as const, value: "card" }],
    instances: [card("card")],
  },
};

type Result = {
  wrapperInstanceId: string;
  resources: Array<{ resourceId: string; dataSourceId?: string }>;
  instanceIds: string[];
};

const run = (from: BuilderState = state, value: unknown = input) =>
  executeBuilderRuntimeOperation({
    id: "system.insertCmsList",
    state: from,
    input: value,
    context: createContext(),
  }) as BuilderRuntimeMutation<Result>;

const apply = (mutation: BuilderRuntimeMutation<Result>) =>
  applyBuilderPatchTransactions(state, [
    { id: "cms-list", payload: mutation.payload },
  ]).state;

describe("system.insertCmsList", () => {
  test("puts the Collection inside the wrapper, in one mutation", () => {
    const bodyBefore = structuredClone(state.instances!.get("body"));
    const mutation = run();
    expect(mutation.kind).toBe("mutation");
    expect(
      new Set(mutation.payload.map(({ namespace }) => namespace)).size
    ).toBe(mutation.payload.length);
    // dry run: the input state is untouched
    expect(state.instances!.get("body")).toEqual(bodyBefore);

    const next = apply(mutation);
    const { wrapperInstanceId, resources } = mutation.result;

    const body = next.instances!.get("body")!;
    expect(body.children[0]).toEqual({ type: "id", value: wrapperInstanceId });
    expect(body.children).toHaveLength(bodyBefore!.children.length + 1);

    const wrapper = next.instances!.get(wrapperInstanceId)!;
    expect(wrapper).toMatchObject({ tag: "div", label: "List" });
    expect(wrapper.children).toHaveLength(1);
    const list = next.instances!.get(wrapper.children[0]!.value as string)!;
    expect(list.component).toBe(collectionComponent);

    // the wrapper keeps its grid style
    const selection = next.styleSourceSelections!.get(wrapperInstanceId)!;
    const gridStyle = Array.from(next.styles!.values()).find(
      (style) =>
        selection.values.includes(style.styleSourceId) &&
        style.property === "display"
    );
    expect(gridStyle?.value).toEqual({ type: "keyword", value: "grid" });

    // the resource is scoped to the wrapper, so the Collection can read it
    const dataSource = next.dataSources!.get(resources[0]!.dataSourceId!)!;
    expect(dataSource).toMatchObject({
      type: "resource",
      name: "newsSv",
      scopeInstanceId: wrapperInstanceId,
    });
  });

  test("rejects a wrapper with more than one root and changes nothing", () => {
    const before = structuredClone(state);
    const twoRoots = {
      ...wrapperFragment,
      children: [
        { type: "id" as const, value: "grid" },
        { type: "id" as const, value: "grid" },
      ],
    };
    expect(() => run(state, { ...input, wrapperFragment: twoRoots })).toThrow(
      /exactly one root/
    );
    expect(state).toEqual(before);
  });

  test("a bad item fragment after the wrapper is staged aborts the whole operation", () => {
    const before = structuredClone(state);
    const twoCards = {
      ...emptyFragment,
      children: [
        { type: "id" as const, value: "a" },
        { type: "id" as const, value: "b" },
      ],
      instances: [card("a"), card("b")],
    };
    expect(() => run(state, { ...input, itemFragment: twoCards })).toThrow(
      /exactly one root/
    );
    expect(state).toEqual(before);
  });
});
