import { txidSchema } from "../../../packages/shared/src/index.js";

export const maxFile = 2 * 1024 * 1024;
export function csvRows(raw: string) {
  const data: { line: number; cells: string[] }[] = [];
  const firstRow = raw.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstRow.includes(";") && !firstRow.includes(",") ? ";" : ",";
  let quoted = false,
    field = "",
    row: string[] = [],
    line = 1,
    first = 1;
  function finish() {
    row.push(field.trim());
    field = "";
    if (row.length > 128) throw Error("Use up to 128 columns.");
  }
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      if (quoted && raw[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted || !field.length) quoted = !quoted;
      else throw Error("Check CSV quoting.");
    } else if (!quoted && c === delimiter) finish();
    else if (c === "\n") {
      if (quoted) field += "\n";
      else {
        finish();
        if (row.some(Boolean)) data.push({ line: first, cells: row });
        row = [];
        first = line + 1;
      }
      line++;
    } else if (c !== "\r") field += c;
    if (data.length > 50000) throw Error("Use up to 50000 CSV records.");
  }
  if (quoted) throw Error("Unclosed CSV field.");
  finish();
  if (row.some(Boolean)) data.push({ line: first, cells: row });
  return data;
}
export function batchInput(raw: string, format: string) {
  const text = raw.replace(/^\uFEFF/, "").trim();
  if (!text || new TextEncoder().encode(text).length > maxFile)
    throw Error("Supply a nonempty list up to 2 MiB.");
  let rows: unknown[];
  if (format === "json" || text.startsWith("[") || text.startsWith("{")) {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw Error("Check the JSON syntax.");
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if ("transactions" in value) value = value.transactions;
      else if ("txids" in value) value = value.txids;
    }
    if (!Array.isArray(value)) throw Error("Expected a JSON array of TXIDs or objects with txid.");
    rows = value.map((v: unknown) =>
      typeof v === "string" ? v : v && typeof v === "object" && "txid" in v ? v.txid : undefined,
    );
  } else if (format === "csv" || /^"?txid"?[,;\r\n]/i.test(text)) {
    const [head, ...data] = csvRows(text);
    const index = head?.cells.findIndex((s) => s.toLowerCase() === "txid") ?? -1;
    if (index < 0) throw Error("Include a txid column in the CSV header.");
    rows = data.map((r) => r.cells[index]);
  } else rows = text.split(/[\s,;]+/);
  if (!rows.length || rows.length > 500) throw Error("Use 1–500 entries per batch.");
  const ids = new Set<string>(),
    invalid: number[] = [],
    duplicates: number[] = [];
  rows.forEach((raw, index) => {
    const id = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (!txidSchema.safeParse(id).success) invalid.push(index + 1);
    else if (ids.has(id)) duplicates.push(index + 1);
    else ids.add(id);
  });
  return { ids: [...ids], invalid, duplicates };
}
export type LogFinding = {
  position: string;
  risk: "HIGH" | "MEDIUM" | "INFO";
  kind: string;
  fragment: string;
};
export function analyzeLog(raw: string, format: string) {
  const matches: LogFinding[] = [];
  let count = 0,
    records = 0;
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.trim() || new TextEncoder().encode(text).length > maxFile)
    throw Error("Choose a nonempty log up to 2 MiB.");
  function inspect(line: string, position: string) {
    records++;
    if (records > 50000) throw Error("Use up to 50000 records.");
    const find = (kind: string, risk: LogFinding["risk"], fragment: string) => {
      count++;
      if (matches.length < 500) matches.push({ position, risk, kind, fragment });
    };
    if (
      /\b(?:authorization|bearer|password|passwd|secret|credential|api[-_ ]?key|(?:access[-_ ]?|refresh[-_ ]?)?token|private[-_ ]?key|seed(?:[-_ ]?phrase)?|spending[-_ ]?key|viewing[-_ ]?key)\b["']?\s*(?:[:=]|\s)\s*\S/i.test(
        line,
      )
    )
      find("Sensitive field", "HIGH", "credential = [hidden]");
    const memo = /\bmemo(?:base64|_text)?\b["']?\s*[:=]\s*\S/i.test(line);
    const address =
      /\b(?:ztestsapling1|zs1|utest1|u1|tex1|textest1)[a-z0-9]{34,}\b|\b(?:t[13]|tm|t2)[a-zA-Z0-9]{30,36}\b/i.test(
        line,
      );
    const txid = /\b[\da-f]{64}\b/i.test(line);
    const order =
      /\b(?:order|invoice|customer|user)(?:[-_ ]?(?:id|ref|number))?\b["']?\s*[:=]\s*\S/i.test(line);
    if (memo) find("Payment memo", "HIGH", "memo = [hidden]");
    if (address) find("Possible Zcash address", "MEDIUM", "address = [hidden]");
    if (txid) find("Possible TXID", "INFO", "64 hex digits · [hidden]");
    if (order && (address || txid || memo))
      find("Order or user linked to payment", "HIGH", "identity [hidden] ↔ payment [hidden]");
  }
  function json(s: string, location: string) {
    try {
      return JSON.parse(s);
    } catch {
      throw Error(`Invalid JSON at ${location}.`);
    }
  }
  if (format === "csv") {
    const [header, ...rows] = csvRows(text);
    if (!header || !rows.length) throw Error("CSV needs a header and data rows.");
    for (const { line, cells } of rows) {
      if (cells.length !== header.cells.length) throw Error(`Column count mismatch at line ${line}.`);
      inspect(cells.map((value, i) => `${header.cells[i]}=${value}`).join(" | "), `Line ${line}`);
    }
  } else if (format === "json") {
    const parsed = json(text, "file");
    const rows = Array.isArray(parsed) ? parsed : (parsed?.records ?? parsed?.logs ?? [parsed]);
    if (!Array.isArray(rows)) throw Error("Expected an array of log records.");
    rows.forEach((row, i) => {
      inspect(JSON.stringify(row), `Record ${i + 1}`);
    });
  } else {
    text.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const position = `Line ${i + 1}`;
      if (format === "ndjson") json(line, position);
      inspect(line, position);
    });
  }
  return { matches, count, records };
}
