export const MAX_CSV_BYTES = 5_000_000;
export const MAX_CSV_ROWS = 2000;

export type CsvTable = { header: string[]; rows: string[][] };
export class CsvError extends Error {}

/** RFC 4180: quoted values with "" escapes, embedded commas and newlines, CRLF or LF, an optional BOM. */
export const parseCsv = (input: string): CsvTable => {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let started = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field === "") {
      quoted = true;
      started = true;
    } else if (char === ",") {
      record.push(field);
      field = "";
      started = true;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") {
        i++;
      }
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      started = false;
    } else {
      field += char;
      started = true;
    }
  }
  if (quoted) {
    throw new CsvError("A quoted value is not closed");
  }
  if (started || field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const nonEmpty = records.filter(
    (r) => !(r.length === 1 && r[0]!.trim() === "")
  );
  const [header, ...rows] = nonEmpty;
  if (header === undefined) {
    throw new CsvError("The file is empty");
  }
  if (rows.length > MAX_CSV_ROWS) {
    throw new CsvError(`The file has more than ${MAX_CSV_ROWS} rows`);
  }
  return {
    header: header.map((h) => h.trim()),
    rows: rows.map((r) => header.map((_, k) => r[k] ?? "")),
  };
};
