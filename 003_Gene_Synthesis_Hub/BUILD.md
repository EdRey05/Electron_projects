# Portable Windows build

The authoritative workflow is the [shared build manual](../build-tools/README.md).

From the repository root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build-tools\Build-Apps.ps1 -Apps 003_Gene_Synthesis_Hub
```

Add other app IDs separated by commas to build them in the same disposable Sandbox. Omit -Apps to build all registered apps. The host needs Windows Sandbox and Git; it does not need a new Node, npm, Python, or uv installation.

The runner installs locked dependencies in separate app environments, reuses download caches, validates and packages the app, exports the portable EXE and folder ZIP plus checksums/logs to Desktop/App_builds, and discards its guest. Run the shared Test-Apps.ps1 against the completed run/output directory for offline artifact checks.

End users extract the ZIP and double-click the application EXE. Keep the folder together and preserve data/ across updates. The single portable EXE is also available; Python-heavy apps start faster from an extracted folder. See the manual for exact versions, validation coverage, migration, and adding future apps.

## Release 2.4.0 · Windows x64

Use the shared Build-Apps.ps1 with -Apps 003_Gene_Synthesis_Hub and Test-Apps.ps1 on the resulting output. Distribute the verified folder ZIP.

Acceptance checks for this release cover these changes. Organizer keeps .seq files in place. Skip Issues leaves existing folders alone, regardless of capitalization. Files added after review wait for the next scan. Order forms and layouts are prepared together. Move previous outputs before saving again. A failed job log write produces a warning without stopping the worker.
