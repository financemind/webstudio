import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { NONE_VALUE, isoToLocalInput, localInputToIso } from "./model";
import type { CmsCollection, FieldDefinition, Locale } from "./types";

type Props = {
  field: FieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
  collections: CmsCollection[];
  locale: Locale;
  publicUrl?: string;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
};

type RefOption = { id: string; name: string };
type Choice = { value: string | undefined; label: string };
const NONE: Choice = { value: undefined, label: "—" };
const choiceValue = (c: Choice) => c.value ?? NONE_VALUE;

const asString = (v: unknown) => (typeof v === "string" ? v : "");

const useRefOptions = (
  collectionId: string | undefined,
  selected: string[],
  locale: Locale
): RefOption[] => {
  const [options, setOptions] = useState<RefOption[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (collectionId === undefined) {
      return;
    }
    let cancelled = false;
    cmsApi.listItems(collectionId, locale, 1, undefined, 100).then((result) => {
      if (cancelled || result.ok === false) {
        return;
      }
      setLoaded(true);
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
  }, [collectionId, locale]);
  // a selected id beyond the first 100 items stays visible, labelled with its id
  const missing = (loaded ? selected : [])
    .filter((id) => options.some((o) => o.id === id) === false)
    .map((id) => ({ id, name: id }));
  return [...options, ...missing];
};

const ImageInput = ({
  value,
  onChange,
  disabled,
  onBusyChange,
  publicUrl,
}: Pick<
  Props,
  "value" | "onChange" | "disabled" | "onBusyChange" | "publicUrl"
>) => {
  const [busy, setBusyState] = useState(false);
  const notify = useRef(onBusyChange);
  notify.current = onBusyChange;
  const setBusy = (next: boolean) => {
    setBusyState(next);
    notify.current?.(next);
  };
  // release the editor lock if this input goes away mid-upload
  useEffect(() => () => notify.current?.(false), []);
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
          {name !== undefined && publicUrl !== undefined && (
            <img
              alt=""
              src={`${publicUrl}/api/media/file/${encodeURIComponent(name)}`}
              style={{ width: 48, height: 48, objectFit: "cover" }}
            />
          )}
          <Text truncate>
            {name !== undefined ? name : `Image selected (${id})`}
          </Text>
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
  locale,
}: Pick<Props, "field" | "value" | "onChange" | "disabled" | "locale"> & {
  multi: boolean;
}) => {
  const selectedIds = multi
    ? Array.isArray(value)
      ? (value as string[])
      : []
    : asString(value) === ""
      ? []
      : [asString(value)];
  const options = useRefOptions(field.refCollectionId, selectedIds, locale);
  if (multi === false) {
    const choices: Choice[] = [
      NONE,
      ...options.map((o) => ({ value: o.id, label: o.name })),
    ];
    return (
      <Select<Choice>
        options={choices}
        value={choices.find((c) => c.value === selectedIds[0]) ?? NONE}
        getValue={choiceValue}
        getLabel={(c) => c.label}
        disabled={disabled}
        onChange={(c) => onChange(c.value)}
      />
    );
  }
  return (
    <Flex direction="column" gap="1">
      {options.map((option) => (
        <Flex key={option.id} gap="2" align="center">
          <Checkbox
            id={`${field.id}-${option.id}`}
            disabled={disabled}
            checked={selectedIds.includes(option.id)}
            onCheckedChange={(checked) =>
              onChange(
                checked === true
                  ? [...selectedIds, option.id]
                  : selectedIds.filter((id) => id !== option.id)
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

type LinkValue = { url?: string; label?: string };

// Keeps a local draft so a label typed before the url isn't lost.
const LinkInput = ({
  value,
  onChange,
  disabled,
}: Pick<Props, "value" | "onChange" | "disabled">) => {
  const stored = (value ?? {}) as LinkValue;
  const [draft, setDraft] = useState<LinkValue>(stored);
  const update = (patch: LinkValue) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onChange(
      next.url ? { url: next.url, label: next.label || undefined } : undefined
    );
  };
  return (
    <Flex direction="column" gap="2">
      <InputField
        placeholder="URL"
        value={draft.url ?? ""}
        disabled={disabled}
        onChange={(event) => update({ url: event.target.value })}
      />
      <InputField
        placeholder="Label"
        value={draft.label ?? ""}
        disabled={disabled}
        onChange={(event) => update({ label: event.target.value })}
      />
    </Flex>
  );
};

const control = ({
  field,
  value,
  onChange,
  disabled,
  onBusyChange,
  locale,
  publicUrl,
}: Props): ReactNode => {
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
    case "option": {
      const choices: Choice[] = [
        NONE,
        ...(field.options ?? []).map((o) => ({ value: o, label: o })),
      ];
      return (
        <Select<Choice>
          options={choices}
          value={choices.find((c) => c.value === asString(value)) ?? NONE}
          getValue={choiceValue}
          getLabel={(c) => c.label}
          disabled={disabled}
          onChange={(c) => onChange(c.value)}
        />
      );
    }
    case "link":
      return (
        <LinkInput value={value} onChange={onChange} disabled={disabled} />
      );
    case "image":
      return (
        <ImageInput
          value={value}
          onChange={onChange}
          disabled={disabled}
          onBusyChange={onBusyChange}
          publicUrl={publicUrl}
        />
      );
    case "reference":
    case "multiReference":
      return (
        <ReferenceInput
          field={field}
          value={value}
          onChange={onChange}
          disabled={disabled}
          locale={locale}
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
