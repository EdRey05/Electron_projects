# Sequence Visualizer v1.2.0

Open [index.html](index.html) in a browser. The application reads local files offline.

- Use **Open comparison** to select AB1 chromatograms or one Peak Tracer review bundle. Each selection replaces the previous comparison. **Add reads** appends individual traces, up to five total.
- Choose a reference, enter its base number and click **Go**. The slider moves every panel together. **Align called bases** uses the stored calls to place the traces on a common base axis.
- Drag a panel by its handle to change its position. You can also focus the handle with Tab and press the up or down arrow key. Reordering preserves the selected reference and current position.
- At the bottom, expand **Choose reads to overlay** and select the reads to compare. The overlay uses one color per read for all four dye channels and a common intensity scale for the selected reads. The individual trace panels use one color per dye and their own visible maximum.
- The colored boxes beneath each individual trace show its stored base calls and quality values. Aligned horizontal distances represent base spacing. Two reads with different scan timing may appear aligned at corresponding calls.


## Windows portable release

Run the Windows x64 portable EXE from a writable folder. The release includes Electron and works offline. Start and End jump directly across the read. The quality table summarizes stored values by called base. The overlay shares one intensity scale across the selected reads.

From the repository root, run the following in PowerShell on a Windows Sandbox build host.

```powershell
.\build-tools\Build-Apps.ps1 -Apps 006_Sequence_Visualizer
.\build-tools\Test-Apps.ps1 -BuildOutput <build-run>\output
```

The app uses the repository's pinned Electron and electron-builder versions and its own npm lock. The build guest installs dependencies. The offline test guest loads two fixture traces through the packaged file picker and checks their panels. See the [portable build manual](../build-tools/README.md) for host prerequisites, portable storage and verification.
