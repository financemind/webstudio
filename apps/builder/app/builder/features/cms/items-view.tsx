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
import { isLive, statusLabel } from "./model";
import type { CmsCollection, CmsItem, Locale } from "./types";

type Props = {
  collection: CmsCollection;
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  canEdit: boolean;
  canStructure: boolean;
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
  }, [collection.id, locale, page, debounced, refreshKey]);

  return (
    <Flex direction="column" css={{ minHeight: 0, flexGrow: 1 }}>
      <Flex gap="2" align="center" css={{ padding: 8 }}>
        <Button type="button" color="ghost" onClick={onBack}>
          Back
        </Button>
        <Text variant="labels" truncate css={{ flexGrow: 1 }}>
          {collection.name}
        </Text>
        {canStructure && (
          <IconButton aria-label="Collection settings" onClick={onSettings}>
            <GearIcon />
          </IconButton>
        )}
      </Flex>
      <Flex gap="2" css={{ padding: "0 8px 8px" }}>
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
      {(canEdit || canStructure) && (
        <Flex gap="2" wrap="wrap" css={{ padding: "0 8px 8px" }}>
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
