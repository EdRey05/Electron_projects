"""Frozen v3 context model. Only measured signals and the input call grid are used."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d, minimum_filter1d
from scipy.special import expit

MODEL_SHA256 = "b52ee8aa53340752688c1de9c9f1e4b69e6de2e6011404eb3c020263d668d162"
MODEL_PATH = Path(__file__).with_name("context.f32")
DYES = "ACGT"
LAYERS = ((12, 8, 5), (12, 12, 5), (12, 12, 5), (12, 12, 5), (1, 12, 1))


@lru_cache(maxsize=1)
def load_layers():
    data = MODEL_PATH.read_bytes()
    if sha256(data).hexdigest() != MODEL_SHA256:
        raise ValueError("Peak Tracer model integrity check failed")
    values = np.frombuffer(data, dtype="<f4")
    layers = []
    offset = 0
    for shape in LAYERS:
        end = offset + int(np.prod(shape))
        weights = values[offset:end].reshape(shape)
        offset = end + shape[0]
        layers.append((weights, values[end:offset, None]))
    if offset != len(values):
        raise ValueError("Unexpected model size")
    return tuple(layers)


def predict(x):
    """Four shared dilated convolutions, SiLU, projection and five-scan mean."""
    for (weights, bias), rate in zip(load_layers(), (1, 2, 4, 8, 1), strict=True):
        radius = rate * (weights.shape[2] // 2)
        padded = np.pad(x, ((0, 0), (0, 0), (radius, radius)))
        windows = np.lib.stride_tricks.sliding_window_view(padded, 2 * radius + 1, axis=-1)
        x = np.einsum("bctk,ock->bot", windows[..., ::rate], weights) + bias
        if radius:
            x *= expit(x)
    windows = np.lib.stride_tricks.sliding_window_view(
        np.pad(x[:, 0], ((0, 0), (2, 2))), 5, axis=-1)
    return 0.8 * np.tanh(windows.mean(axis=-1))


def features(source, signal, positions, quality):
    def normalize(y):
        middle = y[:, positions[400]:positions[750]]
        return y.astype(float) / max(1., np.percentile(middle, 99))

    x, z = normalize(source), normalize(signal)
    scans = np.arange(x.shape[1])
    order = np.interp(scans, positions, np.arange(len(positions)))
    pitch = np.interp(order, np.arange(len(positions) - 1) + .5, np.diff(positions))
    detail = np.abs(x - gaussian_filter1d(x, 1, axis=-1))
    phase = 2 * np.pi * order
    timing = [np.broadcast_to(v, x.shape) for v in (np.cos(phase), np.sin(phase), pitch / 12 - 1)]
    inputs = [x, z, x.sum(0) - x, z.sum(0) - z, gaussian_filter1d(detail, 3, axis=-1), *timing]

    levels = np.sort(z[:, positions], axis=0)
    safe = ((quality > 2) & (levels[-1] > .08) & (levels[-2] < .55 * levels[-1])
            & (source[:, positions].max(0) < 32767) & (np.r_[np.diff(positions), 10] > 3))
    mask = np.interp(scans, positions, minimum_filter1d(safe.astype(float), 3))
    lo, hi = positions[800], positions[min(len(positions) - 1, 999)]
    mask *= np.clip(np.minimum(scans - lo, hi - scans) / 16, 0, 1)
    mask *= source.max(axis=0) < 32767
    return np.stack(inputs, axis=1).astype(np.float32), mask.astype(np.float32)


def correct(signal, positions, mask, delta):
    """Protect all tied dye winners at input call centers after integer rounding."""
    def render(weight):
        return np.clip(np.rint(signal.astype(float) * (1 + weight)), 0, 32767).astype(np.int16)

    def winners(y):
        at = y[:, positions]
        return at == at.max(axis=0)

    adjusted = render(delta * mask)
    bad = positions[np.any(winners(adjusted) != winners(signal), axis=0)]
    if len(bad):
        guard = np.ones(signal.shape[1])
        guard[bad] = 0
        adjusted = render(delta * mask * minimum_filter1d(guard, 15))
    if (not np.array_equal(winners(adjusted), winners(signal))
            or np.any(adjusted[signal == 0])
            or not np.array_equal(adjusted[:, mask == 0], signal[:, mask == 0])):
        raise ValueError("Context model violated protected signal constraints")
    return adjusted


def transform(trace, conditioned):
    """Use the same global display gain and integer grid as the training inputs."""
    keys = [trace.channel_of_base[dye] for dye in DYES]
    source = np.stack([trace.channels[k] for k in keys])
    raw = np.stack([conditioned[k] for k in keys])
    if not np.isfinite(raw).all():
        raise ValueError("Non-finite conditioned trace")
    p99 = float(np.percentile(raw, 99))
    gain = 650. / p99 if p99 > 1 else 1.
    signal = np.clip(np.rint(raw * gain), 0, 32767).astype(np.int16)
    pos, qv = trace.ploc_in, trace.qv_in
    info = dict(display_gain=gain, changed_scans=0)
    if len(pos) <= 810:
        status = "short"
    elif np.any(np.diff(pos) <= 0):
        status = "duplicate_positions"
    elif not np.any(np.convolve((qv > 30).astype(int), np.ones(50, dtype=int), mode="valid") == 50):
        status = "no_quality_streak"
    else:
        x, mask = features(source, signal, pos, qv)
        lo = max(0, int(pos[800]) - 384)
        hi = int(pos[min(999, len(pos) - 1)]) + 384
        delta = np.zeros_like(signal, dtype=np.float32)
        delta[:, lo:hi] = predict(x[:, :, lo:hi])
        if not np.isfinite(delta).all():
            raise ValueError("Non-finite model response")
        new = correct(signal, pos, mask, delta)
        info["changed_scans"] = int(np.any(signal != new, axis=0).sum())
        status = "applied" if info["changed_scans"] else "protected"
        signal = new
    info["context_status"] = status
    return dict(zip(keys, signal, strict=True)), info
