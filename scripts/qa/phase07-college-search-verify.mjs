#!/usr/bin/env node
/* eslint-disable no-console -- CLI QA harness intentionally prints PASS/FAIL and JSON summaries. */
/**
 * Phase 07 synthetic verification harness for public.search_colleges_ranked().
 *
 * SAFETY:
 *   - Requires an explicit loopback-only disposable database URL of the form
 *     postgresql://postgres@127.0.0.1:<port>/nexorium_phase07_matrix_test
 *     or postgresql://postgres@127.0.0.1:<port>/nexorium_phase07_bench_test.
 *   - It TRUNCATES public.colleges in that disposable database. Never point
 *     this script at staging, production, or a shared database.
 *   - Uses only synthetic data. No Supabase Cloud or network access.
 *
 * Usage (PowerShell):
 *   $env:NEXORIUM_TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:55433/nexorium_phase07_matrix_test"
 *   $env:NEXORIUM_PSQL_PATH = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
 *   node scripts/qa/phase07-college-search-verify.mjs matrix
 *
 *   $env:NEXORIUM_TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:55433/nexorium_phase07_bench_test"
 *   node scripts/qa/phase07-college-search-verify.mjs bench
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const DB_URL = (process.env.NEXORIUM_TEST_DATABASE_URL ?? "").trim();
const PSQL = process.env.NEXORIUM_PSQL_PATH || "psql";
const MODE = process.argv[2] || "matrix";

if (MODE !== "matrix" && MODE !== "bench") {
  console.error("Usage: node scripts/qa/phase07-college-search-verify.mjs <matrix|bench>");
  process.exit(2);
}

const guard =
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d{4,5}\/nexorium_phase07_(matrix|bench)_test$/;
const match = guard.exec(DB_URL);
if (!match) {
  console.error(
    "Refusing to run: NEXORIUM_TEST_DATABASE_URL must be " +
      "postgresql://postgres@127.0.0.1:<port>/nexorium_phase07_matrix_test " +
      "or .../nexorium_phase07_bench_test"
  );
  process.exit(2);
}
if (match[1] !== MODE) {
  console.error(
    `Refusing to run: mode "${MODE}" requires the ..._${MODE}_test database, got ${match[1]}.`
  );
  process.exit(2);
}

function runPsql(sqlText) {
  const res = spawnSync(PSQL, ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", DB_URL], {
    input: sqlText,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error((res.stderr || res.stdout || "psql failed").trim());
  }
  return res.stdout.trim();
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlArray(values) {
  if (!values || values.length === 0) return "ARRAY[]::text[]";
  return `ARRAY[${values.map(sqlLiteral).join(", ")}]::text[]`;
}

// ---------------------------------------------------------------------------
// Matrix mode
// ---------------------------------------------------------------------------

const IDs = {
  c1: "00000000-0000-4000-8000-000000000001",
  c2: "00000000-0000-4000-8000-000000000002",
  c3: "00000000-0000-4000-8000-000000000003",
  c4: "00000000-0000-4000-8000-000000000004",
  c5: "00000000-0000-4000-8000-000000000005",
  c6: "00000000-0000-4000-8000-000000000006",
  c7: "00000000-0000-4000-8000-000000000007",
  c8: "00000000-0000-4000-8000-000000000008",
  c9: "00000000-0000-4000-8000-000000000009",
  c10: "00000000-0000-4000-8000-000000000010",
  c11: "00000000-0000-4000-8000-000000000011",
  c12: "00000000-0000-4000-8000-000000000012",
  c13: "00000000-0000-4000-8000-000000000013",
  c14: "00000000-0000-4000-8000-000000000014",
  c15: "00000000-0000-4000-8000-000000000015",
  c16: "00000000-0000-4000-8000-000000000016",
  c17: "00000000-0000-4000-8000-000000000017",
  c18: "00000000-0000-4000-8000-000000000018",
  c19: "00000000-0000-4000-8000-000000000019",
  c20: "00000000-0000-4000-8000-000000000020",
};

const BASE_RECORDS = [
  { id: IDs.c1, name: "Sunrise Institute of Technology", code: "C-900001", univ: "Alpha Technical University", state: "Synthetic State Alpha", district: "North District", city: "Alpha City", category: "college", instType: "affiliated", mgmt: "private", partner: true, active: true, acronyms: ["SIT"], aliases: ["Sunrise Tech"] },
  { id: IDs.c2, name: "Orchid College of Science", code: "C-900002", univ: "Alpha Technical University", state: "Synthetic State Alpha", district: "North District", city: "Beta City", category: "college", instType: "autonomous", mgmt: "government", partner: false, active: true, acronyms: ["OCS"], aliases: ["Orchid Science College"] },
  { id: IDs.c3, name: "Bluebell Engineering Academy", code: "C-900003", univ: null, state: "Synthetic State Alpha", district: "South District", city: "Gamma City", category: "standalone", instType: "standalone", mgmt: "private", partner: false, active: true, acronyms: ["BEA"], aliases: ["Bluebell Academy", "BEA Legacy"] },
  { id: IDs.c4, name: "Maple-Leaf Institute", normalizedName: "maple leaf institute", code: "C-900004", univ: "Maple Leaf University", state: "Synthetic State Beta", district: "East District", city: "Delta City", category: "university", instType: "deemed", mgmt: "private", partner: false, active: true, acronyms: ["MLI"], aliases: [] },
  { id: IDs.c5, name: "Maplewood Polytechnic", code: "C-900005", univ: null, state: "Synthetic State Beta", district: "East District", city: "Epsilon City", category: "standalone", instType: "affiliated", mgmt: "government", partner: false, active: true, acronyms: ["MWP"], aliases: [] },
  { id: IDs.c6, name: "Cedar Institute", code: "C-900006", univ: "Cedar University", state: "Synthetic State Alpha", district: "North District", city: "Alpha City", category: "college", instType: "affiliated", mgmt: "private", partner: false, active: true, acronyms: ["CI"], aliases: [] },
  { id: IDs.c7, name: "Emerald Valley College of Engineering", code: "C-900007", univ: "Alpha Technical University", state: "Synthetic State Beta", district: "West District", city: "Zeta City", category: "college", instType: "autonomous", mgmt: "private", partner: true, active: true, acronyms: ["EVCE"], aliases: [] },
  { id: IDs.c8, name: "National Institute of Advanced Computing", code: "C-900008", univ: "National Computing University", state: "Synthetic State Gamma", district: "North District", city: "Eta City", category: "college", instType: "deemed", mgmt: "government", partner: false, active: true, acronyms: ["NIAC"], aliases: [] },
  { id: IDs.c9, name: "Quantum Research Institute", code: "C-900009", univ: "Quantum University", state: "Synthetic State Beta", district: "East District", city: "Delta City", category: "university", instType: "deemed", mgmt: "private", partner: false, active: true, acronyms: ["QRI"], aliases: [] },
  { id: IDs.c10, name: "Zephyr Institute of Mathematics", code: "C-900010", univ: "Zephyr University", state: "Synthetic State Alpha", district: "North District", city: "Alpha City", category: "college", instType: "affiliated", mgmt: "government", partner: false, active: true, acronyms: ["ZIM"], aliases: [] },
  { id: IDs.c11, name: "Hidden Inactive College", code: "C-900011", univ: "Hidden University", state: "Synthetic State Alpha", district: "North District", city: "Alpha City", category: "college", instType: "affiliated", mgmt: "private", partner: false, active: false, acronyms: ["HIC"], aliases: [] },
  { id: IDs.c12, name: "Riverview Arts College", code: "C-900012", univ: "Beta State University", state: "Synthetic State Beta", district: "South District", city: "Zeta City", category: "college", instType: "affiliated", mgmt: "private", partner: true, active: true, acronyms: ["RAC"], aliases: [] },
  { id: IDs.c13, name: "Lakeside Commerce College", code: "C-900013", univ: "Beta State University", state: "Synthetic State Beta", district: "South District", city: "Zeta City", category: "college", instType: "affiliated", mgmt: "government", partner: false, active: true, acronyms: ["LCC"], aliases: [] },
  { id: IDs.c14, name: "Summit State University", code: "U-900014", univ: "Summit State University", state: "Synthetic State Alpha", district: "North District", city: "Alpha City", category: "university", instType: "state", mgmt: "government", partner: true, active: true, acronyms: ["SSU"], aliases: [] },
  { id: IDs.c15, name: "Pinnacle Skill Academy", code: "S-900015", univ: null, state: "Synthetic State Gamma", district: "East District", city: "Eta City", category: "standalone", instType: "standalone", mgmt: "private", partner: false, active: true, acronyms: ["PSA"], aliases: [] },
  { id: IDs.c16, name: "Horizon Design School", code: "C-900016", univ: null, state: "Synthetic State Gamma", district: "West District", city: "Theta City", category: "standalone", instType: "standalone", mgmt: "private", partner: false, active: true, acronyms: ["HDS"], aliases: [] },
  { id: IDs.c17, name: "Gamma North College", code: "C-900017", univ: "Gamma University", state: "Synthetic State Gamma", district: "North District", city: "Eta City", category: "college", instType: "affiliated", mgmt: "private", partner: true, active: true, acronyms: ["GNC"], aliases: [] },
  { id: IDs.c18, name: "Alpha West College", code: "C-900018", univ: "Alpha Technical University", state: "Synthetic State Alpha", district: "West District", city: "Alpha City", category: "college", instType: "affiliated", mgmt: "private", partner: false, active: true, acronyms: ["AWC"], aliases: [] },
  { id: IDs.c19, name: "St. Mary's (Autonomous) College", normalizedName: "st mary s autonomous college", code: "C-900019", univ: "Beta State University", state: "Synthetic State Beta", district: "North District", city: "Eta City", category: "college", instType: "autonomous", mgmt: "private", partner: false, active: true, acronyms: ["SMAC"], aliases: [] },
  { id: IDs.c20, name: "Mapleton Community College", code: "C-900020", univ: "Beta State University", state: "Synthetic State Gamma", district: "South District", city: "Theta City", category: "college", instType: "affiliated", mgmt: "government", partner: false, active: true, acronyms: ["MCC"], aliases: [] },
];

for (let i = 1; i <= 60; i += 1) {
  const suffix = String(i).padStart(2, "0");
  BASE_RECORDS.push({
    id: `00000000-0000-4000-8000-${String(100 + i).padStart(12, "0")}`,
    name: `Delta Filler College ${suffix}`,
    code: `C-${910000 + i}`,
    univ: "Delta State University",
    state: "Synthetic State Delta",
    district: "Lake District",
    city: "Lake City",
    category: "college",
    instType: "affiliated",
    mgmt: "private",
    partner: i % 2 === 0,
    active: true,
    acronyms: [],
    aliases: [],
  });
}

const RECORDS = BASE_RECORDS.map((r) => ({
  ...r,
  normalizedName: r.normalizedName ?? r.name.toLowerCase(),
}));
const ACTIVE = RECORDS.filter((r) => r.active);

function compareNameThenId(a, b) {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function expectedFilterIds(filter) {
  return ACTIVE.filter((r) => {
    if (filter.state !== undefined && r.state.toLowerCase() !== filter.state.toLowerCase()) return false;
    if (filter.district !== undefined && r.district.toLowerCase() !== filter.district.toLowerCase()) return false;
    if (filter.city !== undefined && (r.city ?? "").toLowerCase() !== filter.city.toLowerCase()) return false;
    if (filter.category !== undefined && r.category !== filter.category) return false;
    if (filter.instType !== undefined && (r.instType ?? "").toLowerCase() !== filter.instType.toLowerCase()) return false;
    if (filter.mgmt !== undefined && (r.mgmt ?? "").toLowerCase() !== filter.mgmt.toLowerCase()) return false;
    if (filter.univ !== undefined && !(r.univ ?? "").toLowerCase().includes(filter.univ.toLowerCase())) return false;
    if (filter.partner !== undefined && r.partner !== filter.partner) return false;
    return true;
  })
    .sort(compareNameThenId)
    .map((r) => r.id);
}

function seedMatrix() {
  const rows = RECORDS.map((r) => {
    const domains = r.active ? ["private-secret-domain.edu"] : [];
    return `(
      ${sqlLiteral(r.id)}, ${sqlLiteral(r.name)}, ${sqlLiteral(r.normalizedName)},
      ${sqlLiteral(r.code)}, ${sqlLiteral(r.univ)}, ${sqlLiteral(r.state)},
      ${sqlLiteral(r.district)}, ${sqlLiteral(r.city)}, ${r.partner}, ${r.active},
      ${sqlLiteral(r.category)}, ${sqlLiteral(r.instType)}, ${sqlLiteral(r.mgmt)},
      ${sqlArray(r.acronyms)}, ${sqlArray(r.aliases)}, ${sqlArray(domains)}
    )`;
  }).join(",\n");
  runPsql(`
    TRUNCATE public.colleges RESTART IDENTITY CASCADE;
    INSERT INTO public.colleges (
      id, name, normalized_name, aishe_code, university_name, state, district, city,
      is_partner, is_active, institution_category, institution_type, management_type,
      acronym_candidates, verified_aliases, allowed_email_domains
    ) VALUES
    ${rows};
    ANALYZE public.colleges;
  `);
}

function rpc(params = {}) {
  const {
    q = null,
    state = null,
    district = null,
    city = null,
    category = null,
    instType = null,
    mgmt = null,
    univ = null,
    partner = null,
    limit = 20,
    offset = 0,
  } = params;
  const args = [q, state, district, city, category, instType, mgmt, univ, partner, limit, offset]
    .map(sqlLiteral)
    .join(", ");
  const out = runPsql(
    `SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (SELECT * FROM public.search_colleges_ranked(${args})) t;`
  );
  return JSON.parse(out);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameArray(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function rowIds(rows) {
  return rows.map((r) => r.id);
}

function assertIds(rows, expectedIds, label) {
  assert(
    sameArray(rowIds(rows), expectedIds),
    `${label}: expected [${expectedIds.join(", ")}], got [${rowIds(rows).join(", ")}]`
  );
}

function buildMatrixCases() {
  const cases = [];
  const add = (name, fn) => cases.push({ n: cases.length + 1, name, fn });

  add("exact AISHE code (lowercase) fast-path", () => {
    const rows = rpc({ q: "c-900001" });
    assertIds(rows, [IDs.c1], "exact code");
    assert(rows[0].rank_score === 10, `rank_score=${rows[0].rank_score}`);
    assert(Number(rows[0].total_count) === 1, `total=${rows[0].total_count}`);
  });
  add("exact AISHE code (uppercase input)", () => {
    const rows = rpc({ q: "C-900001" });
    assertIds(rows, [IDs.c1], "exact code uppercase");
    assert(rows[0].rank_score === 10, "rank 10");
  });
  add("exact code with matching state and whitespace/case tolerance", () => {
    const rows = rpc({ q: "C-900001", state: "  synthetic state alpha  " });
    assertIds(rows, [IDs.c1], "code + state");
  });
  add("exact code with non-matching dependent district returns empty", () => {
    const rows = rpc({ q: "C-900001", state: "Synthetic State Alpha", district: "South District" });
    assert(rows.length === 0, `expected empty, got ${rows.length}`);
  });
  add("inactive college excluded from exact code lookup", () => {
    const rows = rpc({ q: "C-900011" });
    assert(rows.length === 0, "inactive code must not be returned");
  });

  add("exact name rank 20", () => {
    const rows = rpc({ q: "sunrise institute of technology" });
    assert(rows[0]?.id === IDs.c1, "first row must be c1");
    assert(rows[0]?.rank_score === 20, `rank_score=${rows[0]?.rank_score}`);
  });
  add("exact verified alias rank 30", () => {
    const rows = rpc({ q: "Bluebell Academy" });
    assert(rows[0]?.id === IDs.c3, "first row must be c3");
    assert(rows[0]?.rank_score === 30, `rank_score=${rows[0]?.rank_score}`);
  });
  add("exact normalized name rank 40 (punctuation mismatch in raw name)", () => {
    const rows = rpc({ q: "Maple Leaf Institute" });
    assert(rows[0]?.id === IDs.c4, "first row must be c4");
    assert(rows[0]?.rank_score === 40, `rank_score=${rows[0]?.rank_score}`);
  });
  add("normalized prefix rank 50", () => {
    const rows = rpc({ q: "maplewo" });
    assert(rows[0]?.id === IDs.c5, "first row must be c5");
    assert(rows[0]?.rank_score === 50, `rank_score=${rows[0]?.rank_score}`);
  });
  add("multi-token location match rank 60", () => {
    const rows = rpc({ q: "cedar north" });
    assert(rows[0]?.id === IDs.c6, "first row must be c6");
    assert(rows[0]?.rank_score === 60, `rank_score=${rows[0]?.rank_score}`);
    // Any trailing rows must be lower-priority fuzzy matches, never rank 60.
    assert(rows.slice(1).every((r) => r.rank_score === 100), "unexpected lower-tier match");
  });
  add("multi-token all-in-name match rank 70", () => {
    const rows = rpc({ q: "emerald engineering" });
    assert(rows[0]?.id === IDs.c7, "first row must be c7");
    assert(rows[0]?.rank_score === 70, `rank_score=${rows[0]?.rank_score}`);
  });
  add("acronym match rank 80", () => {
    const rows = rpc({ q: "NIAC" });
    assertIds(rows, [IDs.c8], "acronym");
    assert(rows[0]?.rank_score === 80, `rank_score=${rows[0]?.rank_score}`);
  });
  add("substring match rank 90", () => {
    const rows = rpc({ q: "research" });
    assertIds(rows, [IDs.c9], "substring");
    assert(rows[0]?.rank_score === 90, `rank_score=${rows[0]?.rank_score}`);
  });
  add("fuzzy trigram fallback rank 100", () => {
    const rows = rpc({ q: "zephyr instutute of mathematics" });
    assertIds(rows, [IDs.c10], "fuzzy typo fallback");
    assert(rows[0]?.rank_score === 100, `rank_score=${rows[0]?.rank_score}`);
    assert(Number(rows[0]?.sim_score) > 0.25, `sim_score=${rows[0]?.sim_score}`);
    assert(rows.every((r) => r.rank_score === 100), "all fuzzy rows must be rank 100");
  });
  add("punctuation query is sanitized and still matches", () => {
    const rows = rpc({ q: "St. Mary's (Autonomous)" });
    assert(rows[0]?.id === IDs.c19, "first row must be c19");
    assert(rows[0]?.rank_score === 70, `rank_score=${rows[0]?.rank_score}`);
  });

  add("empty query returns active browse page (limit 20)", () => {
    const rows = rpc({ q: "" });
    const expected = expectedFilterIds({}).slice(0, 20);
    assertIds(rows, expected, "empty query");
    assert(rows.length === 20, `length=${rows.length}`);
    assert(Number(rows[0].total_count) === ACTIVE.length, `total=${rows[0].total_count}`);
  });
  add("whitespace-only query behaves like empty query", () => {
    const rows = rpc({ q: "   " });
    const expected = expectedFilterIds({}).slice(0, 20);
    assertIds(rows, expected, "whitespace query");
    assert(Number(rows[0].total_count) === ACTIVE.length, "total");
  });
  add("SQL-injection-like input is data, table remains intact", () => {
    const rows = rpc({ q: "'); DROP TABLE colleges; --" });
    assert(Array.isArray(rows), "must return rows array");
    const count = runPsql("SELECT count(*) FROM public.colleges;");
    assert(count === String(RECORDS.length), `colleges table count=${count}`);
  });
  add("very long query is handled without error", () => {
    const rows = rpc({ q: "x".repeat(500) });
    assert(Array.isArray(rows) && rows.length <= 20, "long query result invalid");
  });
  add("inactive record is never returned by text search", () => {
    const rows = rpc({ q: "Hidden Inactive College" });
    assert(!rowIds(rows).includes(IDs.c11), "inactive record leaked");
  });

  add("state filter returns only active matching state ordered by name", () => {
    const rows = rpc({ state: "Synthetic State Alpha", limit: 50 });
    const expected = expectedFilterIds({ state: "Synthetic State Alpha" });
    assertIds(rows, expected, "state filter");
    assert(rows.every((r) => Number(r.total_count) === expected.length), "total_count");
  });
  add("state filter is case/whitespace insensitive", () => {
    const rows = rpc({ state: "  SYNTHETIC STATE ALPHA  ", limit: 50 });
    const expected = expectedFilterIds({ state: "Synthetic State Alpha" });
    assertIds(rows, expected, "state case filter");
  });
  add("district filter alone returns all states in district", () => {
    const rows = rpc({ district: "North District", limit: 50 });
    assertIds(rows, expectedFilterIds({ district: "North District" }), "district filter");
  });
  add("dependent state + district filter (Alpha / North)", () => {
    const rows = rpc({ state: "Synthetic State Alpha", district: "North District", limit: 50 });
    assertIds(
      rows,
      expectedFilterIds({ state: "Synthetic State Alpha", district: "North District" }),
      "Alpha/North"
    );
  });
  add("dependent state + district filter (Beta / North)", () => {
    const rows = rpc({ state: "Synthetic State Beta", district: "North District", limit: 50 });
    assertIds(rows, [IDs.c19], "Beta/North");
  });
  add("dependent state + district filter (Gamma / South)", () => {
    const rows = rpc({ state: "Synthetic State Gamma", district: "South District", limit: 50 });
    assertIds(rows, [IDs.c20], "Gamma/South");
  });
  add("city filter is case-insensitive", () => {
    const rows = rpc({ city: "alpha city", limit: 50 });
    assertIds(rows, expectedFilterIds({ city: "Alpha City" }), "city filter");
  });
  add("category=college filter returns computed active set", () => {
    const rows = rpc({ category: "college", limit: 50 });
    const expected = expectedFilterIds({ category: "college" });
    assert(rows.length === 50, `page length=${rows.length}`);
    assertIds(rows, expected.slice(0, 50), "college category page 1");
    assert(Number(rows[0].total_count) === expected.length, `total=${rows[0].total_count}`);
  });
  add("category=university filter", () => {
    const rows = rpc({ category: "university", limit: 50 });
    assertIds(rows, expectedFilterIds({ category: "university" }), "university category");
  });
  add("category=standalone filter and null university rows", () => {
    const rows = rpc({ category: "standalone", limit: 50 });
    assertIds(rows, expectedFilterIds({ category: "standalone" }), "standalone category");
    assert(rows.some((r) => r.university_name === null), "standalone null university expected");
  });
  add("institution_type filter", () => {
    const rows = rpc({ instType: "affiliated", limit: 50 });
    assertIds(rows, expectedFilterIds({ instType: "affiliated" }).slice(0, 50), "inst type page 1");
    assert(Number(rows[0].total_count) === expectedFilterIds({ instType: "affiliated" }).length, "total");
  });
  add("management_type filter", () => {
    const rows = rpc({ mgmt: "government", limit: 50 });
    assertIds(rows, expectedFilterIds({ mgmt: "government" }).slice(0, 50), "mgmt page 1");
    assert(Number(rows[0].total_count) === expectedFilterIds({ mgmt: "government" }).length, "total");
  });
  add("university_name substring filter", () => {
    const rows = rpc({ univ: "alpha technical", limit: 50 });
    assertIds(rows, expectedFilterIds({ univ: "alpha technical" }), "university filter");
  });
  add("is_partner=true filter", () => {
    const rows = rpc({ partner: true, limit: 50 });
    const expected = expectedFilterIds({ partner: true });
    assert(rows.length === Math.min(50, expected.length), `page length=${rows.length}`);
    assertIds(rows, expected.slice(0, 50), "partner true page 1");
    assert(Number(rows[0].total_count) === expected.length, "total");
  });
  add("is_partner=false filter", () => {
    const rows = rpc({ partner: false, limit: 50 });
    const expected = expectedFilterIds({ partner: false });
    assert(rows.length === Math.min(50, expected.length), `page length=${rows.length}`);
    assertIds(rows, expected.slice(0, 50), "partner false page 1");
    assert(Number(rows[0].total_count) === expected.length, "total");
  });
  add("combined state/district/category/partner/text filters", () => {
    const rows = rpc({
      q: "riverview",
      state: "Synthetic State Beta",
      district: "South District",
      category: "college",
      partner: true,
    });
    assertIds(rows, [IDs.c12], "combined");
    assert(rows[0].rank_score === 50, `rank=${rows[0].rank_score}`);
  });
  add("empty directory (state with no colleges) returns empty result", () => {
    const rows = rpc({ state: "Synthetic State Omega" });
    assert(rows.length === 0, `expected empty, got ${rows.length}`);
  });

  const allSorted = expectedFilterIds({});
  add("pagination page 1 limit 3 with stable total_count", () => {
    const rows = rpc({ limit: 3, offset: 0 });
    assertIds(rows, allSorted.slice(0, 3), "page 1");
    assert(rows.every((r) => Number(r.total_count) === ACTIVE.length), "total_count");
  });
  add("pagination page 2 limit 3 is contiguous and disjoint", () => {
    const page1 = rpc({ limit: 3, offset: 0 });
    const page2 = rpc({ limit: 3, offset: 3 });
    assertIds(page2, allSorted.slice(3, 6), "page 2");
    assert(
      page1.every((r) => !page2.some((r2) => r2.id === r.id)),
      "pages overlap"
    );
  });
  add("limit=0 clamps to 1 row", () => {
    const rows = rpc({ limit: 0, offset: 0 });
    assertIds(rows, [allSorted[0]], "limit 0");
    assert(Number(rows[0].total_count) === ACTIVE.length, "total");
  });
  add("limit=999 clamps to 50 rows", () => {
    const rows = rpc({ limit: 999, offset: 0 });
    assert(rows.length === 50, `length=${rows.length}`);
    assertIds(rows, allSorted.slice(0, 50), "limit clamp");
    assert(Number(rows[0].total_count) === ACTIVE.length, "total");
  });
  add("offset past last row returns zero rows (RPC quirk documented)", () => {
    const rows = rpc({ limit: 20, offset: 500 });
    assert(rows.length === 0, `expected 0 rows, got ${rows.length}`);
  });
  add("negative limit/offset clamp to limit 1 offset 0", () => {
    const rows = rpc({ limit: -5, offset: -10 });
    assertIds(rows, [allSorted[0]], "negative clamp");
  });
  add("NULL limit/offset use defaults (20 rows, offset 0)", () => {
    const rows = rpc({ limit: null, offset: null });
    assert(rows.length === 20, `length=${rows.length}`);
    assertIds(rows, allSorted.slice(0, 20), "null defaults");
  });

  add("RPC result column shape exposes only allowed 19 columns", () => {
    const rows = rpc({ limit: 1 });
    assert(rows.length === 1, "need one row");
    const expectedKeys = [
      "id",
      "name",
      "normalized_name",
      "aishe_code",
      "university_name",
      "state",
      "district",
      "city",
      "is_partner",
      "is_active",
      "institution_category",
      "institution_type",
      "management_type",
      "university_aishe_code",
      "website_url",
      "establishment_year",
      "rank_score",
      "sim_score",
      "total_count",
    ];
    assert(
      sameArray(Object.keys(rows[0]), expectedKeys),
      `unexpected keys: ${Object.keys(rows[0]).join(",")}`
    );
  });
  add("private email domains and alias arrays never leak in RPC output", () => {
    const rows = rpc({ q: "bluebell", limit: 50 });
    assert(rows.length > 0, "expected at least one row");
    const serialized = JSON.stringify(rows);
    assert(!serialized.includes("private-secret-domain.edu"), "private domain leaked");
    assert(!serialized.includes("BEA Legacy"), "verified alias leaked");
    assert(!serialized.includes("allowed_email_domains"), "column name leaked");
    assert(!serialized.includes("verified_aliases"), "alias column name leaked");
    assert(!serialized.includes("source_record_identifier"), "provenance leaked");
  });
  add("no-query ordering is deterministic name/id ascending", () => {
    const first = rpc({ limit: 50 });
    const second = rpc({ limit: 50 });
    assertIds(second, rowIds(first), "repeatability");
    for (let i = 1; i < first.length; i += 1) {
      assert(
        compareNameThenId(first[i - 1], first[i]) < 0,
        `ordering violated at ${i}: ${first[i - 1].name} vs ${first[i].name}`
      );
    }
  });
  add("ranked query ordering comparator: rank asc, sim desc, name asc, id asc", () => {
    const rows = rpc({ q: "institute", limit: 50 });
    assert(rows.length > 1, "expected multiple institute matches");
    for (let i = 1; i < rows.length; i += 1) {
      const a = rows[i - 1];
      const b = rows[i];
      let cmp;
      if (a.rank_score !== b.rank_score) cmp = a.rank_score - b.rank_score;
      else if (a.sim_score !== b.sim_score) cmp = b.sim_score - a.sim_score;
      else if (a.name !== b.name) cmp = a.name < b.name ? -1 : 1;
      else cmp = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      assert(cmp <= 0, `ranking order violated at ${i}: ${JSON.stringify([a, b])}`);
    }
  });
  add("partial AISHE code substring search (rank 90, active only)", () => {
    const rows = rpc({ q: "90000", limit: 50 });
    const expected = ACTIVE.filter((r) => r.code.includes("90000"))
      .sort(compareNameThenId)
      .map((r) => r.id);
    assert(rows.length === expected.length, `expected ${expected.length}, got ${rows.length}`);
    assert(
      sameArray([...rowIds(rows)].sort(), [...expected].sort()),
      "partial code matches mismatch"
    );
    assert(rows.every((r) => r.rank_score === 90), "expected rank 90");
  });
  add("query pagination is disjoint with consistent total_count", () => {
    const page1 = rpc({ q: "Delta Filler College", limit: 5, offset: 0 });
    const page2 = rpc({ q: "Delta Filler College", limit: 5, offset: 5 });
    assert(page1.length === 5 && page2.length === 5, "expected 5 rows per page");
    assert(
      Number(page1[0].total_count) === Number(page2[0].total_count) &&
        Number(page1[0].total_count) >= 60,
      `totals differ: ${page1[0].total_count} vs ${page2[0].total_count}`
    );
    assert(
      page1.every((r) => !page2.some((r2) => r2.id === r.id)),
      "query pages overlap"
    );
    const expected = ACTIVE.filter((r) => r.name.startsWith("Delta Filler College"))
      .sort(compareNameThenId)
      .slice(0, 10)
      .map((r) => r.id);
    assertIds([...page1, ...page2], expected, "query pages order");
    assert(page1.concat(page2).every((r) => r.rank_score === 50), "expected prefix rank 50");
  });

  return cases;
}

function runMatrix() {
  seedMatrix();
  const cases = buildMatrixCases();
  let passed = 0;
  const failed = [];
  for (const c of cases) {
    try {
      c.fn();
      passed += 1;
      console.log(`PASS ${String(c.n).padStart(2, "0")}/50 ${c.name}`);
    } catch (err) {
      failed.push({ n: c.n, name: c.name, error: err.message });
      console.log(`FAIL ${String(c.n).padStart(2, "0")}/50 ${c.name}: ${err.message}`);
    }
  }
  console.log(
    `\nPHASE07_MATRIX_SUMMARY ${JSON.stringify({
      total: cases.length,
      passed,
      failed: failed.length,
      datasetRows: RECORDS.length,
      activeRows: ACTIVE.length,
      failures: failed,
    })}`
  );
  if (failed.length > 0) process.exit(1);
}

// ---------------------------------------------------------------------------
// Benchmark mode
// ---------------------------------------------------------------------------

const SIZES = [100, 1000, 10000, 75000, 100000];
const RUNS = 7;

function seedBenchmark(size) {
  runPsql(`
    TRUNCATE public.colleges RESTART IDENTITY CASCADE;
    INSERT INTO public.colleges (
      id, name, normalized_name, aishe_code, university_name, state, district, city,
      is_partner, is_active, institution_category, institution_type, management_type,
      acronym_candidates, verified_aliases, allowed_email_domains
    )
    SELECT
      md5('phase07-bench-' || g)::uuid,
      'Synthetic Institute of Technology ' || lpad(g::text, 6, '0'),
      'synthetic institute of technology ' || lpad(g::text, 6, '0'),
      'C-' || lpad(g::text, 7, '0'),
      'Synthetic University ' || lpad((((g - 1) % 20) + 1)::text, 2, '0'),
      'Synthetic State ' || lpad((((g - 1) % 10) + 1)::text, 2, '0'),
      'District ' || lpad((((g - 1) % 50) + 1)::text, 2, '0'),
      'City ' || lpad((((g - 1) % 100) + 1)::text, 3, '0'),
      (g % 4 = 0),
      true,
      CASE WHEN g % 10 = 0 THEN 'university' WHEN g % 10 IN (1, 2) THEN 'standalone' ELSE 'college' END,
      CASE WHEN g % 3 = 0 THEN 'autonomous' WHEN g % 2 = 0 THEN 'affiliated' ELSE 'deemed' END,
      CASE WHEN g % 4 = 0 THEN 'government' ELSE 'private' END,
      ARRAY['SIT' || g],
      ARRAY['Synth Alias ' || g],
      ARRAY['private-bench.edu']
    FROM generate_series(1, ${size}) AS g;
    ANALYZE public.colleges;
  `);
}

function installLegacyFunction() {
  const migration = fs.readFileSync(
    path.join("supabase", "migrations", "20261229000001_phase07_advanced_college_search.sql"),
    "utf8"
  );
  const start = migration.indexOf(
    "CREATE OR REPLACE FUNCTION public.search_colleges_ranked("
  );
  const endMarker = "$$;";
  const end = migration.indexOf(endMarker, start);
  if (start < 0 || end < 0) {
    throw new Error("Could not extract migration 27 function definition");
  }
  const legacy = migration
    .slice(start, end + endMarker.length)
    .replace(
      "CREATE OR REPLACE FUNCTION public.search_colleges_ranked(",
      "CREATE OR REPLACE FUNCTION public.search_colleges_ranked_legacy("
    );
  runPsql(legacy);
}

function benchParams(size) {
  const mid = Math.ceil(size / 2);
  return {
    exact_code: [
      `c-${String(mid).padStart(7, "0")}`,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      20,
      0,
    ],
    text_state: [
      "synthetic institute technology",
      "Synthetic State 05",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      20,
      0,
    ],
    category_state: [
      null,
      "Synthetic State 03",
      null,
      null,
      "college",
      null,
      null,
      null,
      null,
      20,
      0,
    ],
    state_district: [
      null,
      "Synthetic State 03",
      "District 03",
      null,
      null,
      null,
      null,
      null,
      null,
      20,
      0,
    ],
  };
}

function explainExecutionMs(functionName, args) {
  const sql = `EXPLAIN (ANALYZE, FORMAT JSON) SELECT * FROM ${functionName}(${args
    .map(sqlLiteral)
    .join(", ")});`;
  const out = runPsql(sql);
  const parsed = JSON.parse(out);
  return Number(parsed[0]["Execution Time"]);
}

function percentile(sorted, p) {
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function summarizeRuns(times) {
  const sorted = [...times].sort((a, b) => a - b);
  return {
    median_ms: round2(percentile(sorted, 50)),
    p95_ms: round2(percentile(sorted, 95)),
    min_ms: round2(sorted[0]),
    max_ms: round2(sorted[sorted.length - 1]),
    runs: times.length,
  };
}

async function runConcurrentQueries(size, workers, queriesPerWorker) {
  const params = benchParams(size);
  const queryNames = ["exact_code", "text_state", "category_state", "state_district"];
  const buildScript = (workerIndex) => {
    let script = "";
    for (let i = 0; i < queriesPerWorker; i += 1) {
      const name = queryNames[(i + workerIndex) % queryNames.length];
      const args = params[name].map(sqlLiteral).join(", ");
      script += `SELECT '__Q__';\nEXPLAIN (ANALYZE, FORMAT JSON) SELECT * FROM public.search_colleges_ranked(${args});\n`;
    }
    return script;
  };
  const runWorker = (workerIndex) =>
    new Promise((resolve, reject) => {
      const started = performance.now();
      const child = spawn(PSQL, [
        "-X",
        "-q",
        "-A",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        DB_URL,
      ]);
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", reject);
      child.on("close", (code) => {
        const wallMs = performance.now() - started;
        if (code !== 0) {
          reject(new Error(`worker ${workerIndex} failed: ${stderr || stdout}`));
          return;
        }
        const chunks = stdout
          .split(/^__Q__\s*$/m)
          .map((c) => c.trim())
          .filter(Boolean);
        try {
          const times = chunks.map((chunk) => {
            const parsed = JSON.parse(chunk);
            return Number(parsed[0]["Execution Time"]);
          });
          resolve({ times, wallMs });
        } catch (err) {
          reject(new Error(`worker ${workerIndex} parse failed: ${err.message}`));
        }
      });
      child.stdin.write(buildScript(workerIndex));
      child.stdin.end();
    });

  const wallStart = performance.now();
  const results = await Promise.all(
    Array.from({ length: workers }, (_, index) => runWorker(index))
  );
  const wallMs = performance.now() - wallStart;
  const allTimes = results.flatMap((r) => r.times);
  const summary = summarizeRuns(allTimes);
  return {
    workers,
    queries: allTimes.length,
    wall_ms: round2(wallMs),
    queries_per_second: round2((allTimes.length / wallMs) * 1000),
    server_query_ms: summary,
    worker_wall_ms: {
      min: round2(Math.min(...results.map((r) => r.wallMs))),
      max: round2(Math.max(...results.map((r) => r.wallMs))),
    },
  };
}

async function runBench() {
  installLegacyFunction();
  const engines = {
    legacy_m27: "public.search_colleges_ranked_legacy",
    current_m28_m29: "public.search_colleges_ranked",
  };
  const results = {};
  for (const size of SIZES) {
    const seedStart = performance.now();
    seedBenchmark(size);
    const seedMs = performance.now() - seedStart;
    const params = benchParams(size);
    results[size] = { rows: size, seed_ms: round2(seedMs), queries: {} };
    console.log(`\n=== Dataset ${size.toLocaleString("en-US")} rows (seed ${round2(seedMs)} ms) ===`);
    for (const [queryName, args] of Object.entries(params)) {
      results[size].queries[queryName] = {};
      for (const [engineName, fn] of Object.entries(engines)) {
        // Warmup + measured runs.
        explainExecutionMs(fn, args);
        const times = [];
        for (let i = 0; i < RUNS; i += 1) {
          times.push(explainExecutionMs(fn, args));
        }
        const summary = summarizeRuns(times);
        results[size].queries[queryName][engineName] = summary;
        console.log(
          `${queryName.padEnd(15)} ${engineName.padEnd(15)} median=${summary.median_ms} ms p95=${summary.p95_ms} ms`
        );
      }
    }
  }

  // Confirm exact result correctness at 100k for benchmark queries.
  const lastParams = benchParams(100000);
  const current = "public.search_colleges_ranked";
  const legacy = "public.search_colleges_ranked_legacy";
  const correctness = {};
  for (const [queryName, args] of Object.entries(lastParams)) {
    const argSql = args.map(sqlLiteral).join(", ");
    const currentOut = runPsql(
      `SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (SELECT id, rank_score, total_count FROM ${current}(${argSql})) t;`
    );
    const legacyOut = runPsql(
      `SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (SELECT id, rank_score, total_count FROM ${legacy}(${argSql})) t;`
    );
    const cur = JSON.parse(currentOut);
    const leg = JSON.parse(legacyOut);
    correctness[queryName] = {
      current_rows: cur.length,
      legacy_rows: leg.length,
      ids_equal:
        JSON.stringify(cur.map((r) => r.id)) === JSON.stringify(leg.map((r) => r.id)),
      total_count: cur.length > 0 ? Number(cur[0].total_count) : 0,
    };
  }

  console.log("\n=== Concurrent queries at 100,000 rows (8 workers x 12 queries) ===");
  const concurrent = await runConcurrentQueries(100000, 8, 12);
  console.log(JSON.stringify(concurrent, null, 2));

  const summary = {
    runs_per_query_after_1_warmup: RUNS,
    benchmark: results,
    correctness_at_100k: correctness,
    concurrent_100k: concurrent,
  };
  console.log(`\nPHASE07_BENCH_JSON ${JSON.stringify(summary)}`);
}

if (MODE === "matrix") {
  runMatrix();
} else {
  runBench().catch((err) => {
    console.error(err?.stack || String(err));
    process.exit(1);
  });
}
