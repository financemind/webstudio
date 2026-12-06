import { z } from "zod";
import type { BuilderState } from "../state/builder-state";
import * as components from "./components";
import type { BuilderRuntimeContext } from "./context";
import * as data from "./data";
import { createRuntimeMutationAccumulator } from "./mutation";
import * as pages from "./pages";

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const cmsTemplatePageInput = z
  .object({
    name: z.string().min(1),
    path: z
      .string()
      .regex(
        /^\/.*\/:slug$/,
        'The path must start with "/" and end with "/:slug"'
      ),
    resourceName: z
      .string()
      .regex(
        identifier,
        "Use letters, digits and underscores, starting with a letter"
      ),
    url: z.string().min(1).describe("Resource url expression."),
    searchParams: z
      .array(z.object({ name: z.string().min(1), value: z.string() }))
      .default([])
      .describe("Fixed search params, stored as literals."),
    title: z.string().min(1).describe("Page title expression."),
    description: z.string().optional().describe("Page description expression."),
    status: z.string().min(1).describe("Page status expression."),
    language: z.string().min(1).describe("Page language expression."),
    bodyFragment: components.insertFragmentInput.shape.fragment,
  })
  .describe(
    "Create a CMS item template page: the page, a page-scoped GET resource, the body fragment and the page settings, in one transaction."
  );

export const createCmsTemplatePage = (
  state: BuilderState,
  input: z.infer<typeof cmsTemplatePageInput>,
  context: BuilderRuntimeContext
) => {
  const accumulator = createRuntimeMutationAccumulator(state);

  const { pageId, rootInstanceId } = accumulator.stage(
    pages.createPage(
      accumulator.state,
      pages.pageCreateInput.parse({ name: input.name, path: input.path }),
      context
    )
  );

  const resource = accumulator.stage(
    data.createResource(
      accumulator.state,
      data.resourceCreateInput.parse({
        resource: {
          name: input.resourceName,
          method: "get",
          url: input.url,
          searchParams: input.searchParams.map(({ name, value }) => ({
            name,
            value: { type: "literal", value },
          })),
          headers: [],
        },
        scopeInstanceId: rootInstanceId,
        dataSourceName: input.resourceName,
        exposeAsDataSource: true,
      }),
      context
    )
  );

  const body = accumulator.stage(
    components.insertFragment(
      accumulator.state,
      { parentInstanceId: rootInstanceId, fragment: input.bodyFragment },
      context
    )
  );

  accumulator.stage(
    pages.updatePage(
      accumulator.state,
      pages.pageUpdateInput.parse({
        pageId,
        values: {
          title: input.title,
          meta: {
            ...(input.description === undefined
              ? {}
              : { description: input.description }),
            status: input.status,
            language: input.language,
          },
        },
      })
    )
  );

  return accumulator.complete({
    pageId,
    rootInstanceId,
    resourceId: resource.resourceId,
    dataSourceId: resource.dataSourceId,
    instanceIds: body.instanceIds,
    warnings: resource.warnings,
  });
};
