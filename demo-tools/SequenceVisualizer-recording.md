# Sequence Visualizer recording guide

Use the shipped v1.2.0 folder ZIP in an offline Windows Sandbox. No app changes or release rebuild are needed for this documentation capture.

## Prepare

1. Generate the deterministic two-read bundle with `New-SequenceVisualizerFixture.ps1 -Output <path>/Synthetic comparison.review.json`.
2. The 400-base reference and variant have two substituted calls (one-based positions 151 and 181), a lower-quality variant interval and generated dye signals. All signals and quality values are synthetic.
3. Extract the complete app ZIP, maximize the window and open the bundle with Open comparison. Keep Align called bases checked.
4. Capture at 30fps with the cursor visible. Encode the final MP4 as H.264/yuv420p with CRF 23 and faststart. Keep the natural interaction timing; trim setup mistakes before the comparison is loaded.

## Actions in the published demo

- Begin with both loaded trace panels and the navigation controls visible.
- Enter reference base 140 and Go; change Zoom from 24 to 36 px/base.
- Scroll just enough to see both traces and their quality-colored base labels.
- Drag the shared position slider; use End, then return to base 140 with Go.
- Scroll down to Quality by called base and Base agreement. The synthetic variant shows two substitutions and 99.34% agreement over bp 100–400.
- Expand Choose reads to overlay; select both traces.
- Scroll until the overlay is fully visible; pan its shared position slider and pause on the two read-color curves.

The final video omits the file-picker preparation and uses continuous original pacing after the bundle is loaded. The GIF is a short excerpt. No biological measurements, private datasets or accuracy claims are included.

## Files

`New-SequenceVisualizerFixture.ps1` is the reusable input generator. The task-local recording_guides/SequenceVisualizer folder also keeps the exact guest capture script and sandbox run configuration. Media processing commands and run paths are recorded in Task 0001/docs and logs/Catalog_006_007.
