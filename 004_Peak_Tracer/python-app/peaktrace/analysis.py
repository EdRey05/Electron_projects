"""Final analysis contract shared by AB1, sequence export and run reports."""
from dataclasses import dataclass,field
import numpy as np
from .resolution import condition_channels
from .context import transform


@dataclass
class AnalysisResult:
    channels: dict
    bases: np.ndarray
    positions: np.ndarray
    qualities: np.ndarray
    clear_range: tuple
    diagnostics: dict=field(default_factory=dict)


def clear_range(qv, threshold=9, window=40):
    """3-prime-only arithmetic-Q window trim; half-open indices.

    Explicit local policy, not a claim of reproducing proprietary ABI limits.
    An entirely failing read has an empty clear range. A short read is assessed
    using its full length rather than silently bypassing the criterion.
    """
    if not len(qv):return 0,0
    if threshold<=0:return 0,len(qv)
    window=min(window,len(qv))
    means=np.convolve(np.asarray(qv,float),np.ones(window)/window,mode='valid')
    passing=np.flatnonzero(means>=threshold)
    return (0,int(passing[-1])+window) if len(passing) else (0,0)


def analyze(trace, args):
    conditioned, diagnostics = condition_channels(trace)
    channels, info = transform(trace, conditioned)
    diagnostics.update(info)
    diagnostics["quality_source"] = "Input call set retained without recalibration"
    return AnalysisResult(
        channels, trace.pb_in.copy(), trace.ploc_in.copy(), trace.qv_in.copy(),
        clear_range(trace.qv_in, args.trim_quality, args.trim_window), diagnostics,
    )
