import {
  Button,
  Flex,
  InputField,
  Label,
  Select,
  Separator,
  Switch,
  Text,
} from "@webstudio-is/design-system";
import { FIELD_TYPE_LABELS, fieldLocked } from "./model";
import {
  FIELD_TYPES,
  LOCALIZABLE,
  type CmsCollection,
  type FieldDefinition,
  type FieldType,
} from "./types";

type Props = {
  field: FieldDefinition;
  // an unsaved field has no server-side constraints yet
  saved: FieldDefinition | undefined;
  hasItems: boolean;
  otherCollections: CmsCollection[];
  error?: string;
  keyError?: string;
  onChange: (patch: Partial<FieldDefinition>) => void;
  onRemove: () => void;
};

const Row = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) => (
  <Flex direction="column" gap="1">
    <Label>{label}</Label>
    {children}
  </Flex>
);

export const FieldRow = ({
  field,
  saved,
  hasItems,
  otherCollections,
  error,
  keyError,
  onChange,
  onRemove,
}: Props) => {
  const isNew = saved === undefined;
  const locked = isNew
    ? { type: false, localized: false, ref: false, remove: false }
    : fieldLocked(field, hasItems);
  const isReference =
    field.type === "reference" || field.type === "multiReference";
  const options = field.options ?? [];
  // saved options are locked by position once items exist
  const lockedCount = hasItems ? (saved?.options ?? []).length : 0;
  const target = otherCollections.find((c) => c.id === field.refCollectionId);

  const changeType = (type: FieldType) =>
    onChange({
      type,
      localized: LOCALIZABLE.has(type) ? field.localized : undefined,
      options: type === "option" ? (field.options ?? ["Option 1"]) : undefined,
      refCollectionId:
        type === "reference" || type === "multiReference"
          ? field.refCollectionId
          : undefined,
    });

  return (
    <Flex direction="column" gap="2" css={{ padding: 8 }}>
      <Separator />
      <Row label="Label">
        <InputField
          value={field.label}
          onChange={(event) => onChange({ label: event.target.value })}
        />
      </Row>
      <Row label="Key">
        {isNew ? (
          <InputField
            value={field.key}
            color={keyError ? "error" : undefined}
            onChange={(event) => onChange({ key: event.target.value })}
          />
        ) : (
          <Text color="subtle">{field.key}</Text>
        )}
        {keyError && <Text color="destructive">{keyError}</Text>}
      </Row>
      <Row label="Type">
        <Select
          options={FIELD_TYPES as readonly string[]}
          value={field.type as string}
          getLabel={(type) => FIELD_TYPE_LABELS[type as FieldType]}
          disabled={locked.type}
          onChange={(type) => changeType(type as FieldType)}
        />
      </Row>
      <Flex gap="2" align="center">
        <Switch
          checked={field.required === true}
          onCheckedChange={(required) => onChange({ required })}
        />
        <Label>Required</Label>
        {LOCALIZABLE.has(field.type) && (
          <>
            <Switch
              checked={field.localized === true}
              disabled={locked.localized}
              onCheckedChange={(localized) => onChange({ localized })}
            />
            <Label>Localized</Label>
          </>
        )}
      </Flex>
      <Row label="Help text">
        <InputField
          value={field.helpText ?? ""}
          onChange={(event) =>
            onChange({ helpText: event.target.value || undefined })
          }
        />
      </Row>
      {field.type === "option" && (
        <Row label="Options">
          {options.map((option, index) => (
            <Flex key={index} gap="2">
              <InputField
                value={option}
                disabled={index < lockedCount}
                onChange={(event) =>
                  onChange({
                    options: options.map((o, i) =>
                      i === index ? event.target.value : o
                    ),
                  })
                }
              />
              <Button
                type="button"
                color="ghost"
                disabled={index < lockedCount}
                onClick={() =>
                  onChange({ options: options.filter((_, i) => i !== index) })
                }
              >
                Remove
              </Button>
            </Flex>
          ))}
          <Button
            type="button"
            color="neutral"
            onClick={() =>
              onChange({
                options: [...options, `Option ${options.length + 1}`],
              })
            }
          >
            Add option
          </Button>
        </Row>
      )}
      {isReference && (
        <Row label="Reference target">
          <Select<CmsCollection>
            options={otherCollections}
            value={target}
            placeholder="Choose a collection"
            getLabel={(c) => c.name}
            getValue={(c) => c.id}
            disabled={locked.ref}
            onChange={(c) => onChange({ refCollectionId: c.id })}
          />
        </Row>
      )}
      {error && <Text color="destructive">{error}</Text>}
      <Flex gap="2">
        <Button
          type="button"
          color="neutral"
          onClick={() => onChange({ archived: field.archived !== true })}
        >
          {field.archived === true ? "Unarchive" : "Archive"}
        </Button>
        {(isNew || locked.remove === false) && (
          <Button type="button" color="destructive" onClick={onRemove}>
            Remove field
          </Button>
        )}
      </Flex>
    </Flex>
  );
};
