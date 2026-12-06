import { useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Button,
  Checkbox,
  Flex,
  InputField,
  Label,
  ScrollArea,
  Select,
  Separator,
  Text,
  toast,
} from "@webstudio-is/design-system";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { findClosestInsertable } from "~/shared/instance-utils/insert";
import { $selectedPage, selectPage } from "~/shared/nano-states";
import { $dataSources } from "~/shared/sync/data-stores";
import {
  CARD_TYPES,
  clampLimit,
  dataSourceName,
  defaultCardFields,
  descriptionExpression,
  isTemplatePath,
  itemUrlExpression,
  listPathDefault,
  listSearchParams,
  listUrlExpression,
  read,
  sortOptions,
  templatePageName,
  templatePathDefault,
} from "./binding";
import {
  cardFragment,
  collectionProbeFragment,
  notPlacedFields,
  templateBodyFragment,
} from "./fragments";
import { visibleFields } from "./model";
import type { CmsCollection, Locale } from "./types";

type Props = {
  collection: CmsCollection;
  projectId: string;
  publicUrl: string;
  onClose: () => void;
};

const takenNames = () =>
  Array.from($dataSources.get().values(), (dataSource) => dataSource.name);

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const Header = ({ title, onClose }: { title: string; onClose: () => void }) => (
  <Flex gap="2" align="center" css={{ padding: 8 }}>
    <Button type="button" color="ghost" onClick={onClose}>
      Back
    </Button>
    <Text variant="labels" truncate css={{ flexGrow: 1 }}>
      {title}
    </Text>
  </Flex>
);

export const AddListView = ({
  collection,
  projectId,
  publicUrl,
  onClose,
}: Props) => {
  const page = useStore($selectedPage);
  const [locale, setLocale] = useState<Locale>("sv");
  const cardChoices = visibleFields(collection.fields).filter((f) =>
    CARD_TYPES.has(f.type)
  );
  const [cardIds, setCardIds] = useState(() =>
    defaultCardFields(collection.fields)
  );
  const sorts = sortOptions(collection.fields);
  const [sort, setSort] = useState(sorts[0]!.value);
  const [limit, setLimit] = useState("12");
  const [linkOn, setLinkOn] = useState(true);
  const [linkPath, setLinkPath] = useState(listPathDefault(collection, "sv"));
  const [error, setError] = useState<string>();

  const changeLocale = (next: Locale) => {
    setLocale(next);
    setLinkPath(listPathDefault(collection, next));
  };

  const submit = () => {
    setError(undefined);
    if (linkOn && linkPath.startsWith("/") === false) {
      setError("The link path must start with /");
      return;
    }
    const target = findClosestInsertable(collectionProbeFragment);
    if (target === undefined) {
      setError("Select where on the page the list should go");
      return;
    }
    const name = dataSourceName(collection, locale, takenNames());
    try {
      const result = executeRuntimeMutation({
        id: "runtimeUi.integrate",
        input: {
          parentInstanceId: target.parentSelector[0]!,
          resources: [
            {
              resource: {
                name,
                method: "get",
                url: listUrlExpression(publicUrl, projectId, collection),
                searchParams: listSearchParams(
                  locale,
                  clampLimit(Number(limit)),
                  sort
                ).map(({ name, value }) => ({
                  name,
                  value: { type: "literal" as const, value },
                })),
                headers: [],
              },
              dataSourceName: name,
              exposeAsDataSource: true,
            },
          ],
          structure: {
            type: "collection",
            data: { type: "expression", value: `${name}.data?.docs ?? []` },
            itemFragment: cardFragment({
              fields: collection.fields,
              cardFieldIds: cardIds,
              linkPath: linkOn ? linkPath : undefined,
            }),
            insertIndex:
              typeof target.position === "number" ? target.position : undefined,
          },
        },
      });
      if (result === undefined) {
        setError("You can't change this project");
        return;
      }
      toast.success(`Added a ${collection.name} list`);
      onClose();
    } catch (thrown) {
      setError(messageOf(thrown, "Could not add the list"));
    }
  };

  return (
    <Flex direction="column" css={{ minHeight: 0, flexGrow: 1 }}>
      <Header title={`Add ${collection.name} list`} onClose={onClose} />
      <Separator />
      <ScrollArea>
        <Flex direction="column" gap="3" css={{ padding: 12 }}>
          {page === undefined && <Text color="subtle">Open a page first.</Text>}
          <Flex direction="column" gap="1">
            <Label>Language</Label>
            <Select<Locale>
              options={["sv", "en"]}
              value={locale}
              onChange={changeLocale}
            />
          </Flex>
          <Flex direction="column" gap="1">
            <Label>Card shows</Label>
            <Text color="subtle">Name is always shown.</Text>
            {cardChoices.map((field) => (
              <Flex key={field.id} gap="2" align="center">
                <Checkbox
                  id={`card-${field.id}`}
                  checked={cardIds.includes(field.id)}
                  onCheckedChange={(checked) =>
                    setCardIds(
                      checked === true
                        ? [...cardIds, field.id]
                        : cardIds.filter((id) => id !== field.id)
                    )
                  }
                />
                <Label htmlFor={`card-${field.id}`}>{field.label}</Label>
              </Flex>
            ))}
          </Flex>
          <Flex direction="column" gap="1">
            <Label>Order</Label>
            <Select
              options={sorts.map((o) => o.value)}
              value={sort}
              getLabel={(value) =>
                sorts.find((o) => o.value === value)?.label ?? value
              }
              onChange={setSort}
            />
          </Flex>
          <Flex direction="column" gap="1">
            <Label htmlFor="cms-list-limit">Number of items (max 100)</Label>
            <InputField
              id="cms-list-limit"
              inputMode="numeric"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
            />
          </Flex>
          <Flex direction="column" gap="1">
            <Flex gap="2" align="center">
              <Checkbox
                id="cms-list-link"
                checked={linkOn}
                onCheckedChange={(checked) => setLinkOn(checked === true)}
              />
              <Label htmlFor="cms-list-link">Link each card to its page</Label>
            </Flex>
            {linkOn && (
              <InputField
                aria-label="Template page path"
                value={linkPath}
                onChange={(event) => setLinkPath(event.target.value)}
              />
            )}
          </Flex>
          {error !== undefined && <Text color="destructive">{error}</Text>}
          <Button type="button" disabled={page === undefined} onClick={submit}>
            Add list to page
          </Button>
        </Flex>
      </ScrollArea>
    </Flex>
  );
};

