import { useCallback, useEffect, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Button,
  Flex,
  PanelTitle,
  ScrollArea,
  Separator,
  Text,
} from "@webstudio-is/design-system";
import { $authPermit } from "~/shared/nano-states/misc";
import { cmsApi, type ApiError } from "./api";
import { CollectionSettings } from "./collection-settings";
import { ItemEditor } from "./item-editor";
import { AddListView, TemplatePageView } from "./bind-views";
import { ImportView } from "./import-view";
import { ItemsView } from "./items-view";
import { canEditItems, canEditStructure } from "./model";
import { syncedFrom } from "./ir-blocks";
import type { CmsCollection, Locale } from "./types";

type View =
  | { view: "collections" }
  | { view: "items"; collectionId: string }
  | { view: "item"; collectionId: string; itemId?: string }
  | { view: "addList"; collectionId: string }
  | { view: "templatePage"; collectionId: string }
  | { view: "import"; collectionId: string }
  | { view: "settings"; collectionId?: string };

type Load =
  | { state: "loading" }
  | { state: "error"; error: ApiError }
  | { state: "ready"; collections: CmsCollection[] };

export const CmsPanel = (_props: { onClose: () => void }) => {
  const permit = useStore($authPermit);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [view, setView] = useState<View>({ view: "collections" });
  const [locale, setLocale] = useState<Locale>("sv");
  const [refreshKey, setRefreshKey] = useState(0);
  const [publicUrl, setPublicUrl] = useState<string>();
  const [projectId, setProjectId] = useState<string>();

  const refresh = useCallback(async () => {
    const config = await cmsApi.config();
    if (config.ok === false) {
      setLoad({ state: "error", error: config.error });
      return;
    }
    setPublicUrl(config.data.publicUrl);
    setProjectId(config.data.projectId);
    const result = await cmsApi.listCollections();
    setLoad(
      result.ok
        ? { state: "ready", collections: result.data.docs }
        : { state: "error", error: result.error }
    );
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const title = <PanelTitle>CMS</PanelTitle>;

  if (load.state === "loading") {
    return (
      <div data-floating-panel-container>
        {title}
        <Separator />
        <Text color="subtle" css={{ padding: 12 }}>
          Loading…
        </Text>
      </div>
    );
  }
  if (load.state === "error") {
    return (
      <div data-floating-panel-container>
        {title}
        <Separator />
        <Flex direction="column" gap="2" css={{ padding: 12 }}>
          <Text>
            {load.error.status === 404
              ? "CMS is not configured for this builder."
              : load.error.message}
          </Text>
          {load.error.status !== 404 && (
            <Button type="button" onClick={refresh}>
              Retry
            </Button>
          )}
        </Flex>
      </div>
    );
  }

  const { collections } = load;
  const collectionOf = (id: string | undefined) =>
    collections.find((c) => c.id === id);
  const toCollections = () => setView({ view: "collections" });
  const current =
    "collectionId" in view ? collectionOf(view.collectionId) : undefined;

  let body;
  if (view.view === "items" && current) {
    body = (
      <ItemsView
        collection={current}
        locale={locale}
        onLocaleChange={setLocale}
        canEdit={canEditItems(permit) && syncedFrom(current) === undefined}
        canStructure={canEditStructure(permit)}
        syncedFrom={syncedFrom(current)}
        refreshKey={refreshKey}
        onBack={toCollections}
        onOpen={(itemId) =>
          setView({ view: "item", collectionId: current.id, itemId })
        }
        onNew={() => setView({ view: "item", collectionId: current.id })}
        onSettings={() =>
          setView({ view: "settings", collectionId: current.id })
        }
        onAddList={
          projectId && publicUrl
            ? () => setView({ view: "addList", collectionId: current.id })
            : undefined
        }
        onTemplatePage={
          projectId && publicUrl
            ? () => setView({ view: "templatePage", collectionId: current.id })
            : undefined
        }
      />
    );
  } else if (view.view === "item" && current) {
    const backToItems = () => {
      setRefreshKey((k) => k + 1);
      setView({ view: "items", collectionId: current.id });
    };
    body = (
      <ItemEditor
        key={`${view.itemId ?? "new"}`}
        collection={current}
        itemId={view.itemId}
        locale={locale}
        onLocaleChange={setLocale}
        permit={syncedFrom(current) === undefined ? permit : "view"}
        collections={collections}
        publicUrl={publicUrl}
        onSaved={(itemId) =>
          setView({ view: "item", collectionId: current.id, itemId })
        }
        onDeleted={backToItems}
        onClose={backToItems}
      />
    );
  } else if (
    (view.view === "addList" || view.view === "templatePage") &&
    current &&
    canEditStructure(permit) &&
    projectId &&
    publicUrl
  ) {
    const BindView = view.view === "addList" ? AddListView : TemplatePageView;
    body = (
      <BindView
        collection={current}
        projectId={projectId}
        publicUrl={publicUrl}
        onClose={() => setView({ view: "items", collectionId: current.id })}
      />
    );
  } else if (view.view === "import" && current && canEditStructure(permit)) {
    body = (
      <ImportView
        collection={current}
        collections={collections}
        onDone={async () => {
          await refresh();
          setRefreshKey((k) => k + 1);
          setView({ view: "items", collectionId: current.id });
        }}
        onClose={async () => {
          await refresh();
          setView({ view: "settings", collectionId: current.id });
        }}
      />
    );
  } else if (
    view.view === "settings" &&
    canEditStructure(permit) &&
    syncedFrom(current) === undefined
  ) {
    body = (
      <CollectionSettings
        collection={current}
        collections={collections}
        permit={permit}
        onImport={
          current
            ? () => setView({ view: "import", collectionId: current.id })
            : undefined
        }
        onSaved={async (saved) => {
          await refresh();
          setView({ view: "items", collectionId: saved.id });
        }}
        onDeleted={async () => {
          await refresh();
          toCollections();
        }}
        onClose={() =>
          setView(
            current
              ? { view: "items", collectionId: current.id }
              : { view: "collections" }
          )
        }
      />
    );
  } else {
    body = (
      <>
        <PanelTitle
          suffix={
            canEditStructure(permit) ? (
              <Button
                type="button"
                color="neutral"
                onClick={() => setView({ view: "settings" })}
              >
                New collection
              </Button>
            ) : undefined
          }
        >
          CMS
        </PanelTitle>
        <Separator />
        <ScrollArea>
          <Flex direction="column">
            {collections.length === 0 && (
              <Text color="subtle" css={{ padding: 12 }}>
                No collections yet.
              </Text>
            )}
            {collections.map((collection) => (
              <Flex
                key={collection.id}
                justify="between"
                role="button"
                tabIndex={0}
                css={{ padding: 12, cursor: "pointer" }}
                onClick={() =>
                  setView({ view: "items", collectionId: collection.id })
                }
                onKeyDown={(event) =>
                  event.key === "Enter" &&
                  setView({ view: "items", collectionId: collection.id })
                }
              >
                <Text>{collection.name}</Text>
                <Text color="subtle">
                  {collection.fields.filter((f) => f.archived !== true).length}{" "}
                  fields
                </Text>
              </Flex>
            ))}
          </Flex>
        </ScrollArea>
      </>
    );
  }
  return (
    <div
      data-floating-panel-container
      style={{ display: "flex", flexDirection: "column", height: "100%" }}
    >
      {body}
    </div>
  );
};
