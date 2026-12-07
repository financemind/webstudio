import { atom } from "nanostores";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { findClosestInsertable } from "~/shared/instance-utils/insert";
import { $selectedPage } from "~/shared/nano-states";
import { $dataSources } from "~/shared/sync/data-stores";
import { cmsApi } from "./api";
import { dataSourceName, listUrlExpression } from "./binding";
import { collectionProbeFragment } from "./fragments";
import { type IrBlockEntry, irBlocksFor, pageLocale } from "./ir-blocks";

// The Investors group of the Components panel: loaded from the project's CMS when the panel opens.
export const $irBlocks = atom<IrBlockEntry[]>([]);
type CmsTarget = { projectId: string; publicUrl: string };
let target: CmsTarget | undefined;

/** Reads the CMS config and collections. Any failure (no CMS, no rights) just means no Investors group. */
export const loadIrBlocks = async () => {
  const config = await cmsApi.config();
  if (config.ok === false) {
    $irBlocks.set([]);
    return;
  }
  const collections = await cmsApi.listCollections();
  if (collections.ok === false) {
    $irBlocks.set([]);
    return;
  }
  target = {
    projectId: config.data.projectId,
    publicUrl: config.data.publicUrl,
  };
  $irBlocks.set(irBlocksFor({ collections: collections.data.docs, ...target }));
};

const takenNames = () =>
  Array.from($dataSources.get().values(), (dataSource) => dataSource.name);

/** Inserts a block where a component would go (the selection, else the page body), in the page's
 *  language. Returns an error message, or undefined when it worked. */
export const insertIrBlock = (entry: IrBlockEntry): string | undefined => {
  if (target === undefined) {
    return "The CMS is not loaded";
  }
  const insertable = findClosestInsertable(collectionProbeFragment);
  if (insertable === undefined) {
    return "Select where on the page the block should go";
  }
  const locale = pageLocale($selectedPage.get());
  const block = entry.build(locale);
  const name = dataSourceName(block.collection, locale, takenNames());
  const result = executeRuntimeMutation({
    id: "system.insertCmsList",
    input: {
      parentInstanceId: insertable.parentSelector[0]!,
      ...(typeof insertable.position === "number"
        ? { insertIndex: insertable.position }
        : {}),
      wrapperFragment: block.wrapperFragment,
      resources: [
        {
          resource: {
            name,
            method: "get",
            url: listUrlExpression(
              target.publicUrl,
              target.projectId,
              block.collection
            ),
            searchParams: block.searchParams.map(({ name, value }) => ({
              name,
              value: { type: "literal" as const, value },
            })),
            headers: [],
          },
          dataSourceName: name,
          exposeAsDataSource: true,
        },
      ],
      data: { type: "expression", value: `${name}.data?.docs ?? []` },
      itemFragment: block.itemFragment,
    },
  });
  return result === undefined ? "You can't change this project" : undefined;
};
