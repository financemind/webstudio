import { describe, expect, test } from "vitest";
import { encodeDataVariableId, SYSTEM_VARIABLE_ID } from "@webstudio-is/sdk";
import { applyBuilderPatchTransactions } from "../state/patch";
import type { BuilderState } from "../state/builder-state";
import type { BuilderRuntimeMutation } from "./mutation";
import { executeBuilderRuntimeOperation } from "./registry";
import { state } from "./runtime.test-fixtures";

// one counter for the whole file: a second run on a state that already holds
// the first run's page must not generate the same ids again
let nextId = 0;
const createContext = () => ({ createId: () => `cms-${++nextId}` });

const thrownText = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    const details = (error as { issues?: unknown }).issues;
    return `${(error as Error).message} ${JSON.stringify(details ?? {})}`;
  }
  return "";
};

const bodyFragment = {
  children: [{ type: "id" as const, value: "main" }],
  instances: [
    {
      type: "instance" as const,
      id: "main",
      component: "ws:element",
      tag: "main",
      children: [{ type: "id" as const, value: "title" }],
    },
    {
      type: "instance" as const,
      id: "title",
      component: "ws:element",
      tag: "h1",
      children: [
        {
          type: "expression" as const,
          value: 'newsSvItem.data?.["name"] ?? ""',
        },
      ],
    },
  ],
  props: [],
  dataSources: [],
  resources: [],
  styleSources: [],
  styleSourceSelections: [],
  styles: [],
  breakpoints: [],
  assets: [],
};

const input = {
  name: "News template (sv)",
  path: "/news/:slug",
  resourceName: "newsSvItem",
  url: '"https://cms.example/api/public/p1/news/" + system.params.slug',
  searchParams: [{ name: "locale", value: "sv" }],
  title: 'newsSvItem.data?.["name"] ?? "News"',
  description: 'newsSvItem.data?.["summary"] ?? ""',
  status: "newsSvItem.ok ? 200 : 404",
  language: '"sv"',
  bodyFragment,
};

type Result = {
  pageId: string;
  rootInstanceId: string;
  resourceId: string;
  dataSourceId?: string;
};

const run = (from: BuilderState = state, value: unknown = input) =>
  executeBuilderRuntimeOperation({
    id: "system.createCmsTemplatePage",
    state: from,
    input: value,
    context: createContext(),
  }) as BuilderRuntimeMutation<Result>;

const apply = (mutation: BuilderRuntimeMutation<Result>, from = state) =>
  applyBuilderPatchTransactions(from, [
    { id: "cms-template", payload: mutation.payload },
  ]).state;

describe("system.createCmsTemplatePage", () => {
  test("creates the page, resource, body and settings in one mutation", () => {
    const pagesBefore = state.pages.pages.size;
    const mutation = run();
    expect(mutation.kind).toBe("mutation");
    expect(
      new Set(mutation.payload.map(({ namespace }) => namespace)).size
    ).toBe(mutation.payload.length);
    // dry run: the input state is untouched
    expect(state.pages.pages.size).toBe(pagesBefore);

    const next = apply(mutation);
    const { pageId, rootInstanceId, resourceId, dataSourceId } =
      mutation.result;
    const page = next.pages!.pages.get(pageId)!;
    expect(page.name).toBe("News template (sv)");
    expect(page.path).toBe("/news/:slug");
    expect(page.rootInstanceId).toBe(rootInstanceId);

    const resource = next.resources!.get(resourceId)!;
    expect(resource.name).toBe("newsSvItem");
    expect(resource.method).toBe("get");
    expect(resource.url).toContain(encodeDataVariableId(SYSTEM_VARIABLE_ID));
    expect(resource.searchParams).toEqual([{ name: "locale", value: '"sv"' }]);

    const dataSource = next.dataSources!.get(dataSourceId!)!;
    expect(dataSource).toMatchObject({
      type: "resource",
      name: "newsSvItem",
      scopeInstanceId: rootInstanceId,
      resourceId,
    });

    const encoded = encodeDataVariableId(dataSource.id);
    expect(page.title).toContain(encoded);
    expect(page.meta.description).toContain(encoded);
    expect(page.meta.status).toContain(encoded);
    expect(page.meta.language).toBe('"sv"');

    const root = next.instances!.get(rootInstanceId)!;
    expect(root.children).toHaveLength(1);
    const heading = Array.from(next.instances!.values()).find(
      (instance) =>
        instance.tag === "h1" && instance.children[0]?.type === "expression"
    )!;
    expect(heading.children[0]).toMatchObject({ type: "expression" });
    expect((heading.children[0] as { value: string }).value).toContain(encoded);
  });

  test("rejects a path that doesn't end with /:slug", () => {
    expect(thrownText(() => run(state, { ...input, path: "/news" }))).toMatch(
      /:slug/
    );
  });

  test("rejects a resource name that isn't an identifier", () => {
    expect(() => run(state, { ...input, resourceName: "news-sv" })).toThrow();
  });

  test("a taken path fails and changes nothing", () => {
    const next = apply(run());
    expect(() => run(next)).toThrow(/already in use/);
    expect(next.pages!.pages.size).toBe(state.pages.pages.size + 1);
  });

  test("a failure after page, resource and body are staged aborts the whole operation", () => {
    // the syntax error is only caught when the last stage parses page settings
    const before = structuredClone(state);
    expect(() => run(state, { ...input, status: "newsSvItem.ok ?" })).toThrow();
    // no mutation is returned and the input state is untouched
    expect(state).toEqual(before);
    // the same input with a valid status succeeds, so only the status failed
    expect(
      run(state, { ...input, status: "newsSvItem.ok ? 200 : 404" }).kind
    ).toBe("mutation");
  });
});
