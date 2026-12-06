import { useMemo, useState } from "react";
import type { AuthPermit } from "@webstudio-is/trpc-interface/index.server";
import {
  Button,
  Flex,
  InputField,
  Label,
  ScrollArea,
  Select,
  Separator,
  Text,
  toast,
} from "@webstudio-is/design-system";
import { cmsApi } from "./api";
import { FieldRow } from "./field-row";
import {
  FIELD_TYPE_LABELS,
  canHardDelete,
  errorsByField,
  newField,
} from "./model";
import {
  FIELD_TYPES,
  KEY_PATTERN,
  RESERVED_KEYS,
  type CmsCollection,
  type FieldDefinition,
  type FieldErrors,
  type FieldType,
} from "./types";

type Props = {
  collection: CmsCollection | undefined;
  collections: CmsCollection[];
  hasItems: boolean;
  permit: AuthPermit;
  onSaved: (collection: CmsCollection) => void;
  onDeleted: () => void;
  onClose: () => void;
};

const keyProblem = (field: FieldDefinition, all: FieldDefinition[]) => {
  if (KEY_PATTERN.test(field.key) === false) {
    return "Lowercase letters, digits and dashes, starting with a letter";
  }
  if (RESERVED_KEYS.has(field.key)) {
    return "This key is reserved";
  }
  if (all.some((f) => f !== field && f.key === field.key)) {
    return "Key is already used";
  }
};

export const CollectionSettings = ({
  collection,
  collections,
  hasItems,
  permit,
  onSaved,
  onDeleted,
  onClose,
}: Props) => {
  const [name, setName] = useState(collection?.name ?? "");
  const [fields, setFields] = useState<FieldDefinition[]>(
    collection?.fields ?? []
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string>();
  const [busy, setBusy] = useState(false);
  const savedById = useMemo(
    () => new Map((collection?.fields ?? []).map((f) => [f.id, f])),
    [collection]
  );
  const keyErrors = fields.map((f) =>
    savedById.has(f.id) ? undefined : keyProblem(f, fields)
  );

  const update = (id: string, patch: Partial<FieldDefinition>) =>
    setFields((list) =>
      list.map((f) => (f.id === id ? { ...f, ...patch } : f))
    );

  const failWith = (error: {
    message: string;
    status: number;
    errors: { path: string; message: string }[];
  }) => {
    const mapped = errorsByField(error.errors, fields);
    setErrors(mapped);
    setBanner(
      mapped._form ??
        (Object.keys(mapped).length === 0 ? error.message : undefined)
    );
    if (error.status === 0 || error.status >= 500) {
      toast.error(error.message);
    }
  };

  const save = async () => {
    if (name.trim() === "") {
      setErrors({ name: "Name is required" });
      return;
    }
    if (keyErrors.some((e) => e !== undefined)) {
      setBanner("Fix the field keys first");
      return;
    }
    setBusy(true);
    setErrors({});
    setBanner(undefined);
    const result =
      collection === undefined
        ? await cmsApi.createCollection({ name: name.trim(), fields })
        : await cmsApi.updateCollection(collection.id, {
            name: name.trim(),
            fields,
          });
    setBusy(false);
    if (result.ok === false) {
      failWith(result.error);
      return;
    }
    onSaved(result.data.doc);
  };

  const archive = async () => {
    if (collection === undefined) {
      return;
    }
    const result = await cmsApi.updateCollection(collection.id, {
      archived: collection.archived !== true,
    });
    if (result.ok === false) {
      failWith(result.error);
      return;
    }
    onSaved(result.data.doc);
  };

  const hardDelete = async () => {
    if (
      collection === undefined ||
      window.confirm(`Delete collection "${collection.name}"?`) === false
    ) {
      return;
    }
    const result = await cmsApi.deleteCollection(collection.id);
    if (result.ok === false) {
      failWith(result.error);
      return;
    }
    onDeleted();
  };

  return (
    <Flex direction="column" css={{ minHeight: 0, flexGrow: 1 }}>
      <Flex gap="2" align="center" css={{ padding: 8 }}>
        <Button type="button" color="ghost" onClick={onClose}>
          Back
        </Button>
        <Text variant="labels">
          {collection === undefined ? "New collection" : "Collection settings"}
        </Text>
      </Flex>
      <Separator />
      <ScrollArea>
        <Flex direction="column" gap="3" css={{ padding: 12 }}>
          {banner !== undefined && <Text color="destructive">{banner}</Text>}
          <Flex direction="column" gap="1">
            <Label>Name</Label>
            <InputField
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            {errors.name && <Text color="destructive">{errors.name}</Text>}
          </Flex>
          {collection !== undefined && (
            <Flex direction="column" gap="1">
              <Label>Slug</Label>
              <Text color="subtle">{collection.slug}</Text>
            </Flex>
          )}
          <Label text="title">Fields</Label>
          {fields.map((field, index) => (
            <FieldRow
              key={field.id}
              field={field}
              saved={savedById.get(field.id)}
              hasItems={hasItems}
              otherCollections={collections.filter(
                (c) => c.id !== collection?.id
              )}
              error={errors[field.id]}
              keyError={keyErrors[index]}
              onChange={(patch) => update(field.id, patch)}
              onRemove={() =>
                setFields((list) => list.filter((f) => f.id !== field.id))
              }
            />
          ))}
          <Select
            options={FIELD_TYPES as readonly string[]}
            value={undefined}
            placeholder="Add field…"
            getLabel={(type) => FIELD_TYPE_LABELS[type as FieldType]}
            onChange={(picked) => {
              const type = picked as FieldType;
              setFields((list) => [
                ...list,
                newField(type, FIELD_TYPE_LABELS[type], list),
              ]);
            }}
          />
          <Button
            type="button"
            state={busy ? "pending" : "auto"}
            onClick={save}
          >
            Save
          </Button>
          {collection !== undefined && (
            <Flex gap="2">
              <Button type="button" color="neutral" onClick={archive}>
                {collection.archived === true
                  ? "Unarchive collection"
                  : "Archive collection"}
              </Button>
              {canHardDelete(permit) && (
                <Button type="button" color="destructive" onClick={hardDelete}>
                  Delete collection
                </Button>
              )}
            </Flex>
          )}
        </Flex>
      </ScrollArea>
    </Flex>
  );
};
