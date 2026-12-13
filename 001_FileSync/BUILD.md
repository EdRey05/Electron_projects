
## Release 1.1.0 · Windows x64

Run Build-Apps.ps1 with -Apps 001_FileSync and Test-Apps.ps1 against that build. Verify the extracted ZIP after relocation.

Regression checks cover the following changes. A confirmed Sync records initially matching files and clears history for files missing on both sides. Run can therefore be available even with no copies pending. Conflicting filename capitalization stops analysis. Each job expires only its own trash. Keep the state database and any adjacent .journal together after interruption.
