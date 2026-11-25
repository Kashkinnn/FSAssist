import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { initMemoryDb } from "./db.mjs";
import { list_clients } from "./clients.mjs";
import {
  normalize_excel_date,
  preview_spreadsheet,
  import_spreadsheet,
  export_clients_csv,
} from "./excel.mjs";

test("excel date normalization, fuzzy BFP column auto-mapping, duplicate strategies, and CSV roundtrip (Review Focus #4)", () => {
  // Review Focus #4: Excel serial date numbers and MM/DD/YYYY strings normalize to YYYY-MM-DD
  assert.equal(normalize_excel_date("2025-12-12"), "2025-12-12");
  assert.equal(normalize_excel_date("12/15/2025"), "2025-12-15");
  assert.equal(normalize_excel_date("46003"), "2025-12-12"); // Excel serial for 2025-12-12

  const db = initMemoryDb();
  const today = "2026-11-25";
  const tmpCsv = path.join(os.tmpdir(), `fsassist_test_import_${Date.now()}.csv`);

  fs.writeFileSync(
    tmpCsv,
    "Number,ID Number,IO Date Issues,Notice of FSI,Inspection Team,FSIC Number,FSIC Date Issued,Name of Owner/Representative,Business Name,Mobile Number\n" +
      "#001,ID-100,12/01/2025,Passed,Team Alpha,FSIC-100,46003,Juan Dela Cruz,JDC Trading,09171234567\n",
    "utf8"
  );

  const preview = preview_spreadsheet(tmpCsv);
  assert.equal(preview.suggested_mapping.record_number, 0);
  assert.equal(preview.suggested_mapping.id_number, 1);
  assert.equal(preview.suggested_mapping.io_date_issued, 2);
  assert.equal(preview.suggested_mapping.fsic_date_issued, 6);
  assert.equal(preview.suggested_mapping.owner_name, 7);
  assert.equal(preview.suggested_mapping.business_name, 8);

  const summary1 = import_spreadsheet(
    db,
    tmpCsv,
    preview.suggested_mapping,
    "SkipDuplicates",
    today
  );
  assert.equal(summary1.imported_new, 1);

  // Re-importing with SkipDuplicates must skip the existing ID-100 record
  const summary2 = import_spreadsheet(
    db,
    tmpCsv,
    preview.suggested_mapping,
    "SkipDuplicates",
    today
  );
  assert.equal(summary2.imported_new, 0);
  assert.equal(summary2.skipped_duplicates, 1);

  // Re-importing with UpdateExisting updates the record in place without creating duplicates
  fs.writeFileSync(
    tmpCsv,
    "Number,ID Number,IO Date Issues,Notice of FSI,Inspection Team,FSIC Number,FSIC Date Issued,Name of Owner/Representative,Business Name,Mobile Number\n" +
      "#001,ID-100,12/01/2025,Comply-FSI,Team Bravo,FSIC-100,2025-12-10,Juan Dela Cruz,JDC Trading Updated,09171234567\n",
    "utf8"
  );
  const summary3 = import_spreadsheet(
    db,
    tmpCsv,
    preview.suggested_mapping,
    "UpdateExisting",
    today
  );
  assert.equal(summary3.updated_existing, 1);

  const all = list_clients(db, {}, today);
  assert.equal(all.length, 1);
  assert.equal(all[0].business_name, "JDC Trading Updated");
  assert.equal(all[0].expiration_date, "2026-12-10");

  const outCsv = path.join(os.tmpdir(), `fsassist_test_export_${Date.now()}.csv`);
  const exportedCount = export_clients_csv(all, outCsv);
  assert.equal(exportedCount, 1);
  assert.ok(fs.readFileSync(outCsv, "utf8").includes("JDC Trading Updated"));
});

test("test_intra_file_duplicate_rows_in_single_spreadsheet_import", () => {
  const db = initMemoryDb();
  const today = "2026-11-25";
  const dupCsv = path.join(os.tmpdir(), `fsassist_intra_dup_${Date.now()}.csv`);
  fs.writeFileSync(
    dupCsv,
    "Number,ID Number,IO Date Issues,Notice of FSI,Inspection Team,FSIC Number,FSIC Date Issued,Name of Owner/Representative,Business Name,Mobile Number\n" +
      "#001,ID-200,2025-12-01,Passed,Team A,FSIC-200,2025-12-10,Ana Reyes,Reyes Pharmacy,09171112222\n" +
      "#002,ID-200,2025-12-05,Passed,Team B,FSIC-200,2025-12-12,Ana Reyes,Reyes Pharmacy Duplicate,09171112222\n",
    "utf8"
  );
  const preview = preview_spreadsheet(dupCsv);
  const summary = import_spreadsheet(
    db,
    dupCsv,
    preview.suggested_mapping,
    "SkipDuplicates",
    today
  );
  assert.equal(summary.imported_new, 1);
  assert.equal(summary.skipped_duplicates, 1);
  assert.equal(list_clients(db, {}, today).length, 1);
});

