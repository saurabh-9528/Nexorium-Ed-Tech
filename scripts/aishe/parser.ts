import crypto from "node:crypto";
import fs from "node:fs";
import type { RawInstitutionRow } from "./types";

const REQUIRED_HEADERS = [
  "aishe_code",
  "name",
  "normalized_name",
  "institution_category",
  "state",
  "district",
  "source_row_number",
  "source_export_date",
];

export function computeSha256(filePath: string): string {
  const hash = crypto.createHash("sha256");
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest("hex").toUpperCase();
}

export function parsePgArray(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "{}") return [];
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return [];
  const inner = trimmed.slice(1, -1);
  if (!inner) return [];

  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  let escape = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (escape) {
      current += ch;
      escape = false;
      continue;
    }
    if (ch === "\\" && inQuotes) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      result.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  result.push(current);
  return result.filter((v) => v.length > 0);
}

/** RFC-4180 compliant CSV parser handling quoted commas, quotes, and embedded newlines. */
export function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      if (row.length > 1 || row[0] !== "") {
        rows.push(row);
      }
      row = [];
      field = "";
    } else if (ch === "\r") {
      // Ignore CR; handle CRLF on LF
    } else {
      field += ch;
    }
  }
  if (inQuotes) {
    throw new Error("Malformed CSV: unterminated quoted field.");
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function nullIfEmpty(val: string | undefined): string | null {
  if (val === undefined) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeExportDateToIso(raw: string | null): string | null {
  if (!raw) return null;
  const dmy = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return null;
}

export function parseInstitutionsCsv(csvContent: string): RawInstitutionRow[] {
  const matrix = parseCsv(csvContent);
  if (matrix.length === 0) return [];
  const headers = matrix[0]!.map((h) => h.trim());
  for (const req of REQUIRED_HEADERS) {
    if (!headers.includes(req)) {
      throw new Error(`Missing required CSV header column: ${req}`);
    }
  }

  const idx = (name: string) => headers.indexOf(name);
  const get = (row: string[], name: string) => {
    const i = idx(name);
    return i >= 0 ? row[i] : undefined;
  };

  const out: RawInstitutionRow[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r]!;
    if (cells.length !== headers.length) {
      throw new Error(`Malformed CSV at line ${r + 1}: expected ${headers.length} columns, got ${cells.length}.`);
    }
    const yearRaw = nullIfEmpty(get(cells, "establishment_year"));
    const parsedYear = yearRaw && /^-?\d+$/.test(yearRaw) ? Number.parseInt(yearRaw, 10) : null;
    const rowNumRaw = nullIfEmpty(get(cells, "source_row_number"));
    out.push({
      aishe_code: nullIfEmpty(get(cells, "aishe_code")),
      name: nullIfEmpty(get(cells, "name")),
      normalized_name: nullIfEmpty(get(cells, "normalized_name")),
      institution_category: nullIfEmpty(get(cells, "institution_category")),
      institution_type: nullIfEmpty(get(cells, "institution_type")),
      management_type: nullIfEmpty(get(cells, "management_type")),
      state: nullIfEmpty(get(cells, "state")),
      district: nullIfEmpty(get(cells, "district")),
      city: nullIfEmpty(get(cells, "city")),
      pin_code: nullIfEmpty(get(cells, "pin_code")),
      university_name: nullIfEmpty(get(cells, "university_name")),
      university_aishe_code: nullIfEmpty(get(cells, "university_aishe_code")),
      university_type: nullIfEmpty(get(cells, "university_type")),
      website_url: nullIfEmpty(get(cells, "website_url")),
      establishment_year: parsedYear,
      location_type: nullIfEmpty(get(cells, "location_type")),
      acronym_candidates: parsePgArray(get(cells, "acronym_candidates")),
      verified_aliases: parsePgArray(get(cells, "verified_aliases")),
      source_name: nullIfEmpty(get(cells, "source_name")),
      source_file: nullIfEmpty(get(cells, "source_file")),
      source_row_number: rowNumRaw ? Number.parseInt(rowNumRaw, 10) : r + 1,
      source_export_date: normalizeExportDateToIso(nullIfEmpty(get(cells, "source_export_date"))),
      validation_status: nullIfEmpty(get(cells, "validation_status")),
      validation_issues: parsePgArray(get(cells, "validation_issues")),
    });
  }
  return out;
}

export function loadReviewCodes(reviewFilePath: string | undefined): Set<string> {
  if (!reviewFilePath || !fs.existsSync(reviewFilePath)) return new Set();
  const content = fs.readFileSync(reviewFilePath, "utf8");
  const rows = parseInstitutionsCsv(content);
  const codes = new Set<string>();
  for (const row of rows) {
    if (row.aishe_code) codes.add(row.aishe_code.toUpperCase());
  }
  return codes;
}

export function verifyManifest(
  inputPath: string,
  actualSha256: string,
  manifestPath: string | undefined
): boolean | null {
  if (!manifestPath) return null;
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest file not found: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    deterministic_sha256?: Record<string, string>;
  };
  const fileName = inputPath.split(/[\\/]/).pop() ?? "";
  const expected = manifest.deterministic_sha256?.[fileName];
  if (!expected) {
    throw new Error(`Manifest missing deterministic_sha256 entry for ${fileName}.`);
  }
  return expected.toUpperCase() === actualSha256.toUpperCase();
}
