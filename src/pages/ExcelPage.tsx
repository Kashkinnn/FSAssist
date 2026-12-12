import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Download,
  FileSpreadsheet,
  FolderOpen,
  Lock,
  Upload,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Textarea,
  useToast,
} from "../components/ui";
import {
  getStationExportMeta,
  getSubscriptionStatus,
  importSpreadsheet,
  pickSpreadsheetFile,
  previewSpreadsheet,
  promptAndExportCsv,
  promptAndExportXlsx,
  saveStationExportMeta,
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

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [csvContent, setCsvContent] = useState(SAMPLE_CSV_CONTENT);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [strategy, setStrategy] =
    useState<DuplicateStrategy>("SkipDuplicates");
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );
  const [province, setProvince] = useState("");
  const [municipality, setMunicipality] = useState("");

  useEffect(() => {
    getSubscriptionStatus().then(setSubscription);
    getStationExportMeta().then((m) => {
      setProvince(m.province);
      setMunicipality(m.municipality);
    });
    return subscribeStateChange(() => {
      getSubscriptionStatus().then(setSubscription);
    });
  }, []);

  const handleBrowseFile = async () => {
    try {
      const picked = await pickSpreadsheetFile();
      if (!picked) return;
      setSelectedFilePath(picked);
      const p = await previewSpreadsheet(picked);
      setPreview(p);
      setMapping(p.suggested_mapping);
      pushToast(
        "info",
        `Loaded ${p.total_rows} row(s) from ${picked}. Verify column matches below.`
      );
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handlePreview = async () => {
    try {
      const source = selectedFilePath || csvContent;
      const p = await previewSpreadsheet(source);
      setPreview(p);
      setMapping(p.suggested_mapping);
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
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
      const source = selectedFilePath || csvContent;
      const summary = await importSpreadsheet(source, mapping, strategy);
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
    try {
      await saveStationExportMeta({ province, municipality });
      const res = await promptAndExportCsv();
      if (!res.cancelled && res.path) {
        pushToast(
          "success",
          `Exported ${res.count} record(s) to ${res.path}`
        );
      }
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleExportXlsx = async () => {
    try {
      await saveStationExportMeta({ province, municipality });
      const res = await promptAndExportXlsx();
      if (!res.cancelled && res.path) {
        pushToast(
          "success",
          `Exported ${res.count} record(s) to ${res.path}`
        );
      }
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-fg">
          Spreadsheet Import &amp; Export
        </h1>
        <p className="mt-0.5 text-sm text-muted">
          Import existing station Excel (.xlsx) or .CSV files and export all
          records to a folder of your choice anytime
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="space-y-4 p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-fg">
              1. Import Spreadsheet (.xlsx or .csv)
            </h2>
            <Badge variant={subscription?.is_pro_active ? "success" : "warn"}>
              {!subscription?.is_pro_active && <Lock className="h-3 w-3" />}
              <span>PRO</span>
            </Badge>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-2/40 p-3.5 text-sm">
            <div>
              <div className="font-semibold text-fg">
                {selectedFilePath
                  ? `Selected File: ${selectedFilePath}`
                  : "Choose an Excel (.xlsx) or CSV (.csv) file from your computer"}
              </div>
              <div className="text-xs text-muted">
                Columns are automatically matched and missing expiration dates
                default to Date Issued + 1 year.
              </div>
            </div>
            <div className="flex items-center gap-2">
              {selectedFilePath && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedFilePath(null)}
                >
                  Clear File
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={handleBrowseFile}>
                <FolderOpen className="h-4 w-4 text-accent" />
                <span>Browse File...</span>
              </Button>
            </div>
          </div>

          {!selectedFilePath && (
            <div className="space-y-2 text-sm">
              <label className="block text-xs font-semibold text-fg">
                Or Paste CSV Rows Directly
              </label>
              <Textarea
                rows={5}
                value={csvContent}
                onChange={(e) => setCsvContent(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
          )}

          <div className="flex justify-end">
            <Button size="md" variant="secondary" onClick={handlePreview}>
              <Upload className="h-4 w-4" />
              <span>Preview &amp; Match Columns</span>
            </Button>
          </div>

          {preview && mapping && (
            <div className="space-y-4 rounded-xl border border-border bg-surface-2/40 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-fg">
                  Found {preview.headers.length} Columns &amp;{" "}
                  {preview.total_rows} Data Row(s)
                </span>
                <Select
                  className="w-60"
                  value={strategy}
                  onChange={(e) =>
                    setStrategy(e.target.value as DuplicateStrategy)
                  }
                >
                  <option value="SkipDuplicates">
                    Skip Duplicate ID / Certificate #
                  </option>
                  <option value="UpdateExisting">
                    Update Existing Records
                  </option>
                  <option value="ImportAsNew">Import All as New Rows</option>
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                {(
                  [
                    ["record_number", "Record Number (NO.)"],
                    ["id_number", "ID Number"],
                    ["business_name", "Business Name / Establishment"],
                    ["address", "Address"],
                    ["owner_name", "Owner / Contact Person"],
                    ["mobile_number", "Contact / Mobile Number"],
                    ["occupancy_type", "Nature / Type of Business"],
                    ["io_date_issued", "Latest Date of Inspection / IO"],
                    ["notice_of_fsi", "Notice of FSI"],
                    ["inspection_team", "Inspection Team"],
                    ["fsic_number", "Latest FSIC Number"],
                    ["fsic_date_issued", "Date of FSIC Issued"],
                    ["expiration_date", "Expiration Date"],
                    ["notes", "Remarks"],
                  ] as [keyof ColumnMapping, string][]
                ).map(([fieldKey, label]) => (
                  <div key={fieldKey}>
                    <label
                      htmlFor={`map-${fieldKey}`}
                      className="mb-1 block text-xs font-semibold text-muted"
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
                <Button size="md" variant="primary" onClick={handleImport}>
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Import {preview.total_rows} Record(s)</span>
                  {!subscription?.is_pro_active && (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>
          )}
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="font-display text-base font-bold text-fg">
            2. Export Station Records (BFP Annex A &amp; B)
          </h2>
          <p className="text-sm text-muted">
            Exports follow the official BFP format with{" "}
            <strong>ANNEX A (FOR LGU)</strong> and{" "}
            <strong>ANNEX B (FOR FSES OPFM)</strong> sheets. Clicking either
            button opens a Save-As window so you choose where to save.
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <label
                htmlFor="export-province"
                className="mb-1 block text-xs font-semibold text-fg"
              >
                Province (Column B)
              </label>
              <Input
                id="export-province"
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                placeholder="e.g. CEBU"
              />
            </div>
            <div>
              <label
                htmlFor="export-municipality"
                className="mb-1 block text-xs font-semibold text-fg"
              >
                City / Municipality (Column C)
              </label>
              <Input
                id="export-municipality"
                value={municipality}
                onChange={(e) => setMunicipality(e.target.value)}
                placeholder="e.g. Asturias"
              />
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <Button
              variant="secondary"
              className="w-full justify-between"
              onClick={handleExportCsv}
            >
              <span className="flex items-center gap-2">
                <Download className="h-4 w-4" />
                <span>Export as .CSV File</span>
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
                <span>Export as Excel (.XLSX)</span>
              </span>
              <Badge variant="success">FREE</Badge>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
