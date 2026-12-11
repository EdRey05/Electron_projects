# Demo Recorder recording guide

Use the portable v0.0.2 ZIP in the same offline Sandbox as the Sequence Visualizer synthetic demonstration. The visualizer should already be showing its generated two-read overlay, so the recorded screen contains only local synthetic material.

## Actions in the published demo

1. Open Demo Recorder maximized; select Entire screen and name the recording `synthetic walkthrough`.
2. Keep Balanced quality, microphone Off and Show mouse cursor checked. Start recording and show the countdown.
3. When the recorder minimizes, drag the visualizer position slider briefly.
4. Press Ctrl+Shift+F9 to stop and save. The recorder restores and selects the captured MP4.
5. Scroll to the gallery and preview. Play the recorded clip briefly.
6. Rename it to `synthetic walkthrough demo`.
7. Enter trim Start 2 and End 8 seconds; choose Save trimmed copy. Pause with both the original and new copy in the gallery.

An independent FFmpeg capture records these actual actions at 30fps with the cursor. The final demo uses H.264/yuv420p, CRF 23 and faststart; the GIF is a short excerpt. No private work-computer video is published. This demo does not show microphone hardware, copy/move dialogs or a secure-desktop transition.

The task-local recording_guides/DemoRecorder folder stores the exact guest recording script. Source recordings and verification notes remain in Task 0001/docs and logs/Catalog_006_007 and the external recording run, not in the Git repository.
