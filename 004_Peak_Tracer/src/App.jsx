import React, { useState, useCallback, useEffect } from "react";
import {
  Activity,
  FolderInput,
  FolderOutput,
  Play,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ExternalLink,
} from "lucide-react";

// ---------- design tokens: copper and graphite ----------
const paper = "#D6D5D2";
const ink = "#29292D";
const border = "#A7A5A0";
const panelDark = "#B3461C";        // primary accent
const panelDarkInk = "#FFFFFF";
const teal = "#14745E";             // success / "trace looks good"
const amber = "#94600D";            // warning / mixed-base
const coral = "#B83B38";            // error / process failed
const muted = "#535258";            // secondary text
const inputBg = "#F7F6F3";

// ---------- default settings ----------
const DEFAULT_SETTINGS = {
  mode: "with_preprocess",
};


function loadPersistedMode() {
  if (typeof window === "undefined" || !window.localStorage) return DEFAULT_SETTINGS.mode;
  try {
    const v = window.localStorage.getItem("peaktrace.mode");
    if (v === "with_preprocess" || v === "pt_only") return v;
  } catch (_) {
    // localStorage may be disabled (privacy mode, etc.) — fall back.
  }
  return DEFAULT_SETTINGS.mode;
}
function persistMode(mode) {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem("peaktrace.mode", mode);
  } catch (_) {
    // localStorage may be disabled (privacy mode, etc.) — ignore.
  }
}

