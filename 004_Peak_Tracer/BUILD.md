# Build Peak Tracer 3.0.0 for Windows x64

Use the [shared Windows Sandbox workflow](../build-tools/README.md) from the repository root. Enable Windows Sandbox and its CLI first. The guest installs the pinned tools and stages a self-contained Python runtime. Do not install application dependencies on the host for a release build.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build-tools\Build-Apps.ps1 -Apps 004_Peak_Tracer
```

For a recipe-only check add `-PrepareOnly`. A completed build exports logs, checksums, an EXE and a folder ZIP under the run directory in Desktop\App_builds. Use the actual run's output directory for offline checks.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build-tools\Test-Apps.ps1 -BuildOutput "<run-directory>\output"
```

## Required resources and checks

- Keep package.json, the two root version fields in package-lock.json and the Python processor version at 3.0.0. Dependency locks are committed separately. No install or training runs at application launch.
- electron-builder.json copies the Python modules, CLI, requirements files, standalone runtime and `python-app/peaktrace/context.f32` outside the ASAR. The model travels with the code. Never substitute an archived predictions ZIP. [Expected hash and format](MODEL.md).
- The existing scientific dependencies suffice. No PyTorch, GPU or online inference service is needed in the packaged app. The resource hash check must pass for short reads as well.
- Validation runs the three tracked `test_v3_*.py` suites. Clean offline smoke tests run all 27 contracts against the relocated packaged Python modules, including reference convolution, model integrity, a long synthetic AB1 export, the two naming modes and evidence checks.
- Record artifact SHA-256 values and matching clean-test results for both formats. For product acceptance also process a fresh paired plate and compare the saved AB1 data and manifest with the original input and reference output.

The current version is a source checkpoint for internal comparison. A source test pass does not establish that a particular EXE or ZIP has passed offline checks.
