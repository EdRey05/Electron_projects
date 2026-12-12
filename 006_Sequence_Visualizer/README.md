# Sequence Visualizer v1.3.0

Compare up to five local Sanger chromatograms on a synchronized base axis. Inspect stored base calls and quality values, review agreement with a chosen reference, and overlay selected reads on a common intensity scale. All processing stays local; no account or upload is involved.

[Watch the synthetic-data demo](../Images_GIFs_Videos/006_Sequence_Visualizer_v1.3.0.mp4) · [Recording guide](../demo-tools/SequenceVisualizer-recording.md)

![Sequence Visualizer comparison](../Images_GIFs_Videos/006_Sequence_Visualizer_v1.3.0.png)

## Open the app and your reads

For Windows, extract the complete portable ZIP into a writable folder and open **Sequence Visualizer.exe**. Keep the resources alongside it. Electron is included; Node and npm are not required. Alternatively, open [index.html](index.html) in a browser while keeping `core.js`, `viewer.js` and `viewer.css` beside it.

Use **Open comparison** to select `.ab1`/`.abi` chromatograms or one JSON bundle with the `peak-tracer-review-v1` format. Each selection replaces the current comparison. **Add reads** appends more traces, up to five total. ABIF input supplies stored calls, peak positions, optional caller quality values and the four analyzed dye channels. Review bundles supply the equivalent arrays. Invalid or inconsistent inputs report an error.

## Navigate and compare

- Choose a reference, enter its one-based base number, and click **Go**. The position slider moves every panel together; **Start** and **End** jump across the read.
- Use **Zoom** to change the number of pixels per base. **Align called bases** places the stored called sequences on a common reference axis; turning it off compares their original call positions. Use consistently oriented reads: there is no reverse-complement control.
- Drag a panel by its handle to change its order. You can also focus its handle with Tab and press the up/down arrow keys. Reordering preserves the reference and current position.
- Colored boxes beneath each trace show its stored calls and quality values. An unavailable quality is distinct from a low score. Individual dye-channel panels use their own visible signal maximum.

## Tables and overlay

The quality table counts the full read's stored qualities in `<10`, `10–19`, `20–29`, `≥30` and unavailable categories. With alignment enabled, the agreement table compares other reads against the reference over **base 100 through the smaller of base 1000 and the reference length**; its heading states the interval. It reports matches, substitutions, insertions, deletions and ambiguous calls rather than treating all disagreements as equivalent.

Expand **Choose reads to overlay** and select the reads of interest. The overlay uses one color per read for all four channels and one shared visible intensity range across the selection. This supports comparing relative signal shapes and amplitudes. Colors in the individual panels identify dyes; colors in the overlay identify reads.

The viewer does not re-basecall signals, repair quality scores, infer a consensus, or establish variant validity. Alignment uses the stored calls and has a 16-million-cell limit per pair. The public demo uses generated signals and invented quality values, not patient or production data.

## Build and validation

From the repository root on a Windows Sandbox build host:

```powershell
.\build-tools\Build-Apps.ps1 -Apps 006_Sequence_Visualizer
.\build-tools\Test-Apps.ps1 -BuildOutput <build-run>\output
```

The app follows the shared pinned Electron toolchain and independent npm lock. Dependencies are installed inside the disposable build guest. The offline packaged check opens a synthetic two-read fixture and verifies its rendered panels, including after relocation of the extracted folder. See the [portable build manual](../build-tools/README.md).

## Changes in 1.3.0

Missing quality scores display as unavailable. A supplied nonempty quality array must have one integer score or null per call. Extra channels do not affect the scale. A rejected alignment or invalid jump preserves the current view.
