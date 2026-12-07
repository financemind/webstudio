import { useRef, useState } from "react";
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
} from "@webstudio-is/design-system";
import { cmsApi } from "./api";
import { CsvError, MAX_CSV_BYTES, parseCsv, type CsvTable } from "./csv";
import {
  applyPlan,
  batchRows,
  columnIndex,
  defaultLocalized,
  detectImageHosts,
  distinctValues,
  parseImageHosts,
  planColumns,
  planProblems,
  referenceTokens,
  rowsForImport,
  type ColumnPlan,
} from "./import-model";
import { FIELD_TYPE_LABELS, visibleFields } from "./model";
import {
  FIELD_TYPES,
  LOCALIZABLE,
  type CmsCollection,
  type FieldType,
  type Locale,
} from "./types";

const MAX_REFERENCE_TOKENS = 100;

type Props = {
  collection: CmsCollection;
  collections: CmsCollection[];
  onDone: () => void;
  onClose: () => void;
};

type Progress = {
  done: number;
  total: number;
  created: number;
  updated: number;
  failed: number;
  messages: string[];
};

const choiceOf = (plan: ColumnPlan) =>
  plan.action === "skip"
    ? "skip"
    : plan.action === "existing"
      ? `field:${plan.fieldId}`
      : `new:${plan.type}`;

