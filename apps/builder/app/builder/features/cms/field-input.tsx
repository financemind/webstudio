import { useEffect, useState, type ReactNode } from "react";
import {
  Button,
  Checkbox,
  Flex,
  InputField,
  Label,
  Select,
  Switch,
  Text,
  toast,
} from "@webstudio-is/design-system";
import { cmsApi } from "./api";
import { RichTextEditor } from "./rich-text-editor";
import { isoToLocalInput, localInputToIso } from "./model";
import type { CmsCollection, FieldDefinition } from "./types";

type Props = {
  field: FieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
  collections: CmsCollection[];
  disabled?: boolean;
};

type RefOption = { id: string; name: string };

const asString = (v: unknown) => (typeof v === "string" ? v : "");

const useRefOptions = (collectionId: string | undefined) => {
  const [options, setOptions] = useState<RefOption[]>([]);
  useEffect(() => {
    if (collectionId === undefined) {
      return;
    }
    let cancelled = false;
    cmsApi.listItems(collectionId, "sv", 1).then((result) => {
      if (cancelled || result.ok === false) {
        return;
      }
      setOptions(
        result.data.docs.map((doc) => ({
          id: doc.id,
          name: doc.name || "Untitled",
        }))
      );
    });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);
  return options;
};

const ImageInput = ({
  value,
  onChange,
  disabled,
}: Pick<Props, "value" | "onChange" | "disabled">) => {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState<string>();
  const id = asString(value);
  const upload = async (file: File | undefined) => {
    if (file === undefined) {
      return;
    }
    setBusy(true);
    const result = await cmsApi.uploadMedia(file, "");
    setBusy(false);
    if (result.ok === false) {
      toast.error(result.error.message);
      return;
    }
    setName(result.data.doc.filename ?? file.name);
    onChange(result.data.doc.id);
  };
  return (
    <Flex direction="column" gap="2">
      {id !== "" && (
        <Flex gap="2" align="center">
          <Text truncate>{name ?? id}</Text>
          <Button
            type="button"
            color="ghost"
            disabled={disabled}
            onClick={() => {
              setName(undefined);
              onChange(undefined);
            }}
          >
            Remove
          </Button>
        </Flex>
      )}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
        disabled={disabled || busy}
        onChange={(event) => {
          upload(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {busy && <Text color="subtle">Uploading…</Text>}
    </Flex>
  );
};

const ReferenceInput = ({
  field,
  value,
  onChange,
  disabled,
  multi,
}: Pick<Props, "field" | "value" | "onChange" | "disabled"> & {
  multi: boolean;
}) => {
  const options = useRefOptions(field.refCollectionId);
  if (multi === false) {
    const none: RefOption = { id: "", name: "—" };
    const selected = asString(value);
    return (
      <Select<RefOption>
        options={[none, ...options]}
        value={options.find((o) => o.id === selected) ?? none}
        getValue={(o) => o.id}
        getLabel={(o) => o.name}
        disabled={disabled}
        onChange={(o) => onChange(o.id === "" ? undefined : o.id)}
      />
    );
  }
  const selected = Array.isArray(value) ? (value as string[]) : [];
  return (
    <Flex direction="column" gap="1">
      {options.map((option) => (
        <Flex key={option.id} gap="2" align="center">
          <Checkbox
            id={`${field.id}-${option.id}`}
            disabled={disabled}
            checked={selected.includes(option.id)}
            onCheckedChange={(checked) =>
              onChange(
                checked === true
                  ? [...selected, option.id]
                  : selected.filter((id) => id !== option.id)
              )
            }
          />
          <Label htmlFor={`${field.id}-${option.id}`}>{option.name}</Label>
        </Flex>
      ))}
      {options.length === 0 && <Text color="subtle">No items to pick.</Text>}
    </Flex>
  );
};

const control = ({ field, value, onChange, disabled }: Props): ReactNode => {
  switch (field.type) {
    case "plainText":
      return (
        <InputField
          value={asString(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case "richText":
      return (
        <RichTextEditor
          initialHtml={asString(value)}
          disabled={disabled}
          onChange={onChange}
        />
      );
    case "number":
      return (
        <InputField
          type="number"
          defaultValue={typeof value === "number" ? value : ""}
          disabled={disabled}
          onChange={(event) =>
            onChange(
              event.target.value === "" ? undefined : Number(event.target.value)
            )
          }
        />
      );
    case "date":
      return (
        <InputField
          type="datetime-local"
          value={isoToLocalInput(value)}
          disabled={disabled}
          onChange={(event) => onChange(localInputToIso(event.target.value))}
        />
      );
    case "switch":
      return (
        <Switch
          checked={value === true}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      );
    case "option":
      return (
        <Select
          options={["", ...(field.options ?? [])]}
          value={asString(value)}
          getLabel={(o) => (o === "" ? "—" : o)}
          disabled={disabled}
          onChange={(o) => onChange(o === "" ? undefined : o)}
        />
      );
    case "link": {
      const link = (value ?? {}) as { url?: string; label?: string };
      const update = (patch: { url?: string; label?: string }) => {
        const next = { ...link, ...patch };
        onChange(
          next.url
            ? { url: next.url, label: next.label || undefined }
            : undefined
        );
      };
      return (
        <Flex direction="column" gap="2">
          <InputField
            placeholder="URL"
            value={link.url ?? ""}
            disabled={disabled}
            onChange={(event) => update({ url: event.target.value })}
          />
          <InputField
            placeholder="Label"
            value={link.label ?? ""}
            disabled={disabled}
            onChange={(event) => update({ label: event.target.value })}
          />
        </Flex>
      );
    }
    case "image":
      return (
        <ImageInput value={value} onChange={onChange} disabled={disabled} />
      );
    case "reference":
    case "multiReference":
      return (
        <ReferenceInput
          field={field}
          value={value}
          onChange={onChange}
          disabled={disabled}
          multi={field.type === "multiReference"}
        />
      );
  }
};

export const FieldInput = (props: Props) => {
  const { field, error, collections: _collections } = props;
  return (
    <Flex direction="column" gap="1">
      <Label>
        {field.label}
        {field.required === true ? " *" : ""}
        {field.localized === true ? " (sv/en)" : ""}
      </Label>
      {control(props)}
      {field.helpText !== undefined && field.helpText !== "" && (
        <Text color="subtle">{field.helpText}</Text>
      )}
      {error !== undefined && <Text color="destructive">{error}</Text>}
    </Flex>
  );
};
