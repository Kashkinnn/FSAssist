import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, FileSpreadsheet, Lock, Upload } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Select,
  Textarea,
  useToast,
} from "../components/ui";
import {
  exportClientsCsv,
  exportClientsXlsx,
  getSubscriptionStatus,
  importSpreadsheet,
  previewSpreadsheet,
  subscribeStateChange,
} from "../lib/api";
import {
  ColumnMapping,
  DuplicateStrategy,
  ImportPreview,
  SubscriptionStatus,
} from "../types";

const SAMPLE_CSV_CONTENT = `Number,ID Number,IO Date Issued,Notice of FSI,Inspection Team,FSIC Number,FSIC Date Issued,Name of Owner/Representative,Business Name,Mobile Number
#046,ID-2025-950,2025-12-10,Passed,FO2 Dizon / FO1 Ramos,FSIC-25-0310,2025-12-15,Liza Soberano,Hope Wellness Clinic,09175550991
#047,ID-2025-951,2025-12-14,Comply-FSI,SFO1 Bautista,FSIC-25-0311,2025-12-18,Paolo Pascual,Pascual Builders Supply,09185550442`;

export function ExcelPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [csvContent, setCsvContent] = useState(SAMPLE_CSV_CONTENT);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [strategy, setStrategy] =
    useState<DuplicateStrategy>("SkipDuplicates");
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );

  useEffect(() => {
    getSubscriptionStatus().then(setSubscription);
    return subscribeStateChange(() => {
      getSubscriptionStatus().then(setSubscription);
    });
  }, []);

  const handlePreview = async () => {
    const p = await previewSpreadsheet(csvContent);
    setPreview(p);
    setMapping(p.suggested_mapping);
  };

  const handleImport = async () => {
    if (!mapping) return;
    if (!subscription?.is_pro_active) {
      pushToast(
        "error",
        "Pro subscription required to import spreadsheets."
      );
      navigate("/subscription");
      return;
    }
    try {
      const summary = await importSpreadsheet(csvContent, mapping, strategy);
      pushToast(
        "success",
        `Import complete: ${summary.imported_new} added, ${summary.updated_existing} updated, ${summary.skipped_duplicates} skipped.`
      );
      navigate("/");
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleExportCsv = async () => {
    const count = await exportClientsCsv();
    pushToast(
      "success",
      `Exported ${count} client record(s) to BFP_FSAssist_Export.csv`
    );
  };

  const handleExportXlsx = async () => {
    const count = await exportClientsXlsx();
    pushToast(
      "success",
      `Exported ${count} record(s) to formatted BFP_FSIC_Report.xlsx`
    );
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-lg font-bold text-fg">
          Excel (.xlsx &amp; .csv) Import &amp; Export Center
        </h1>
        <p className="text-xs text-muted">
          Transition seamlessly from manual station spreadsheets with tolerant
          BFP column mapping and automatic +1 year expiration derivation
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-fg">
              1. Import Station Spreadsheet (.xlsx / .csv)
            </h2>
            <Badge variant={subscription?.is_pro_active ? "success" : "warn"}>
              {!subscription?.is_pro_active && <Lock className="h-3 w-3" />}
              <span>PRO</span>
            </Badge>
          </div>

          <div className="space-y-2 text-xs">
            <label className="block font-semibold text-fg">
              Paste or Load Station Spreadsheet Rows (CSV / Excel Preview)
            </label>
            <Textarea
              rows={5}
              value={csvContent}
              onChange={(e) => setCsvContent(e.target.value)}
              className="font-mono text-xs"
            />
            <div className="flex justify-end">
              <Button size="sm" variant="secondary" onClick={handlePreview}>
                <Upload className="h-3.5 w-3.5" />
                <span>Preview Columns &amp; Auto-Map Headers</span>
              </Button>
            </div>
          </div>

          {preview && mapping && (
            <div className="space-y-4 rounded-xl border border-border bg-surface-2/40 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-fg">
                  Detected {preview.headers.length} Columns &amp;{" "}
                  {preview.total_rows} Data Row(s)
                </span>
                <Select
                  className="w-56"
                  value={strategy}
                  onChange={(e) =>
                    setStrategy(e.target.value as DuplicateStrategy)
                  }
                >
                  <option value="SkipDuplicates">
                    Skip Duplicate ID / FSIC #
                  </option>
                  <option value="UpdateExisting">
                    Update Existing Records
                  </option>
                  <option value="ImportAsNew">Import All as New Rows</option>
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                {(
                  [
                    ["record_number", "Map Number"],
                    ["id_number", "Map ID Number"],
                    ["business_name", "Map Business Name"],
                    ["owner_name", "Map Owner/Representative"],
                    ["mobile_number", "Map Mobile Number"],
                    ["io_date_issued", "Map IO Date Issued"],
                    ["notice_of_fsi", "Map Notice of FSI"],
                    ["inspection_team", "Map Inspection Team"],
                    ["fsic_number", "Map FSIC Number"],
                    ["fsic_date_issued", "Map FSIC Date Issued"],
                    ["expiration_date", "Map Expiration Date"],
                  ] as [keyof ColumnMapping, string][]
                ).map(([fieldKey, label]) => (
                  <div key={fieldKey}>
                    <label
                      htmlFor={`map-${fieldKey}`}
                      className="mb-1 block text-[11px] font-semibold text-muted"
                    >
                      {label}
                    </label>
                    <Select
                      id={`map-${fieldKey}`}
                      aria-label={label}
                      value={mapping[fieldKey] ?? ""}
                      onChange={(e) =>
                        setMapping({
                          ...mapping,
                          [fieldKey]:
                            e.target.value === ""
                              ? null
                              : Number(e.target.value),
                        })
                      }
                    >
                      <option value="">-- Auto / Blank --</option>
                      {preview.headers.map((h, i) => (
                        <option key={`${h}-${i}`} value={i}>
                          Col {i + 1}: {h}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <Button size="sm" variant="primary" onClick={handleImport}>
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Confirm &amp; Import {preview.total_rows} Record(s)</span>
                  {!subscription?.is_pro_active && (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="font-display text-sm font-bold text-fg">
            2. Export Station Records
          </h2>
          <p className="text-xs text-muted">
            Your data stays 100% local. Both raw CSV backups and formatted BFP
            Excel (.xlsx) exports are always unlocked and free.
          </p>

          <div className="space-y-2.5">
            <Button
              variant="secondary"
              className="w-full justify-between"
              onClick={handleExportCsv}
            >
              <span className="flex items-center gap-2">
                <Download className="h-4 w-4" />
                <span>Export All to Raw .CSV</span>
              </span>
              <Badge variant="success">FREE</Badge>
            </Button>

            <Button
              variant="primary"
              className="w-full justify-between"
              onClick={handleExportXlsx}
            >
              <span className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4" />
                <span>Export BFP Formatted .XLSX</span>
              </span>
              <Badge variant="success">FREE</Badge>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