export const ImportView = ({
  collection: initial,
  collections,
  onDone,
  onClose,
}: Props) => {
  const [collection, setCollection] = useState(initial);
  const [table, setTable] = useState<CsvTable>();
  const [plans, setPlans] = useState<ColumnPlan[]>([]);
  const [locale, setLocale] = useState<Locale>("sv");
  const [imageHosts, setImageHosts] = useState("");
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<Progress>();
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stop = useRef(false);
  const fields = visibleFields(collection.fields);
  const choices = [
    "skip",
    ...fields.map((f) => `field:${f.id}`),
    ...FIELD_TYPES.map((t) => `new:${t}`),
  ];
  const choiceLabel = (choice: string) => {
    if (choice === "skip") return "Skip";
    if (choice.startsWith("field:")) {
      const field = fields.find((f) => `field:${f.id}` === choice);
      return `Into "${field?.label ?? "?"}"`;
    }
    return `New ${FIELD_TYPE_LABELS[choice.slice(4) as FieldType]} field`;
  };

  const onFile = async (file: File | undefined) => {
    setError(undefined);
    setProgress(undefined);
    if (file === undefined) return;
    const fail = (message: string) => {
      setTable(undefined);
      setPlans([]);
      setError(message);
    };
    if (file.size > MAX_CSV_BYTES) {
      fail("The file is larger than 5 MB");
      return;
    }
    try {
      const parsed = parseCsv(await file.text());
      if (columnIndex(parsed, "Name") < 0) {
        fail('The CSV needs a "Name" column, as a Webflow CMS export has');
        return;
      }
      setTable(parsed);
      const planned = planColumns(parsed, collection);
      setPlans(planned);
      setImageHosts(
        detectImageHosts(parsed, planned, collection.fields).join(", ")
      );
    } catch (thrown) {
      fail(
        thrown instanceof CsvError ? thrown.message : "Could not read the file"
      );
    }
  };

  const update = (index: number, change: (plan: ColumnPlan) => ColumnPlan) =>
    setPlans(plans.map((plan) => (plan.index === index ? change(plan) : plan)));

  const setChoice = (plan: ColumnPlan, choice: string) =>
    update(plan.index, (p): ColumnPlan => {
      const base = { index: p.index, column: p.column, sample: p.sample };
      if (choice === "skip") return { ...base, action: "skip" };
      if (choice.startsWith("field:"))
        return { ...base, action: "existing", fieldId: choice.slice(6) };
      const type = choice.slice(4) as FieldType;
      return {
        ...base,
        action: "new",
        type,
        localized: defaultLocalized(type),
        ...(type === "option" && table
          ? { options: distinctValues(table, p.index) }
          : {}),
      };
    });

  const run = async () => {
    if (table === undefined) return;
    const problems = planProblems(plans);
    if (problems.length > 0) {
      setError(problems.join(" "));
      return;
    }
    const isReference = (plan: ColumnPlan) =>
      plan.action === "new"
        ? plan.type === "reference" || plan.type === "multiReference"
        : plan.action === "existing" &&
          ["reference", "multiReference"].includes(
            collection.fields.find((f) => f.id === plan.fieldId)?.type ?? ""
          );
    for (const plan of plans.filter(isReference)) {
      for (const [i, r] of table.rows.entries()) {
        if (referenceTokens(r[plan.index]) > MAX_REFERENCE_TOKENS) {
          setError(
            `Row ${i + 2}, column "${
              plan.column
            }": more than ${MAX_REFERENCE_TOKENS} references in one cell.`
          );
          return;
        }
      }
    }
    const hosts = parseImageHosts(imageHosts);
    if (hosts.ok === false) {
      setError(hosts.message);
      return;
    }
    setError(undefined);
    setRunning(true);
    stop.current = false;
    let saving = collection;
    const { fields: nextFields, fieldIdByIndex } = applyPlan(
      plans,
      collection.fields
    );
    if (nextFields.length !== collection.fields.length) {
      const saved = await cmsApi.updateCollection(collection.id, {
        fields: nextFields,
      });
      if (saved.ok === false) {
        setError(saved.error.message);
        setRunning(false);
        return;
      }
      saving = saved.data.doc;
      setCollection(saving);
    }
    // Later runs reuse the saved fields instead of creating new ones.
    setPlans(
      plans.map((plan): ColumnPlan => {
        const fieldId = fieldIdByIndex.get(plan.index);
        return plan.action === "new" && fieldId !== undefined
          ? {
              index: plan.index,
              column: plan.column,
              sample: plan.sample,
              action: "existing",
              fieldId,
            }
          : plan;
      })
    );
    const { rows, skipped } = rowsForImport(table, fieldIdByIndex);
    const hasImages = plans.some(
      (p) =>
        (p.action === "new" && p.type === "image") ||
        (p.action === "existing" &&
          saving.fields.find((f) => f.id === p.fieldId)?.type === "image")
    );
    const refFieldIds = new Set(
      saving.fields
        .filter((f) => f.type === "reference" || f.type === "multiReference")
        .map((f) => f.id)
    );
    const state: Progress = {
      done: 0,
      total: rows.length,
      created: 0,
      updated: 0,
      failed: 0,
      messages: skipped.map((row) => `Row ${row}: no name, skipped`),
    };
    setProgress({ ...state });
    for (const batch of batchRows(
      rows,
      hasImages ? 10 : 25,
      undefined,
      refFieldIds
    )) {
      if (stop.current) {
        state.messages.push("Stopped.");
        break;
      }
      const result = await cmsApi.importRows(collection.id, {
        locale,
        imageHosts: hosts.hosts,
        rows: batch,
      });
      if (result.ok === false) {
        state.failed += batch.length;
        state.messages.push(`Batch failed: ${result.error.message}`);
      } else {
        for (const row of result.data.results) {
          state[row.status] += 1;
          state.messages.push(...row.warnings.map((w) => `${row.slug}: ${w}`));
          if (row.error !== undefined)
            state.messages.push(`${row.slug}: ${row.error}`);
        }
      }
      state.done += batch.length;
      setProgress({ ...state, messages: [...state.messages] });
    }
    setRunning(false);
    setStopping(false);
  };

  return (
    <Flex direction="column" css={{ minHeight: 0, flexGrow: 1 }}>
      <Flex gap="2" align="center" css={{ padding: 8 }}>
        <Button
          type="button"
          color="ghost"
          disabled={running}
          onClick={onClose}
        >
          Back
        </Button>
        <Text variant="labels" truncate css={{ flexGrow: 1 }}>
          Import into {collection.name}
        </Text>
      </Flex>
      <Separator />
      <ScrollArea>
        <Flex direction="column" gap="3" css={{ padding: 12 }}>
          <Text color="subtle">
            Export a collection from Webflow (CMS, Export) and choose the CSV.
            Items come in as drafts. Import one language at a time.
          </Text>
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={running}
            onChange={async (event) => {
              const input = event.target;
              await onFile(input.files?.[0]);
              input.value = "";
            }}
          />
          {table !== undefined && (
            <>
              <Flex direction="column" gap="1">
                <Label>Language of this file</Label>
                <Select<Locale>
                  options={["sv", "en"]}
                  value={locale}
                  disabled={running}
                  onChange={setLocale}
                />
              </Flex>
              <Flex direction="column" gap="1">
                <Label htmlFor="import-image-hosts">
                  Image hosts (besides Webflow)
                </Label>
                <InputField
                  id="import-image-hosts"
                  placeholder="www.example.com"
                  value={imageHosts}
                  disabled={running}
                  onChange={(event) => setImageHosts(event.target.value)}
                />
              </Flex>
              <Text>{table.rows.length} rows. Columns:</Text>
              {plans.map((plan) => (
                <Flex key={plan.index} direction="column" gap="1">
                  <Text variant="labels">{plan.column}</Text>
                  {plan.sample !== "" && (
                    <Text color="subtle" truncate>
                      {plan.sample}
                    </Text>
                  )}
                  <Select
                    options={choices}
                    value={choiceOf(plan)}
                    getLabel={choiceLabel}
                    disabled={running}
                    onChange={(choice) => setChoice(plan, choice)}
                  />
                  {plan.action === "new" && LOCALIZABLE.has(plan.type) && (
                    <Flex gap="2" align="center">
                      <Checkbox
                        id={`loc-${plan.index}`}
                        checked={plan.localized}
                        disabled={running}
                        onCheckedChange={(checked) =>
                          update(plan.index, (p) =>
                            p.action === "new"
                              ? { ...p, localized: checked === true }
                              : p
                          )
                        }
                      />
                      <Label htmlFor={`loc-${plan.index}`}>
                        Different per language
                      </Label>
                    </Flex>
                  )}
                  {plan.action === "new" &&
                    (plan.type === "reference" ||
                      plan.type === "multiReference") && (
                      <Select<CmsCollection>
                        options={collections.filter(
                          (c) => c.id !== collection.id
                        )}
                        value={collections.find(
                          (c) => c.id === plan.refCollectionId
                        )}
                        placeholder="Refers to collection…"
                        getLabel={(c) => c.name}
                        getValue={(c) => c.id}
                        disabled={running}
                        onChange={(c) =>
                          update(plan.index, (p) =>
                            p.action === "new"
                              ? { ...p, refCollectionId: c.id }
                              : p
                          )
                        }
                      />
                    )}
                </Flex>
              ))}
              {error !== undefined && <Text color="destructive">{error}</Text>}
              {running ? (
                <Button
                  type="button"
                  color="neutral"
                  disabled={stopping}
                  onClick={() => {
                    stop.current = true;
                    setStopping(true);
                  }}
                >
                  {stopping ? "Stopping…" : "Stop after this batch"}
                </Button>
              ) : collection.archived === true ? (
                <Text color="destructive">This collection is archived</Text>
              ) : (
                <Button type="button" onClick={run}>
                  Save fields and import
                </Button>
              )}
            </>
          )}
          {table === undefined && error !== undefined && (
            <Text color="destructive">{error}</Text>
          )}
          {progress !== undefined && (
            <Flex direction="column" gap="1">
              <Text>
                {progress.done} / {progress.total}: {progress.created} new,{" "}
                {progress.updated} updated, {progress.failed} failed
              </Text>
              {progress.messages.length > 200 && (
                <Text color="subtle">
                  …and {progress.messages.length - 200} more
                </Text>
              )}
              {progress.messages.slice(0, 200).map((message, i) => (
                <Text key={i} color="subtle">
                  {message}
                </Text>
              ))}
              {running === false && (
                <Button type="button" onClick={onDone}>
                  Done
                </Button>
              )}
            </Flex>
          )}
        </Flex>
      </ScrollArea>
    </Flex>
  );
};
