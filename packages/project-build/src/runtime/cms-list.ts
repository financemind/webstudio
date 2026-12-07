import { z } from "zod";
import type { BuilderState } from "../state/builder-state";
import * as collection from "./collection";
import * as components from "./components";
import type { BuilderRuntimeContext } from "./context";
import { throwBuilderRuntimeError } from "./errors";
import { insertIndexInput } from "./instances";
import { createRuntimeMutationAccumulator } from "./mutation";
import * as runtimeUi from "./runtime-ui";

export const cmsListInput = z
  .object({
    parentInstanceId: z.string(),
    insertIndex: insertIndexInput.optional(),
    wrapperFragment: components.insertFragmentInput.shape.fragment.describe(
      "One root element that holds the Collection, e.g. a grid box."
    ),
    resources: runtimeUi.integrateRuntimeUiInput.shape.resources,
    data: collection.insertCollectionInput.shape.data,
    itemFragment: collection.insertCollectionInput.shape.itemFragment,
  })
  .describe(
    "Add a CMS list: a wrapper element, its GET resource and a Collection of cards inside the wrapper, in one transaction."
  );

export const insertCmsList = (
  state: BuilderState,
  input: z.infer<typeof cmsListInput>,
  context: BuilderRuntimeContext
) => {
  if (input.wrapperFragment.children.length !== 1) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "The list wrapper fragment must have exactly one root element"
    );
  }
  const accumulator = createRuntimeMutationAccumulator(state);

  const wrapper = accumulator.stage(
    components.insertFragment(
      accumulator.state,
      {
        parentInstanceId: input.parentInstanceId,
        fragment: input.wrapperFragment,
        ...(input.insertIndex === undefined
          ? {}
          : { insertIndex: input.insertIndex }),
      },
      context
    )
  );
  const wrapperInstanceId = wrapper.rootInstanceIds[0];
  if (wrapperInstanceId === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "The list wrapper was not inserted"
    );
  }

  const list = accumulator.stage(
    runtimeUi.integrateRuntimeUi(
      accumulator.state,
      runtimeUi.integrateRuntimeUiInput.parse({
        parentInstanceId: wrapperInstanceId,
        resources: input.resources,
        structure: {
          type: "collection",
          data: input.data,
          itemFragment: input.itemFragment,
        },
      }),
      context
    )
  );

  return accumulator.complete({
    wrapperInstanceId,
    resources: list.created.resources,
    instanceIds: [...wrapper.instanceIds, ...list.created.instanceIds],
    warnings: list.warnings,
  });
};
