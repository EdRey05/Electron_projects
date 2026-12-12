"""Offline tests for the frozen model, including the packaged resources."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from test_v3_contract import fixture
from peaktrace import context
from peaktrace.abif import Entry, pack_entries
from peaktrace.cli import main
from peaktrace.config import parse_args
from peaktrace.read import Trace, read_ab1


def long_trace():
    pos = np.arange(1020, dtype=np.int32) * 10 + 8
    signal = np.zeros((4, 10210))
    for i in range(4):
        signal[i] = np.interp(np.arange(signal.shape[1]), pos, 600 * (np.arange(len(pos)) % 4 == i))
    return Trace(Path("test.ab1"), channels=dict(enumerate(signal, 9)),
                 tags={"FWO_1": b"ACGT"}, ploc_in=pos,
                 pb_in=np.tile(list(b"ACGT"), 255).astype(np.uint8),
                 qv_in=np.full(len(pos), 40, dtype=np.uint8))


class ContextTests(unittest.TestCase):
    def test_reference_convolutions(self):
        # Reference values from the training implementation in float32.
        x = (np.arange(4*8*73).reshape(4, 8, 73) % 23 - 11).astype("f") / 11
        y = context.predict(x)
        self.assertEqual(y.shape, (4, 73))
        np.testing.assert_allclose(y[0, [0, 1, 8, 20, 36, 51, 68, 72]],
            [-.16588075, -.2260388, -.25394484, -.07805285,
             -.08860632, -.35337588, -.08971533, -.07464172], atol=2e-6)
        self.assertLessEqual(np.abs(y).max(), .8)

    def test_corrupt_model_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "broken.f32"
            path.write_bytes(bytes(2701 * 4))
            with patch.object(context, "MODEL_PATH", path), self.assertRaises(ValueError):
                context.load_layers.__wrapped__()

    def test_late_window_and_quality_boundary(self):
        trace = long_trace()
        trace.qv_in[:] = 30
        trace.qv_in[:49] = 31
        before, info = context.transform(trace, trace.channels)
        self.assertEqual(info["context_status"], "no_quality_streak")
        trace.qv_in[49] = 31
        after, info = context.transform(trace, trace.channels)
        self.assertEqual(info["context_status"], "applied")
        self.assertGreater(info["changed_scans"], 0)
        lo, hi = trace.ploc_in[[800, 999]]
        for ch in before:
            np.testing.assert_array_equal(before[ch][:lo+1], after[ch][:lo+1])
            np.testing.assert_array_equal(before[ch][hi:], after[ch][hi:])

    def test_duplicate_positions_protected(self):
        trace = long_trace()
        trace.ploc_in[900] = trace.ploc_in[899]
        _, info = context.transform(trace, trace.channels)
        self.assertEqual(info["context_status"], "duplicate_positions")

    def test_tied_winners_and_absent_dyes(self):
        signal = np.zeros((4, 31), dtype=np.int16)
        signal[0] = signal[1] = 100
        correction = np.zeros((4, 31), dtype=np.float32)
        correction[0] = .6
        corrected = context.correct(signal, np.array([15]), np.ones(31), correction)
        np.testing.assert_array_equal(corrected[:, 8:23], signal[:, 8:23])
        self.assertFalse(corrected[2:].any())
        self.assertGreater(corrected[0, 0], 100)

    def test_competing_and_clipped_centers(self):
        trace = long_trace()
        signal = np.stack(list(trace.channels.values()))
        signal[1, trace.ploc_in[900]] = 550
        signal[0, trace.ploc_in[944]] = 32767
        _, mask = context.features(signal, signal, trace.ploc_in, trace.qv_in)
        self.assertEqual(mask[trace.ploc_in[900]], 0)
        self.assertEqual(mask[trace.ploc_in[944]], 0)
        self.assertEqual(mask[trace.ploc_in[970]], 1)

    def test_no_legacy_selector(self):
        for opt in ["--no-resolve-peaks", "--resolution-model=v18", "--recall-low-quality"]:
            with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                parse_args(["--input-dir", "input", "--output-dir", "output", opt])

    def test_both_workflows_preserve_input_and_use_same_model(self):
        with tempfile.TemporaryDirectory() as temp, contextlib.redirect_stdout(io.StringIO()):
            root = Path(temp)
            source = root / "input"
            source.mkdir()
            path = source / "sample_A01.ab1"
            fixture(path)
            original = path.read_bytes()
            path.with_suffix(".fa").write_text(">paired.ab1\n")
            outputs = []
            for mode, name in [("--preprocess", "paired"), ("--no-preprocess", "sample")]:
                out = root / name
                args = ["--input-dir", str(source), "--output-dir", str(out), mode]
                self.assertEqual(main(args), 0)
                report = json.loads((out / "run_manifest.json").read_text())
                self.assertEqual(report["context_model_sha256"], context.MODEL_SHA256)
                self.assertEqual(report["files"][0]["context_status"], "short")
                outputs.append(read_ab1(out / (name + ".ab1")))
                self.assertEqual(main(args), 2)
            self.assertEqual(path.read_bytes(), original)
            for ch in outputs[0].channels:
                np.testing.assert_array_equal(outputs[0].channels[ch], outputs[1].channels[ch])

    def test_long_read_through_actual_export(self):
        trace = long_trace()
        positions = trace.ploc_in
        size = len(positions)
        entries = [Entry(b"FWO_", 1, 2, 1, 4, b"ACGT")]
        for number in (1, 2):
            entries.extend([
                Entry(b"PBAS", number, 2, 1, size, bytes(trace.pb_in)),
                Entry(b"PCON", number, 2, 1, size, bytes(trace.qv_in)),
                Entry(b"PLOC", number, 4, 2, size, positions.astype(">i2").tobytes()),
            ])
        for channel, series in trace.channels.items():
            for key in (channel, channel - 8):
                entries.append(Entry(b"DATA", key, 4, 2, len(series), series.astype(">i2").tobytes()))
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()):
            src = Path(folder) / "input"
            dst = Path(folder) / "output"
            src.mkdir()
            (src / "long.ab1").write_bytes(pack_entries(entries))
            self.assertEqual(main(["--input-dir", str(src), "--output-dir", str(dst)]), 0)
            out = read_ab1(dst / "long.ab1")
            meta = json.loads(out.tags["PT181"])
            self.assertEqual(meta["context_model_sha256"], context.MODEL_SHA256)
            self.assertEqual(meta["context_status"], "applied")
            self.assertGreater(meta["changed_scans"], 0)
            for key in ("ploc_in", "pb_in", "qv_in"):
                np.testing.assert_array_equal(getattr(out, key), getattr(trace, key))
            for channel in range(1, 5):
                np.testing.assert_array_equal(out.tags[f"DATA{channel}"], trace.channels[channel + 8])
