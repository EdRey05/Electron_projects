# Third-party components and existing notices

The root MIT license applies to project contributions that can be licensed under it. It does not replace existing copyright/license notices in source, templates, datasets, or bundled dependencies, or grant rights over external company data and services.

Portable builds contain third-party software, including Electron/Chromium, npm dependencies, and, for Python-backed apps, CPython and Python packages. Hub includes RapidOCR and onnxruntime, whose OCR models ship inside the rapidocr wheel. Those components retain their own licenses and notices. Preserve them when redistributing applications, and review the exact locked dependency set for the release you distribute. This file is not an exhaustive dependency-license audit.

Microsoft Word is neither supplied nor licensed by this repository. It is an optional external requirement of Hub's legacy .doc conversion workflow.

Demo recordings and fixtures added to the catalog use generated synthetic data. They do not include patient records, company workbooks, or real instrument runs. FFmpeg is a recording tool used inside the disposable demo guest, not an application dependency shipped in this repository.


GSH's ONNX runtime package also includes app-local Microsoft Visual C++ runtime files (MSVCP140.dll and MSVCP140_1.dll), version14.44.35211.0, extracted from Microsoft's checksum-pinned signed redistributable. Microsoft retains its copyright and license terms; included RTF notices are preserved under the bundled Python runtime's licenses/microsoft-vc directory. The source/version and hashes are recorded in build-tools/msvc-runtime.json and exported build evidence. No system-wide installer is run by the app.

## Demo Recorder: FFmpeg

Demo Recorder bundles the unmodified FFmpeg 9.1 Windows x64 essentials executable distributed by Gyan Doshi, built with libx264 and licensed under GPL version 3 or later. FFmpeg runs as a separate process; the application communicates through command-line arguments and standard input/output. The archive license/README and checksum-pinned provenance are included under resources/tools.

Binary release and corresponding source/build information: https://github.com/GyanD/codexffmpeg/releases/tag/9.1 and https://www.gyan.dev/ffmpeg/builds/ . Upstream FFmpeg source: https://git.ffmpeg.org/ffmpeg.git (release n9.1). FFmpeg license: https://ffmpeg.org/legal.html . This notice does not replace the included license or applicable redistribution obligations. Preserve these materials when redistributing the portable folder.
