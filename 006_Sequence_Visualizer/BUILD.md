# Sequence Visualizer build checks

## Release 1.3.0 · Windows x64

Use the shared Build-Apps.ps1 with -Apps 006_Sequence_Visualizer and Test-Apps.ps1 on the resulting output. Distribute the verified folder ZIP.

Acceptance checks for this release cover these changes. Missing quality scores display as unavailable. A supplied nonempty quality array must have one integer score or null per call. Extra channels do not affect the scale. A rejected alignment or invalid jump preserves the current view.
