import { useEffect, useState } from "react";
import {
  Button,
  Flex,
  IconButton,
  InputField,
  ScrollArea,
  Select,
  Separator,
  Text,
  toast,
} from "@webstudio-is/design-system";
import { GearIcon } from "@webstudio-is/icons";
import { cmsApi, type List } from "./api";
import { formatDateTime, isLive, statusLabel } from "./model";
import type { CmsCollection, CmsItem, Locale } from "./types";

type Props = {
  collection: CmsCollection;
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  canEdit: boolean;
  canStructure: boolean;
  // "FI" or "MFN" when the IR jobs fill this collection: read-only here
  syncedFrom?: string;
  refreshKey: number;
  onBack: () => void;
  onOpen: (itemId: string) => void;
  onNew: () => void;
  onSettings: () => void;
  onAddList?: () => void;
  onTemplatePage?: () => void;
};

export const ItemsView = ({
  collection,
  locale,
  onLocaleChange,
  canEdit,
  canStructure,
  syncedFrom,
  refreshKey,
  onBack,
  onOpen,
  onNew,
  onSettings,
  onAddList,
  onTemplatePage,
}: Props) => {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<List<CmsItem>>();
  const [error, setError] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [failures, setFailures] = useState<{ slug: string; error: string }[]>(
    []
  );
  const [unpublishedLeft, setUnpublishedLeft] = useState(0);
  const [skipped, setSkipped] = useState<{ slug: string; at: string }[]>([]);

  const publishAll = async () => {
    setConfirming(false);
    setRunning(true);
    setFailures([]);
    setUnpublishedLeft(0);
    setSkipped([]);
    let total = 0;
    let lastRemaining: number | undefined;
    const failedBySlug = new Map<string, string>();
    const skippedBySlug = new Map<string, string>();
    // Safety cap: each round publishes up to 50 drafts.
    for (let round = 0; round < 200; round += 1) {
      const result = await cmsApi.publishAll(collection.id);
      if (result.ok === false) {
        toast.error(result.error.message);
        break;
      }
      total += result.data.published;
      lastRemaining = result.data.remaining;
      for (const item of result.data.failed) {
        failedBySlug.set(item.slug, item.error);
      }
      for (const item of result.data.skipped ?? []) {
        skippedBySlug.set(item.slug, item.at);
      }
      if (result.data.remaining === 0 || result.data.published === 0) {
        break;
      }
    }
    setFailures(
      Array.from(failedBySlug, ([slug, message]) => ({ slug, error: message }))
    );
    setSkipped(Array.from(skippedBySlug, ([slug, at]) => ({ slug, at })));
    setUnpublishedLeft(Math.max(0, (lastRemaining ?? 0) - skippedBySlug.size));
    if (total > 0) {
      toast.success(`${total} published`);
    } else if (
      lastRemaining === 0 &&
      failedBySlug.size === 0 &&
      skippedBySlug.size === 0
    ) {
      toast.info("Nothing to publish");
    }
    setRunning(false);
    setReloadKey((key) => key + 1);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    cmsApi
      .listItems(collection.id, locale, page, debounced || undefined)
      .then((result) => {
        if (cancelled) {
          return;
        }
        if (result.ok === false) {
          setError(result.error.message);
          if (result.error.status === 0 || result.error.status >= 500) {
            toast.error(result.error.message);
          }
          return;
        }
        setError(undefined);
        setList(result.data);
      });
    return () => {
      cancelled = true;
    };
  }, [collection.id, locale, page, debounced, refreshKey, reloadKey]);

  return (
    // Header rows keep their height (flexShrink: 0); only the item list below scrolls.
    // Without it a short panel squeezes the wrapped button row and the list covers its last button.
    <Flex direction="column" css={{ minHeight: 0, flexGrow: 1 }}>
      <Flex gap="2" align="center" css={{ padding: 8, flexShrink: 0 }}>
        <Button type="button" color="ghost" onClick={onBack}>
          Back
        </Button>
        <Text variant="labels" truncate css={{ flexGrow: 1 }}>
          {collection.name}
        </Text>
        {canStructure && syncedFrom === undefined && (
          <IconButton aria-label="Collection settings" onClick={onSettings}>
            <GearIcon />
          </IconButton>
        )}
      </Flex>
      <Flex gap="2" css={{ padding: "0 8px 8px", flexShrink: 0 }}>
        <InputField
          placeholder="Search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          css={{ flexGrow: 1 }}
        />
        <Select<Locale>
          options={["sv", "en"]}
          value={locale}
          onChange={onLocaleChange}
        />
      </Flex>
      {syncedFrom !== undefined && (
        <Text color="subtle" css={{ padding: "0 8px 8px", flexShrink: 0 }}>
          {`Synced from ${syncedFrom}. Read-only: the items update by themselves.`}
        </Text>
      )}
      {(canEdit || canStructure) && (
        <Flex gap="2" wrap="wrap" css={{ padding: "0 8px 8px", flexShrink: 0 }}>
          {canEdit && (
            <Button type="button" onClick={onNew}>
              New item
            </Button>
          )}
          {canStructure && onAddList !== undefined && (
            <Button type="button" color="neutral" onClick={onAddList}>
              Add list to page
            </Button>
          )}
          {canStructure && onTemplatePage !== undefined && (
            <Button type="button" color="neutral" onClick={onTemplatePage}>
              Create template page
            </Button>
          )}
          {canStructure && syncedFrom === undefined && (
            <Button
              type="button"
              color="neutral"
              disabled={running || confirming}
              onClick={() => setConfirming(true)}
            >
              Publish all drafts
            </Button>
          )}
        </Flex>
      )}
      {canStructure && confirming && (
        <Flex
          direction="column"
          gap="2"
          css={{ padding: "0 8px 8px", flexShrink: 0 }}
        >
          <Text>
            {`Publish every item that has a draft in ${collection.name}? This makes them live. Items scheduled for later are skipped.`}
          </Text>
          <Flex gap="2">
            <Button type="button" disabled={running} onClick={publishAll}>
              Publish all
            </Button>
            <Button
              type="button"
              color="ghost"
              disabled={running}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </Flex>
        </Flex>
      )}
      {canStructure &&
        (unpublishedLeft > 0 || failures.length > 0 || skipped.length > 0) && (
          <Flex
            direction="column"
            gap="1"
            css={{ padding: "0 8px 8px", flexShrink: 0 }}
          >
            {unpublishedLeft > 0 && (
              <Text color="destructive">
                {`${unpublishedLeft} still unpublished`}
              </Text>
            )}
            {skipped.map((item) => (
              <Text key={`skipped-${item.slug}`} color="subtle">
                {`${item.slug}: scheduled for ${formatDateTime(item.at)}`}
              </Text>
            ))}
            {failures.map((item) => (
              <Text key={item.slug} color="destructive">
                {item.slug}: {item.error}
              </Text>
            ))}
          </Flex>
        )}
      <Separator />
      <ScrollArea>
        <Flex direction="column">
          {error !== undefined && (
            <Text color="destructive" css={{ padding: 12 }}>
              {error}
            </Text>
          )}
          {list?.docs.length === 0 && (
            <Text color="subtle" css={{ padding: 12 }}>
              No items.
            </Text>
          )}
          {list?.docs.map((item) => (
            <Flex
              key={item.id}
              gap="2"
              align="center"
              justify="between"
              role="button"
              tabIndex={0}
              css={{ padding: 12, cursor: "pointer" }}
              onClick={() => onOpen(item.id)}
              onKeyDown={(event) => event.key === "Enter" && onOpen(item.id)}
            >
              <Flex direction="column">
                <Text truncate>{item.name || "Untitled"}</Text>
                <Text color="subtle">
                  {item.updatedAt
                    ? new Date(item.updatedAt).toLocaleDateString()
                    : ""}
                </Text>
              </Flex>
              <Text color={isLive(item) ? "success" : "subtle"}>
                {statusLabel(item)}
              </Text>
            </Flex>
          ))}
          {list !== undefined && list.totalPages > 1 && (
            <Flex gap="2" align="center" justify="center" css={{ padding: 12 }}>
              <Button
                type="button"
                color="ghost"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Prev
              </Button>
              <Text>
                {page} / {list.totalPages}
              </Text>
              <Button
                type="button"
                color="ghost"
                disabled={page >= list.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </Flex>
          )}
        </Flex>
      </ScrollArea>
    </Flex>
  );
};
