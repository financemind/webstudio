import { useCallback, useEffect, useRef, useState } from "react";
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
import { cmsApi, type ApiError } from "./api";
import { FieldInput } from "./field-input";
import { ItemHistory, ItemSchedule } from "./item-extras";
import {
  bannerFrom,
  canEditItems,
  canEditStructure,
  errorsByField,
  formFromItem,
  isLive,
  itemWriteFromForm,
  statusLabel,
  visibleFields,
  type ItemForm,
} from "./model";
import type { CmsCollection, CmsItem, FieldErrors, Locale } from "./types";

type Props = {
  collection: CmsCollection;
  itemId: string | undefined;
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  permit: AuthPermit;
  collections: CmsCollection[];
  publicUrl: string | undefined;
  onSaved: (itemId: string) => void;
  onDeleted: () => void;
  onClose: () => void;
};

const emptyForm: ItemForm = { name: "", slug: "", values: {} };

export const ItemEditor = ({
  collection,
  itemId,
  locale,
  onLocaleChange,
  permit,
  collections,
  publicUrl,
  onSaved,
  onDeleted,
  onClose,
}: Props) => {
  const [item, setItem] = useState<CmsItem>();
  const [form, setForm] = useState<ItemForm>(emptyForm);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(itemId !== undefined);
  const [loadKey, setLoadKey] = useState(0);
  const [tick, setTick] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string>();
  const [busy, setBusy] = useState(false);
  // the item and locale the form currently holds; set only by a successful load
  const [loadedFor, setLoadedFor] = useState<{
    itemId: string;
    locale: Locale;
  }>();
  const lastKey = useRef<string>();
  const [uploading, setUploading] = useState<Set<string>>(new Set());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const ready =
    itemId === undefined ||
    (loadedFor?.itemId === itemId && loadedFor.locale === locale);
  const editable = canEditItems(permit);
  const inputsDisabled =
    editable === false ||
    loading ||
    ready === false ||
    busy ||
    uploading.size > 0;

  const fail = useCallback(
    (error: ApiError) => {
      const mapped = errorsByField(error.errors, collection.fields);
      setErrors(mapped);
      setBanner(bannerFrom(error, mapped));
      if (error.status === 0 || error.status >= 500) {
        toast.error(error.message);
      }
    },
    [collection.fields]
  );

  useEffect(() => {
    setErrors({});
    setBanner(undefined);
    setDirty(false);
    // clear only when the item or locale changes; a same-item reload (after a
    // save) keeps the form visible, disabled while loading
    const key = `${itemId ?? ""}|${locale}`;
    if (key !== lastKey.current) {
      lastKey.current = key;
      setItem(undefined);
      setForm(emptyForm);
      setLoadedFor(undefined);
    }
    if (itemId === undefined) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    cmsApi.getItem(itemId, locale).then((result) => {
      if (cancelled) {
        return;
      }
      setLoading(false);
      if (result.ok === false) {
        fail(result.error);
        return;
      }
      setItem(result.data);
      setForm(formFromItem(result.data, collection.fields));
      setLoadedFor({ itemId, locale });
      setLoadKey((key) => key + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [itemId, locale, tick, collection.fields, fail]);

  const reload = () => setTick((value) => value + 1);

  const save = async (mode: "draft" | "publish" | "unpublish") => {
    if (inputsDisabled) {
      return;
    }
    setBusy(true);
    setErrors({});
    setBanner(undefined);
    // unpublishing never carries unsaved form edits
    const write =
      mode === "unpublish"
        ? {}
        : itemWriteFromForm(form, collection.fields, item);
    if (itemId === undefined) {
      const result = await cmsApi.createItem(locale, {
        cmsCollection: collection.id,
        ...write,
      });
      if (mounted.current === false) {
        return;
      }
      setBusy(false);
      if (result.ok === false) {
        fail(result.error);
        return;
      }
      setDirty(false);
      onSaved(result.data.doc.id);
      return;
    }
    const result = await cmsApi.saveItem(itemId, locale, mode, write);
    if (mounted.current === false) {
      return;
    }
    if (result.ok === false) {
      setBusy(false);
      fail(result.error);
      return;
    }
    setBusy(false);
    reload();
    toast.success(
      mode === "publish"
        ? "Published"
        : mode === "unpublish"
          ? "Unpublished"
          : "Draft saved"
    );
  };

  const remove = async () => {
    if (itemId === undefined || window.confirm("Delete this item?") === false) {
      return;
    }
    setBusy(true);
    const result = await cmsApi.deleteItem(itemId);
    if (mounted.current === false) {
      return;
    }
    setBusy(false);
    if (result.ok === false) {
      fail(result.error);
      return;
    }
    onDeleted();
  };

  const change = (patch: Partial<ItemForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setDirty(true);
  };
  // functional update: several fields (an upload finishing late) never overwrite each other
  const setValue = (id: string, value: unknown) => {
    setForm((current) => ({
      ...current,
      values: { ...current.values, [id]: value },
    }));
    setDirty(true);
  };

  const guardedClose = () => {
    if (dirty && window.confirm("Discard unsaved changes?") === false) {
      return;
    }
    onClose();
  };

  const action = (
    label: string,
    onClick: () => void,
    color: "primary" | "neutral" | "destructive" = "primary"
  ) => (
    <Button
      type="button"
      color={color}
      disabled={inputsDisabled}
      state={busy ? "pending" : "auto"}
      onClick={onClick}
    >
      {label}
    </Button>
  );

  return (
    <Flex direction="column" css={{ minHeight: 0, flexGrow: 1 }}>
      <Flex gap="2" align="center" css={{ padding: 8 }}>
        <Button
          type="button"
          color="ghost"
          disabled={busy}
          onClick={guardedClose}
        >
          Back
        </Button>
        <Text variant="labels">
          {itemId === undefined ? "New item" : form.name || "Untitled"}
          {item !== undefined ? ` · ${statusLabel(item)}` : ""}
        </Text>
        <Select<Locale>
          options={["sv", "en"]}
          value={locale}
          disabled={busy || loading}
          onChange={(next) => {
            if (
              next !== locale &&
              (dirty === false || window.confirm("Discard unsaved changes?"))
            ) {
              onLocaleChange(next);
            }
          }}
        />
      </Flex>
      <Separator />
      <ScrollArea>
        <Flex direction="column" gap="3" css={{ padding: 12 }}>
          {banner !== undefined && <Text color="destructive">{banner}</Text>}
          {loading && <Text color="subtle">Loading…</Text>}
          {ready === false && loading === false && itemId !== undefined && (
            <Button type="button" color="neutral" onClick={reload}>
              Retry
            </Button>
          )}
          {ready && (
            <>
              <Flex direction="column" gap="1">
                <Label>Name</Label>
                <InputField
                  value={form.name}
                  disabled={inputsDisabled}
                  onChange={(event) => change({ name: event.target.value })}
                />
                {errors.name && <Text color="destructive">{errors.name}</Text>}
              </Flex>
              <Flex direction="column" gap="1">
                <Label>Slug</Label>
                <InputField
                  value={form.slug}
                  disabled={
                    inputsDisabled || canEditStructure(permit) === false
                  }
                  onChange={(event) => change({ slug: event.target.value })}
                />
                {errors.slug && <Text color="destructive">{errors.slug}</Text>}
              </Flex>
              {visibleFields(collection.fields).map((field) => (
                <FieldInput
                  key={`${field.id}-${loadKey}`}
                  field={field}
                  value={form.values[field.id]}
                  error={errors[field.id]}
                  collections={collections}
                  locale={locale}
                  publicUrl={publicUrl}
                  disabled={inputsDisabled}
                  onChange={(value) => setValue(field.id, value)}
                  onBusyChange={(isBusy) =>
                    setUploading((current) => {
                      const next = new Set(current);
                      if (isBusy) {
                        next.add(field.id);
                      } else {
                        next.delete(field.id);
                      }
                      return next;
                    })
                  }
                />
              ))}
              {editable && (
                <Flex gap="2" wrap="wrap">
                  {itemId === undefined ? (
                    action("Create draft", () => save("draft"))
                  ) : (
                    <>
                      {action("Save draft", () => save("draft"), "neutral")}
                      {action("Publish", () => save("publish"))}
                      {isLive(item) &&
                        action("Unpublish", () => save("unpublish"), "neutral")}
                      {action("Delete", remove, "destructive")}
                    </>
                  )}
                </Flex>
              )}
              {itemId !== undefined && editable && (
                <ItemSchedule itemId={itemId} locale={locale} />
              )}
              {itemId !== undefined && (
                <ItemHistory
                  key={loadKey}
                  itemId={itemId}
                  locale={locale}
                  canRestore={editable && busy === false}
                  onRestored={reload}
                />
              )}
            </>
          )}
        </Flex>
      </ScrollArea>
    </Flex>
  );
};
