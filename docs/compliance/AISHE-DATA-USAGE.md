# AISHE Data Usage — Commercial Reuse Matrix & Governance Policy

**Status:** `DRAFT — PENDING WRITTEN PERMISSION` (not legal advice)
**Source Dataset:** `dashboard.aishe.gov.in` Excel exports (`27-12-2026`, `73,237` rows)
**Related Audit:** [PHASE-05D-AISHE-LICENSING-AUDIT.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/qa/PHASE-05D-AISHE-LICENSING-AUDIT.md)

---

## 1. Commercial Reuse Evaluation Matrix (Nexorium Ed-Tech)

| # | Intended Use | Status | Source / Basis | Recommended Action |
|---:|---|---|---|---|
| 1 | Internal database storage | **Permission Required** | `aishe.gov.in` restricts reproduction without MoE permission | Obtain written approval before prod import |
| 2 | Student college registration | **Permission Required** | Public/commercial platform use | Obtain written approval |
| 3 | Public searchable institution directory | **Permission Required** | Public republication of AISHE content | Obtain written approval + attribution |
| 4 | College name autocomplete | **Permission Required** | Derivative commercial display | Obtain written approval |
| 5 | Displaying AISHE codes | **Permission Required** *(low factual risk)* | Part of AISHE export | Include in written confirmation request |
| 6 | Displaying institution classifications | **Permission Required** | Part of AISHE export | Include in written confirmation request |
| 7 | Displaying affiliated university names | **Permission Required** | Part of AISHE export | Include in written confirmation request |
| 8 | State and district filtering | **Permission Required** | Part of AISHE export | Include in written confirmation request |
| 9 | Displaying official website links | **Permitted with Caution** *(verify ownership)* | MoE hyperlinking policy notes external links are convenience-only | Never imply endorsement; validate URLs |
| 10 | Data normalization & cleaning | **Permission Required** | Derivative processing | Include in written confirmation request |
| 11 | Creating search aliases / acronyms | **Permission Required** | Derivative processing | Clearly label derived vs official fields |
| 12 | Periodic dataset updates | **Permission Required** | Repeated reproduction | Request ongoing update permission |
| 13 | Commercial platform integration | **Permission Required** | `aishe.gov.in` requires DoHE approval | Written permission mandatory |
| 14 | Public API availability | **Restricted / Permission Required** | Systematic redistribution | Do NOT expose bulk public API |
| 15 | Redistribution of raw Excel files | **Explicitly Restricted** | AISHE policy & internal README | **NEVER** commit or redistribute raw `.xlsx` |
| 16 | Redistribution of processed datasets | **Permission Required** | Derivative redistribution | Do NOT redistribute publicly |
| 17 | Displaying institution logos separately | **Explicitly Restricted** | Third-party trademark/copyright; excluded by GODL too | **NEVER** display without institution license |
| 18 | Representing colleges as platform partners | **Explicitly Restricted** | Non-endorsement / misrepresentation rules | `is_partner = true` **ONLY** with signed agreement |

---

## 2. Recommended Data Governance Policies (Post-Approval)

- **Update Frequency:** Semi-annual or annual check against official AISHE release cycle.
- **Version Tracking:** Record `source_name`, `source_export_date`, SHA-256 checksum, and import run ID in `aishe_import_runs` / audit logs.
- **Duplicate Prevention:** Key on unique `aishe_code`; route near-duplicates to `quarantine/manual_review_required.csv`.
- **Inactive Institutions:** Soft-deactivate (`is_active = false`); never hard-delete records referenced by `student_profiles`.
- **Partner Protection:** Imports must **never** overwrite `is_partner`, `allowed_email_domains`, or `is_manually_curated = true` records.
- **Correction & Removal Requests:** Support verified institution-admin correction tickets and takedown requests with audit trail.
- **Data Accuracy Disclaimer:** Display note that directory entries are reference metadata and may lag official changes.
- **Repository Exclusion:** Keep `raw/`, `processed/`, and `quarantine/` outside Git at all times.
- **Evidence Preservation:** Archive written DoHE permission letters and checksum manifests outside the repo in compliance storage.
