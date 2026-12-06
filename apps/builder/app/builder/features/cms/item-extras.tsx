import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  Flex,
  InputField,
  Label,
  Select,
  Separator,
  Text,
  toast,
} from "@webstudio-is/design-system";
import { cmsApi, type ItemVersion, type ScheduleJob } from "./api";
import { localInputToIso } from "./model";
import type { Locale } from "./types";

const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString() : "";

export const ItemSchedule = ({
  itemId,
  locale,
}: {
  itemId: string;
  locale: Locale;
}) => {
  const [jobs, setJobs] = useState<ScheduleJob[]>([]);
  const [type, setType] = useState<"publish" | "unpublish">("publish");
  const [at, setAt] = useState("");
  const [error, setError] = useState<string>();

  const cancelledRef = useRef(false);
  const load = useCallback(async () => {
    const result = await cmsApi.getSchedule(itemId);
    if (cancelledRef.current === false && result.ok) {
      setJobs(result.data.docs);
    }
  }, [itemId]);
  useEffect(() => {
    cancelledRef.current = false;
    load();
    return () => {
      cancelledRef.current = true;
    };
  }, [load]);

  const add = async () => {
    const iso = localInputToIso(at);
    if (iso === undefined) {
      setError("Pick a date and time");
      return;
    }
    const result = await cmsApi.addSchedule(itemId, { type, at: iso, locale });
    if (result.ok === false) {
      setError(
        result.error.errors.map((e) => e.message).join("; ") ||
          result.error.message
      );
      return;
    }
    setError(undefined);
    setAt("");
    load();
  };
  const cancel = async (jobId: string) => {
    const result = await cmsApi.cancelSchedule(itemId, jobId);
    if (result.ok === false) {
      toast.error(result.error.message);
    }
    load();
  };

  return (
    <Flex direction="column" gap="2">
      <Label text="title">Schedule</Label>
      {jobs.map((job) => (
        <Flex key={job.id} gap="2" align="center" justify="between">
          <Text color={job.failed ? "destructive" : "main"}>
            {job.type} {formatDate(job.at)}
            {job.locale ? ` (${job.locale})` : ""}
            {job.failed ? ` failed: ${job.error ?? "unknown error"}` : ""}
          </Text>
          <Button type="button" color="ghost" onClick={() => cancel(job.id)}>
            Cancel
          </Button>
        </Flex>
      ))}
      <Flex gap="2">
        <Select
          options={["publish", "unpublish"] as const}
          value={type}
          onChange={setType}
        />
        <InputField
          type="datetime-local"
          value={at}
          onChange={(event) => setAt(event.target.value)}
        />
      </Flex>
      {error !== undefined && <Text color="destructive">{error}</Text>}
      <Button type="button" color="neutral" onClick={add}>
        Schedule
      </Button>
    </Flex>
  );
};

export const ItemHistory = ({
  itemId,
  locale,
  canRestore,
  onRestored,
}: {
  itemId: string;
  locale: Locale;
  canRestore: boolean;
  onRestored: () => void;
}) => {
  const [versions, setVersions] = useState<ItemVersion[]>();
  useEffect(() => {
    let cancelled = false;
    cmsApi.listVersions(itemId, locale).then((result) => {
      if (cancelled === false && result.ok) {
        setVersions(result.data.docs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [itemId, locale]);

  const restore = async (versionId: string) => {
    if (window.confirm("Restore this version as a draft?") === false) {
      return;
    }
    const result = await cmsApi.restoreVersion(itemId, versionId);
    if (result.ok === false) {
      toast.error(result.error.message);
      return;
    }
    onRestored();
  };

  return (
    <Flex direction="column" gap="2">
      <Separator />
      <Label text="title">History</Label>
      {versions === undefined && <Text color="subtle">Loading…</Text>}
      {versions?.length === 0 && <Text color="subtle">No versions yet.</Text>}
      {versions?.map((entry) => (
        <Flex key={entry.id} gap="2" align="center" justify="between">
          <Text truncate>
            {formatDate(entry.createdAt)} · {entry.version._status ?? "draft"} ·{" "}
            {entry.version.name || "Untitled"}
          </Text>
          {canRestore && (
            <Button
              type="button"
              color="ghost"
              onClick={() => restore(entry.id)}
            >
              Restore as draft
            </Button>
          )}
        </Flex>
      ))}
    </Flex>
  );
};
