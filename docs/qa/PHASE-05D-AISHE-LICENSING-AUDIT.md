# Phase 05D — AISHE Dataset Licensing, Commercial Reuse, Attribution & Publication Readiness Audit

**Date:** `2026-12-29`
**Scope:** Research, evidence collection, and documentation only (zero code edits, zero DB writes, zero imports, zero emails sent)
**Disclaimer:** *This document is an operational compliance research audit, not formal legal advice. Consult qualified Indian IP/data counsel before commercial publication.*

---

## 1. Executive Summary & Final Verdict

- **Licensing Verdict:** **`C. WRITTEN PERMISSION REQUIRED`** *(for the Excel exports downloaded directly from `dashboard.aishe.gov.in`)*
- **Technical Readiness:** **`READY`** *(schema, pipeline, checksums, search, onboarding, standalone/university handling, and atomic approvals verified through `P05C-06`)*
- **Publication Readiness:** **`BLOCKED`** *(do NOT import or publish the `dashboard.aishe.gov.in` Excel exports in production until written commercial-reuse permission is obtained from the Ministry of Education / Department of Higher Education, or an alternative dataset explicitly published under GODL-India on `data.gov.in` is separately verified)*

### Core Evidence Supporting Verdict
While the **Ministry of Education (`education.gov.in`)** main portal follows standard Indian government free-reproduction wording, the **AISHE portal (`aishe.gov.in`) Website Policies** explicitly restrict reproduction and commercial/public use:
- *"Contents on the AISHE website **may not be reproduced, partially or fully, without due permission** from the Ministry of Education."*
- *"General material may be downloaded for personal or reference use without requiring specific prior permission, but **any other proposed commercial or public use is subject to formal approval from the Department of Higher Education**."*
- No dataset-specific GODL-India license file or license header is bundled inside the three downloaded Excel workbooks.

---

## 2. Dataset Provenance & Checksum Verification

**Location:** `C:\Users\karti\Nexorium-QA\datasets\aishe\raw\` (read-only; never modified)
**Source URL:** `https://dashboard.aishe.gov.in/hedirectory/#/hedirectory`
**Export Date:** `27-12-2026` (verified against `DATASET_SUMMARY.json` and live SHA-256 recomputation on `2026-12-29`)

| File | Bytes | Raw Rows | Export Timestamp | SHA-256 (Verified Match) |
|---|---:|---:|---|---|
| `College-ALL COLLEGE.xlsx` | `37,955,713` | `54,620` | `27-12-2026 21:2:12` | `E20076064D69A8E6319D25D757EC41B81C439B781B8E1302AA3A075EA10912F1` |
| `University-ALL UNIVERSITIES.xlsx` | `640,450` | `1,443` | `27-12-2026 21:2:34` | `6B5C761F3A54E09A08126CBDE9164FB7AF7A869C97FB95EA174E7D131E7106D9` |
| `Standalone-ALL STANDALONE.xlsx` | `7,688,734` | `17,174` | `27-12-2026 21:2:45` | `56CDA27A98B5C2988AEE7D86A0813339B3B7059830959E42028CB042192119F1` |
| **Total** | **`46,284,897`** | **`73,237`** | `27-12-2026` | `73,235` validated, `2` quarantined (`S-16728`, `S-17419`) |

---

## 3. Official Policy Sources Consulted (Access Date: `2026-12-29`)

| Source | URL | Key Verified Policy Statement |
|---|---|---|
| AISHE Website Policies | `https://aishe.gov.in/` *(Website Policies)* | Reproduction prohibited without due permission; personal/reference download allowed, commercial/public use subject to formal Department of Higher Education approval; reference-only disclaimer; Indian courts jurisdiction. |
| Ministry of Education | `https://www.education.gov.in/` | Standard free-reproduction policy (accurate, non-derogatory, prominent acknowledgment, excludes third-party copyright). **Note:** Conflict/stricter wording on `aishe.gov.in` governs AISHE specifically until clarified in writing. |
| GODL-India (Gazette) | `https://data.gov.in/` *(F. No. 8(2)/2013-EG-I, Feb 2017)* | Worldwide, royalty-free, non-exclusive license permitting commercial & non-commercial reuse/adaptation with attribution and non-endorsement. **Does NOT automatically apply to `dashboard.aishe.gov.in` exports without explicit attachment.** |
| NDSAP (2012) | `https://dst.gov.in/` / `https://data.gov.in/` | Framework promoting sharing of publicly funded non-sensitive data via OGD (`data.gov.in`); requires dataset publication under OGD/GODL to confer GODL rights. |

---

## 4. Alternative `data.gov.in` Datasets Comparison

- **Finding:** `data.gov.in` hosts historical survey catalogs (e.g., *List of colleges (AISHE Survey)*) published under the Ministry of Education's Statistics Division, which may carry GODL-India **if and only if** explicitly marked on the specific resource page.
- **Limitation:** Live, up-to-date complete directories covering all `54,620` colleges, `1,443` universities, and `17,174` standalone institutions (exported `27-12-2026`) are maintained on `dashboard.aishe.gov.in/hedirectory/#/hedirectory`, **not** as a single confirmed current GODL-India bundle on `data.gov.in`.
- **Rule:** Do **not** transfer an alternative `data.gov.in` dataset's GODL-India license to the `dashboard.aishe.gov.in` Excel files without written confirmation.

---

## 5. Companion Compliance Documents

- Commercial reuse matrix & governance policy: [AISHE-DATA-USAGE.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/compliance/AISHE-DATA-USAGE.md)
- Draft attribution templates (unpublished): [AISHE-ATTRIBUTION-DRAFT.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/compliance/AISHE-ATTRIBUTION-DRAFT.md)
- Draft permission request email (unsent): [AISHE-PERMISSION-REQUEST.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/compliance/AISHE-PERMISSION-REQUEST.md)

---

## 6. Recommended Next Action

1. Keep raw Excel files excluded from Git and do **not** import into production or staging databases yet.
2. Review and send [AISHE-PERMISSION-REQUEST.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/compliance/AISHE-PERMISSION-REQUEST.md) manually (after legal review) to official AISHE/DoHE contacts (`aishe-helpdesk@nic.in`, `support-aishe@nic.in`) requesting written commercial reuse confirmation, **or** verify a specific current `data.gov.in` GODL-India resource ID and import from that licensed source instead.
3. Preserve signed written permission or resource license snapshots in `docs/compliance/` before executing any production AISHE import.
