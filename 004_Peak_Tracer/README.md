# Peak Tracer 3.0.0

Process Seq7 Sanger chromatograms locally with a fixed late-read neural correction. This is the internal comparison baseline for paired plate testing. Keep the original reads and compare the output alongside the existing reference workflow before relying on it for QC.

## Run a batch

1. Select the folder of Seq7 `.ab1` files. Only files directly inside it are read.
2. Accept the suggested sibling folder ending in `_PT_3.0.0` or choose a fresh destination. Input files stay in place.
3. Choose **Preprocessing + PT** to use matching `.fa`, `.fasta` or naming `.txt` headers for output names. Choose **PT only** to use the AB1 filenames without reading naming headers. Both strip a final well suffix such as `_A01` by default. Conflicting names stop the batch before processing.
4. Select **Run Peak Tracer**. Check individual errors and the **Late model** column. Compare possible mixed peaks to the original trace.

Both workflows use the same processor. There is no engine selector or tuning panel. The [earlier workflow recording](../Images_GIFs_Videos/004_Peak_Tracer.mp4) shows v2.0.2 and its former controls.

## Reading the output

- **AB1** carries the processed signal in DATA9–12. Raw DATA1–4 stay unchanged. The processor uses the complete second call set when available, otherwise the first. Both output call sets carry the selected input bases, positions and QVs. Existing edits in the other call set are not merged. Duplicate call coordinates are retained and prevent neural correction.
- **SEQ** contains the input calls through the last 40-call window averaging at least Q9 by default. For shorter reads the full length is the window. A failing read can have an empty SEQ. The AB1 keeps the full call set. This reporting range is separate from neural eligibility.
- **run_manifest.json** records version, source-code hash, model hash, effective options, file outcomes and neural status. Each processed AB1 also contains processing provenance in the custom PT18 tag, including a source checksum. Keep the manifest with its batch.

| Late model | Meaning |
|---|---|
| Applied | At least one scan changed during neural correction. |
| Short read | At most 810 input calls. |
| Low quality | No streak of 50 consecutive input QVs strictly above 30. |
| Duplicate | Repeated input call coordinates. |
| Protected | No eligible scan changed after masking, rounding and winner checks. |

These statuses describe the neural step. All reads still go through the initial signal conditioning and common display scaling.

## Processing and limits

The first stage estimates local peak width and noise, applies regularized deconvolution and rounds the restored peaks. The model needs this conditioned signal as well as the original. It applies a bounded correction within calls 801–1000 on eligible reads. It does not extend reads, reposition calls, substitute bases or recalibrate QVs. See [Model and validation](MODEL.md) for the weight identity, evidence and remaining risks.

A clearer peak is not proof of a correct sequence. Important secondary signals can become smaller, and the reference processor sometimes leaves reads unchanged. Review ambiguous regions against the source. Keep the current QC process during comparison.

## Command line

From a prepared application folder, use its bundled Python. Omit `--no-preprocess` to use companion naming.

```powershell
.\python-app\runtime\python.exe .\python-app\peaktrace_core.py --input-dir C:\Traces\Seq7 --output-dir C:\Traces\Comparison --no-preprocess
```

Use `--help` for export options. These include `--seq-range full`, `--no-strip-well-id`, `--write-qc-report` and `--write-evidence`. The evidence file is descriptive. It does not change the signal or infer Phred scores. Removed legacy processing options produce a command-line error.

[Windows build and offline verification](BUILD.md)