export const TemplatePageView = ({
  collection,
  projectId,
  publicUrl,
  onClose,
}: Props) => {
  const [locale, setLocale] = useState<Locale>("sv");
  const [path, setPath] = useState(templatePathDefault(collection, "sv"));
  const [name, setName] = useState(templatePageName(collection, "sv"));
  const [error, setError] = useState<string>();
  const skipped = notPlacedFields(collection.fields);

  const changeLocale = (next: Locale) => {
    setLocale(next);
    setPath(templatePathDefault(collection, next));
    setName(templatePageName(collection, next));
  };

  const submit = () => {
    setError(undefined);
    if (isTemplatePath(path) === false) {
      setError('The path must start with "/" and end with "/:slug"');
      return;
    }
    if (name.trim() === "") {
      setError("Give the page a name");
      return;
    }
    const resourceName = dataSourceName(
      collection,
      locale,
      takenNames(),
      "Item"
    );
    const base = `${resourceName}.data`;
    const description = descriptionExpression(collection.fields, base);
    try {
      const result = executeRuntimeMutation({
        id: "system.createCmsTemplatePage",
        input: {
          name: name.trim(),
          path,
          resourceName,
          url: itemUrlExpression(publicUrl, projectId, collection),
          searchParams: [{ name: "locale", value: locale }],
          title: `${read(base, "name")} ?? ${JSON.stringify(collection.name)}`,
          ...(description === undefined ? {} : { description }),
          status: `${resourceName}.ok ? 200 : 404`,
          language: JSON.stringify(locale),
          bodyFragment: templateBodyFragment({
            fields: collection.fields,
            base,
          }),
        },
      });
      if (result === undefined) {
        setError("You can't change this project");
        return;
      }
      selectPage(String(result.result.pageId));
      toast.success(`Created ${name.trim()}`);
      onClose();
    } catch (thrown) {
      setError(messageOf(thrown, "Could not create the page"));
    }
  };

  return (
    <Flex direction="column" css={{ minHeight: 0, flexGrow: 1 }}>
      <Header title={`${collection.name} template page`} onClose={onClose} />
      <Separator />
      <ScrollArea>
        <Flex direction="column" gap="3" css={{ padding: 12 }}>
          <Flex direction="column" gap="1">
            <Label>Language</Label>
            <Select<Locale>
              options={["sv", "en"]}
              value={locale}
              onChange={changeLocale}
            />
          </Flex>
          <Flex direction="column" gap="1">
            <Label htmlFor="cms-template-path">Path</Label>
            <InputField
              id="cms-template-path"
              value={path}
              onChange={(event) => setPath(event.target.value)}
            />
          </Flex>
          <Flex direction="column" gap="1">
            <Label htmlFor="cms-template-name">Page name</Label>
            <InputField
              id="cms-template-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Flex>
          {skipped.length > 0 && (
            <Text color="subtle">
              Not placed on the page:{" "}
              {skipped.map((field) => field.label).join(", ")}
            </Text>
          )}
          {error !== undefined && <Text color="destructive">{error}</Text>}
          <Button type="button" onClick={submit}>
            Create template page
          </Button>
        </Flex>
      </ScrollArea>
    </Flex>
  );
};
