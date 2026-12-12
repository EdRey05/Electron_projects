"""Validated command-line configuration for the v3 analysis pipeline."""
import argparse
import math
from pathlib import Path


def parse_args(argv=None):
    p = argparse.ArgumentParser(allow_abbrev=False, prog='peaktrace_core', description='Peak Tracer: fixed context model and retained input calls')
    p.add_argument('--input-dir', required=True, type=Path)
    p.add_argument('--output-dir', required=True, type=Path)
    def boolean(name, default, help, negative=None):
        dest = name.replace('-', '_')
        group = p.add_mutually_exclusive_group()
        group.add_argument('--'+name, dest=dest, action='store_true', help=help)
        group.add_argument(negative or '--no-'+name, dest=dest, action='store_false')
        p.set_defaults(**{dest: default})
    boolean('preprocess', True, 'Use paired naming headers; never edit input')
    boolean('strip-well-id', True, 'Remove final well suffix from output names')
    boolean('emit-seq', True, 'Export the selected sequence range')
    boolean('write-qc-report', False, 'Also write the optional Excel summary')
    boolean('set-abi-limits', True, 'Write the computed clear range to phTR')
    boolean('write-evidence', False, 'Write native signal-evidence diagnostics; never changes calls or QVs')
    p.add_argument('--filename-suffix', default='')
    p.add_argument('--trim-quality', type=float, default=9)
    p.add_argument('--trim-window', type=int, default=40)
    p.add_argument('--seq-format', choices=('plain','abi'), default='plain')
    p.add_argument('--seq-range', choices=('clear','full'), default='clear')
    args = p.parse_args(argv)
    if args.trim_window<1 or not math.isfinite(args.trim_quality) or not 0<=args.trim_quality<=93:p.error('invalid trimming parameters')
    if any(c in args.filename_suffix for c in '/\\:*?"<>|') or args.filename_suffix.endswith(('.', ' ')):
        p.error('filename-suffix must be a safe filename component')
    return args
