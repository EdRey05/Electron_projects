"""Run the fixed v3 waveform pipeline without modifying the source folder."""
import hashlib
import json
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

from .config import parse_args
from .read import read_ab1, write_seq
from .write import write_ab1
from .xlsx import XlsxWriter
from .provenance import processor_identity


def emit_event(event_type: str, **fields):
    """Emit a JSON-line event for the Electron renderer."""
    obj = {"type": event_type, **fields}
    print(json.dumps(obj), flush=True)


# ---------- per-file pipeline ----------

def process_one(src_ab1: Path, out_dir: Path, args, output_name=None) -> dict:
    """Analyze and serialize once; all exports share the final result."""
    from .analysis import analyze
    from .naming import output_stem
    emit_event("file_start", src=str(src_ab1), name=src_ab1.name)
    try:
        trace = read_ab1(src_ab1)
        emit_event("file_loaded", src=str(src_ab1), n_scans=trace.n_scans, n_bases_in=trace.n_bases)
        result = analyze(trace, args)
        name = output_name or output_stem(src_ab1, args)
        out_dir.mkdir(parents=True, exist_ok=True)
        out_ab1 = out_dir / (name + ".ab1")
        out_seq = out_dir / (name + ".seq")
        out_evidence = out_dir / (name + ".evidence.json")
        evidence = None
        if getattr(args,'write_evidence',False):
            if out_evidence.exists():raise ValueError('Evidence output already exists')
            from .evidence import measure_evidence
            evidence=measure_evidence(trace,result.channels,args)
        if out_ab1.exists() or (args.emit_seq and out_seq.exists()):
            raise ValueError("Output already exists; choose a fresh result folder")
        provenance = {**processor_identity(),
                      "source_sha256": hashlib.sha256(src_ab1.read_bytes()).hexdigest(),
                      "call_set": trace.call_set, "base_order": trace.base_order,
                      "clear_range_half_open": result.clear_range,
                      "parameters": {k:str(v) if isinstance(v,Path) else v for k,v in vars(args).items()},
                      **result.diagnostics}
        # Complete and validate in a private staging folder before promoting files.
        with tempfile.TemporaryDirectory(prefix=".trace-", dir=out_dir) as temporary:
            staged = Path(temporary) / out_ab1.name
            # The context model already consumed the display gain before inference.
            write_ab1(staged, trace, result.bases, result.qualities, result.positions,
                      channels=result.channels, clear_range=result.clear_range,
                      set_abi_limits=args.set_abi_limits, p99_target=0,
                      provenance=provenance)
            reread = read_ab1(staged)
            if not (np.array_equal(reread.pb_in, result.bases) and
                    np.array_equal(reread.ploc_in, result.positions) and
                    np.array_equal(reread.qv_in, result.qualities) and
                    all(np.array_equal(reread.channels[k], v) for k,v in result.channels.items()) and
                    all(reread.tags.get(f'DATA{k}') == trace.tags.get(f'DATA{k}') for k in range(1,5))):
                raise ValueError("AB1 round-trip validation failed")
            if args.emit_seq:
                write_seq(staged.with_suffix(".seq"), result.bases, format=args.seq_format,
                          clear_range=result.clear_range if args.seq_range=="clear" else None)
            if evidence is not None:
                evidence['provenance']=provenance
                staged.with_suffix('.evidence.json').write_text(json.dumps(evidence,allow_nan=False),encoding='utf-8')
            staged.rename(out_ab1)
            if args.emit_seq: staged.with_suffix(".seq").rename(out_seq)
            if evidence is not None:staged.with_suffix('.evidence.json').rename(out_evidence)
        pb,qv=result.bases,result.qualities
        row={"src":str(src_ab1),"out":str(out_ab1),"status":"ok",
             "n_bases_in":trace.n_bases,"n_bases_out":len(pb),
             "qv_mean":float(qv.mean()) if len(qv) else 0.,
             "lowest_qv":int(qv.min()) if len(qv) else 0,
             "n_count":int(np.count_nonzero(pb==ord("N"))),
             "q20":int(np.count_nonzero(qv>=20)), "q30":int(np.count_nonzero(qv>=30)),
             "clear_start":result.clear_range[0],"clear_end":result.clear_range[1],
             "context_status":result.diagnostics["context_status"],
             "analysis":result.diagnostics}
        if evidence is not None:
            row['evidence']=str(out_evidence)
            row['evidence_summary']=evidence['summary']
        emit_event("file_done",**{k:v for k,v in row.items() if k!="status"})
        return row
    except Exception as exc:
        emit_event("file_error",src=str(src_ab1),error=str(exc))
        return {"src":str(src_ab1),"status":"error","error":str(exc)}


def write_qc_report(out_dir, results):
    report_path = out_dir / "2-Report.xlsx"
    workbook = XlsxWriter()
    workbook.add_row(["basename", "status", "bases", "mean_qv", "lowest_qv", "n_count",
                      "context_status", "changed_scans"])
    for row in results:
        workbook.add_row_mixed([
            Path(row.get("out", row["src"])).stem, row["status"], row.get("n_bases_out", ""),
            str(round(row["qv_mean"], 1)) if "qv_mean" in row else "",
            row.get("lowest_qv", ""), row.get("n_count", ""), row.get("context_status", ""),
            row.get("analysis", {}).get("changed_scans", ""),
        ])
    workbook.write(report_path)
    return report_path


def main(argv=None) -> int:
    from .naming import plan_batch
    args=parse_args(argv)
    started=time.time()
    in_dir=args.input_dir.resolve();out_dir=args.output_dir.resolve()
    try:
        if not in_dir.is_dir():raise ValueError(f"Input folder not found: {in_dir}")
        processor_identity()
        if (out_dir/"run_manifest.json").exists() or (args.write_qc_report and (out_dir/"2-Report.xlsx").exists()):
            raise ValueError("Previous batch found. Choose a fresh output folder.")
        plan=plan_batch(in_dir,out_dir,args)
        if not plan:raise ValueError("No AB1 inputs found")
    except (ValueError,OSError) as exc:
        emit_event("error",message=str(exc))
        return 2
    out_dir.mkdir(parents=True,exist_ok=True)
    emit_event("run_start",input=str(in_dir),output=str(out_dir))
    parameters={k:str(v) if isinstance(v,Path) else v for k,v in vars(args).items()}
    emit_event("effective_parameters",parameters=parameters)
    emit_event("discovered",n_files=len(plan))
    emit_event("preprocess_planned",enabled=args.preprocess,source_preserved=True,
               names=[{"input":src.name,"output":name+".ab1"} for src,name in plan])
    results=[process_one(src,out_dir,args,name) for src,name in plan]
    manifest={**processor_identity(),"parameters":parameters,"files":results}
    (out_dir/"run_manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf-8")
    counts={status:sum(r["status"]==status for r in results) for status in ("ok","skipped","error")}
    if args.write_qc_report:
        write_qc_report(out_dir,results)
    emit_event("run_done",ok=counts["ok"],skipped=counts["skipped"],errored=counts["error"],
               elapsed_seconds=round(time.time()-started,2))
    return int(counts["error"]>0)


if __name__ == "__main__":
    sys.exit(main())