// ---------- helpers ----------
function fmtBytes(n) {
  if (!n) return "\u2014";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function lowestQvColor(v) {
  if (v == null) return muted;
  if (v >= 20) return teal;
  if (v >= 10) return amber;
  return coral;
}

// ============================================================
//  APP
// ============================================================
export default function PeakTracer() {
  // ---- input / output folders ----
  const [inputDir, setInputDir] = useState("");
  const [inputFiles, setInputFiles] = useState([]);
  const [outputDir, setOutputDir] = useState("");

  // ---- settings ----
  const [settings, setSettings] = useState({
    ...DEFAULT_SETTINGS,
    mode: loadPersistedMode(),
  });

  // ---- run state ----
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState([]);
  const [logs, setLogs] = useState([]);

  // ---- subscribe to streaming events ----
  useEffect(() => {
    if (!window.api) return;
    const offProgress = window.api.onProgress((msg) => {
      if (msg.type === "error") {
        setLogs((prev) => [...prev, { level: "error", message: msg.message }]);
        return;
      }
      if (msg.type === "file_start") {
        setResults((prev) => {
          const existing = prev.findIndex((r) => r.name === msg.name);
          if (existing >= 0) return prev;
          return [...prev, { name: msg.name, status: "running", message: "Processing\u2026" }];
        });
      } else if (msg.type === "file_done") {
        const name = (msg.src || msg.name || "").split(/[\\/]/).pop();
        setResults((prev) =>
          prev.map((r) =>
            r.name === name
              ? {
                  ...r,
                  status: msg.error ? "error" : "ok",
                  message: msg.error ? `Error: ${msg.error}` : "",
                  outputPath: msg.out || msg.outputPath || null,
                  qc: { n_bases_in: msg.n_bases_in ?? null,
                        n_bases_out: msg.n_bases_out ?? null,
                        qv_mean: msg.qv_mean ?? null,
                        lowest_qv: msg.lowest_qv ?? null,
                        n_count: msg.n_count ?? null },
                  context: msg.context_status,
                }
              : r
          )
        );
      } else if (msg.type === "file_skip") {
        const name = (msg.src || "").split(/[\\/]/).pop();
        setResults((prev) =>
          prev.map((r) =>
            r.name === name ? { ...r, status: "skipped", message: msg.reason || "skipped" } : r
          )
        );
      } else if (msg.type === "file_error") {
        const name = (msg.src || "").split(/[\\/]/).pop();
        setResults((prev) =>
          prev.map((r) =>
            r.name === name ? { ...r, status: "error", message: msg.error || "Error" } : r
          )
        );
      }
    });
    const offLog = window.api.onLog((msg) => {
      setLogs((prev) => [...prev.slice(-200), msg]);   // keep last 200
    });
    return () => {
      offProgress && offProgress();
      offLog && offLog();
    };
  }, []);

  // Ignore stale folder listings after another directory is selected.
  useEffect(() => {
    if (!window.api || !inputDir) return;
    let current = true;
    window.api.listAb1(inputDir).then((files) => {
      if (current) setInputFiles(files);
    });
    return () => { current = false; };
  }, [inputDir]);

  const onPickInput = useCallback(async () => {
    const folder = await window.api.pickInputFolder();
    if (!folder || folder === inputDir) return;
    setInputFiles([]);
    setResults([]);
    setLogs([]);
    setInputDir(folder);
    setOutputDir(folder + "_PT_3.0.0");
  }, [inputDir]);

  const onPickOutput = useCallback(async () => {
    const p = await window.api.pickOutputFolder(outputDir);
    if (p && p !== outputDir) {
      setResults([]);
      setLogs([]);
      setOutputDir(p);
    }
  }, [outputDir]);

  const onRun = useCallback(async () => {
    if (!inputDir || !outputDir || inputFiles.length === 0) return;
    setRunning(true);
    setResults([]);
    setLogs([]);
    try {
      const res = await window.api.runBatch({ inputDir, outputDir, settings });
      if (!res.ok) throw new Error(res.error || res.stderr || "Batch failed");
    } catch (error) {
      setLogs((prev) => [...prev, { level: "error", message: error.message }]);
    } finally {
      setRunning(false);
    }
  }, [inputDir, outputDir, inputFiles, settings]);

  const onReset = useCallback(() => {
    setResults([]);
    setLogs([]);
  }, []);

  // ---- derived ----
  const runnable = !!inputDir && !!outputDir && inputFiles.length > 0 && !running;
  const okCount = results.filter((r) => r.status === "ok").length;
  const errCount = results.filter((r) => r.status === "error").length;
  const doneCount = results.filter((r) => r.status !== "running").length;
  // Progress bar: derive from completed rows.
  const progressPct = inputFiles.length > 0
    ? Math.round((doneCount / inputFiles.length) * 100)
    : 0;

  // ---- render ----
  return (
    <div style={{ background: paper, color: ink, minHeight: "100%", fontFamily: "'IBM Plex Sans', sans-serif" }}>
      <div className="max-w-6xl mx-auto px-6 pt-4 pb-6">
        {/* Header */}
        <div className="flex items-center gap-3 mb-5 border-b pb-4" style={{ borderColor: border }}>
          <div
            style={{ background: panelDark }}
            className="w-11 h-11 rounded-md flex items-center justify-center shrink-0"
          >
            <Activity size={22} color="#FFFFFF" />
          </div>
          <div>
            <h1 className="text-[28px] font-extrabold leading-tight font-display" style={{ color: ink }}>
              Peak Tracer 3.0.0
            </h1>
            <p className="text-xs mt-0.5" style={{ color: muted }}>
              Late-read neural correction &middot; Original calls and QVs retained &middot; Review mixed peaks against the input
            </p>
          </div>
        </div>

        {/* ============================================================ */}
        {/*  2-COLUMN LAYOUT                                              */}
        {/* ============================================================ */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* LEFT COL (narrower): 2 of 5 = 40% */}
          <div className="lg:col-span-2 flex flex-col gap-6">

            {/* ---- 1. INPUT FOLDER ---- */}
            <section>
              <h2 className="text-base font-bold tracking-wide mb-2" style={{ color: ink }}>
                1. Input folder
              </h2>
              <div className="rounded-lg border overflow-hidden" style={{ borderColor: border, background: inputBg }}>
                <div className="p-3 flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inputDir}
                    placeholder="Pick the plate folder\u2026"
                    className="flex-1 px-3 py-2 text-sm rounded border font-mono"
                    style={{ borderColor: border, color: inputDir ? ink : muted, background: "#EBEAE6" }}
                  />
                  <button
                    type="button"
                    className="px-3 py-2 rounded text-sm flex items-center gap-1.5 shrink-0 font-medium"
                    style={{ background: panelDark, color: panelDarkInk }}
                    disabled={running}
                    onClick={onPickInput}
                  >
                    <FolderInput size={14} /> Pick
                  </button>
                </div>
                {inputFiles.length > 0 && (
                  <div className="px-4 py-2 text-xs border-t" style={{ borderColor: border, background: "#EBEAE6" }}>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm" style={{ color: ink }}>
                        {inputFiles.length} file{inputFiles.length === 1 ? "" : "s"}
                      </span>
                      <span style={{ color: muted }}>.ab1</span>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* ---- 2. OUTPUT FOLDER ---- */}
            <section>
              <h2 className="text-base font-bold tracking-wide mb-2" style={{ color: ink }}>
                2. Output folder
              </h2>
              <div className="rounded-lg border overflow-hidden" style={{ borderColor: border, background: inputBg }}>
                <div className="p-3 flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={outputDir}
                    placeholder="Select an output folder"
                    className="flex-1 px-3 py-2 text-sm rounded border font-mono"
                    style={{ borderColor: border, color: outputDir ? ink : muted, background: "#EBEAE6" }}
                  />
                  <button
                    type="button"
                    className="px-3 py-2 rounded text-sm flex items-center gap-1.5 shrink-0 font-medium"
                    style={{ background: panelDark, color: panelDarkInk }}
                    disabled={running}
                    onClick={onPickOutput}
                  >
                    <FolderOutput size={14} /> Pick
                  </button>
                  {outputDir && okCount > 0 && (
                    <button
                      type="button"
                      className="px-2 py-2 rounded text-sm flex items-center gap-1 shrink-0"
                      style={{ borderColor: border, color: muted, background: "#EBEAE6" }}
                      title="Open in Explorer"
                      onClick={() => window.api.openFolder(outputDir)}
                    >
                      <ExternalLink size={13} />
                    </button>
                  )}
                </div>
              </div>
            </section>


            <section>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-base font-bold tracking-wide" style={{ color: ink }}>
                3. Workflow
              </h2>
            </div>
            <div className="flex flex-col gap-2">
              <ModeCard disabled={running}
                selected={settings.mode === "with_preprocess"}
                onClick={() => { persistMode("with_preprocess"); setSettings((s) => ({ ...s, mode: "with_preprocess" })); }}
                title="Preprocessing + PT"
                steps={[
                  "Use companion names for output files",
                  "Run PT on the original traces",
                ]}
              />
              <ModeCard disabled={running}
                selected={settings.mode === "pt_only"}
                onClick={() => { persistMode("pt_only"); setSettings((s) => ({ ...s, mode: "pt_only" })); }}
                title="PT only"
                steps={["Run PT without companion naming"]}
              />
            </div>
            </section>

            {/* ---- 4. RUN (button + status, moved to end of col 1) ---- */}
            <section>
              <h2 className="text-base font-bold tracking-wide mb-2" style={{ color: ink }}>
                4. Run
              </h2>
              <div className="rounded-lg border p-4" style={{ borderColor: border, background: inputBg }}>
                <div className="text-sm mb-3" style={{ color: muted }}>
                  {inputFiles.length === 0
                    ? "Pick an input folder to enable."
                    : running
                    ? `Processing ${Math.min(doneCount + 1, inputFiles.length)} of ${inputFiles.length}\u2026`
                    : doneCount > 0
                    ? `Done \u2014 ${okCount} ok, ${errCount} failed, ${inputFiles.length - doneCount} skipped.`
                    : `Ready \u2014 ${inputFiles.length} file${inputFiles.length === 1 ? "" : "s"} to process.`}
                </div>
                {(running || progressPct > 0) && (
                  <div className="mb-3 h-1.5 rounded-full overflow-hidden" style={{ background: border }}>
                    <div
                      className="h-full transition-all"
                      style={{ width: `${progressPct}%`, background: panelDark }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  className="w-full px-5 py-2.5 rounded-md text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ background: panelDark, color: panelDarkInk }}
                  disabled={!runnable}
                  onClick={onRun}
                >
                  <Play size={14} />
                  {running ? "Running\u2026" : "Run Peak Tracer"}
                </button>
              </div>
            </section>
          </div>

          {/* RIGHT COL (wider): 3 of 5 = 60% — Run log only */}
          <div className="lg:col-span-3 flex flex-col gap-6">

            {/* ---- RUN LOG (per-file table) ---- */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold tracking-wide" style={{ color: ink }}>
                  Run Log
                </h2>
                {(results.length > 0 || logs.length > 0) && (
                  <button
                    type="button"
                    className="text-xs px-2 py-1 rounded"
                    style={{ color: muted, background: inputBg, border: `1px solid ${border}` }}
                    onClick={onReset}
                  >
                    Clear
                  </button>
                )}
              </div>

              {results.length === 0 && logs.length === 0 ? (
                <div
                  className="rounded-lg border-2 border-dashed p-8 text-center text-sm"
                  style={{ borderColor: border, color: muted, background: inputBg }}
                >
                  No files processed yet. Pick an input folder and click <strong>Run</strong>.
                </div>
              ) : (
                <div
                  className="rounded-lg border overflow-hidden"
                  style={{ borderColor: border, background: inputBg }}
                >
                  {/* Sticky header row */}
                  <div
                    className="grid items-center gap-2 px-3 py-2 text-xs font-bold uppercase tracking-wide sticky top-0 z-10"
                    style={{
                      gridTemplateColumns: "minmax(0, 1fr) 56px 64px 54px 40px 82px",
                      color: ink,
                      background: "#F5E0D3",
                      borderBottom: `1px solid ${border}`,
                    }}
                  >
                    <div>File</div>
                    <div className="text-right">Bases</div>
                    <div className="text-right">Mean QV</div>
                    <div className="text-right">Min QV</div>
                    <div className="text-right">N&apos;s</div>
                    <div className="text-right" title="Whether the late-read neural correction changed this trace">Late model</div>
                  </div>

                  <div
                    className="overflow-y-auto"
                    style={{ maxHeight: "min(625px, 70vh)" }}
                  >
                    {/* File rows */}
                    {results.map((r, i) => {
                      const modelStatus = {
                        applied: "Applied",
                        short: "Short read",
                        no_quality_streak: "Low quality",
                        duplicate_positions: "Duplicate",
                        protected: "Protected",
                      }[r.context] || "—";
                      const qvMean = r.qc?.qv_mean;
                      const lowestQv = r.qc?.lowest_qv;
                      const nCount = r.qc?.n_count;
                      const nBasesOut = r.qc?.n_bases_out;
                      const statusIcon =
                        r.status === "ok" ? (
                          <CheckCircle2 size={14} color={teal} className="shrink-0" />
                        ) : r.status === "error" ? (
                          <XCircle size={14} color={coral} className="shrink-0" />
                        ) : (
                          <AlertTriangle size={14} color={muted} className="shrink-0" />
                        );
                      const lqvColor = lowestQvColor(lowestQv);
                      return (
                        <div
                          key={r.name + i}
                          className="grid items-center gap-2 px-3 py-2 text-xs"
                          style={{
                            gridTemplateColumns: "minmax(0, 1fr) 56px 64px 54px 40px 82px",
                            borderTop: i === 0 ? "none" : `1px solid ${border}`,
                          }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {statusIcon}
                            <span className="font-mono truncate" style={{ color: ink }} title={r.message || r.name}>
                              {r.name}
                            </span>
                          </div>
                          <div className="text-right font-mono" style={{ color: nBasesOut != null ? ink : muted }}>
                            {nBasesOut != null ? nBasesOut : "\u2014"}
                          </div>
                          <div className="text-right font-mono" style={{ color: qvMean != null ? ink : muted }}>
                            {qvMean != null ? qvMean.toFixed(1) : "\u2014"}
                          </div>
                          <div
                            className="text-right font-mono font-medium"
                            style={{ color: lqvColor }}
                          >
                            {lowestQv != null ? lowestQv : "\u2014"}
                          </div>
                          <div
                            className="text-right font-mono"
                            style={{ color: nCount == null ? muted : nCount > 0 ? amber : ink }}
                          >
                            {nCount != null ? nCount : "\u2014"}
                          </div>
                          <div className="text-right font-medium" style={{ color: r.context === "applied" ? teal : muted }}>
                            {modelStatus}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Raw log lines (preprocess events, errors) — appended below the table */}
                  {logs.length > 0 && (
                    <div
                      className="font-mono text-[10px] max-h-32 overflow-y-auto"
                      style={{ background: "#29292D", color: "#F1ECE7", borderTop: `1px solid ${border}` }}
                    >
                      {logs.slice(-50).map((l, i) => (
                        <div
                          key={i}
                          className="px-3 py-0.5 truncate"
                          style={{ color: l.level === "error" ? "#FFB4AB" : "#F1ECE7" }}
                          title={l.message}
                        >
                          {l.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                              )}
                            </section>
                          </div>
                        </div>
                      </div>

                    </div>
                  );
                }


function ModeCard({ disabled, selected, onClick, title, steps }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className="text-left p-3 rounded-lg border-2 transition-colors"
      style={{
        borderColor: selected ? panelDark : border,
        background: selected ? "#F5E0D3" : inputBg,
      }}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-sm font-semibold" style={{ color: ink }}>
          {title}
        </span>
        {selected && (
          <CheckCircle2 size={14} color={panelDark} />
        )}
      </div>
      <ol className="text-xs space-y-0.5" style={{ color: muted }}>
        {steps.map((s, i) => (
          <li key={i} className="flex gap-1.5">
            <span style={{ color: panelDark, fontWeight: 600 }}>{i + 1}.</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </button>
  );
}
