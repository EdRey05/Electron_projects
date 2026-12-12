# Peak Tracer 3.0.0 model

The frozen resource is [context.f32](python-app/peaktrace/context.f32). The processor checks the SHA-256 digest before starting a batch. A missing or invalid file stops processing. There is no network service, runtime training or alternative model.

| Property | Fixed value |
|---|---|
| SHA-256 | `b52ee8aa53340752688c1de9c9f1e4b69e6de2e6011404eb3c020263d668d162` |
| Resource | 2,701 little-endian float32 parameters, 10,804 bytes, weights then biases per layer |
| Source | Full-context experiment, plate 17 held out, seed 13517 |
| Fit | 3,719 eligible patches available, 128 optimizer steps, batch size 12 |
| Runtime | CPU, NumPy and SciPy, no training framework |

## What the model sees

[Conditioning](python-app/peaktrace/resolution.py) supplies the same fixed signal representation used in training. It includes common display scaling to a 99th percentile target of 650 for signals above one unit. The output writer does not apply a second gain.

[Inference](python-app/peaktrace/context.py) uses the observed and conditioned signals, other-dye sums, local detail, call phase and spacing. A shared four-layer convolution with dilations 1, 2, 4 and 8 uses 12 hidden channels and SiLU activations. A final projection and five-scan average produce a bounded multiplier between 0.2 and 1.8. The model reads no PT data, reference sequence or sample identity at runtime.

The correction tapers to zero at the edges of the late band. Weak, clipped, competing and closely spaced calls limit its effect. The code checks every tied winning dye at stored call positions against the conditioned trace and reverts changes around violations. An absent channel cannot gain intensity. These protections do not guarantee preservation of minor crests or eliminate displaced peaks.

## Evidence and scope

The architecture was evaluated with 13 different held-plate fits. In retained, mappable intervals at 901–1000, mean absolute valley-depth error relative to PeakTrace fell by 47.7% for repeated letters and 55.7% for different letters versus v2.0.2, averaging by read. The median reduction in whole-waveform error was 18.17%. These are different signal measures. They are not estimates of improved sequence accuracy or usable length.

The application contains **one** of those fits, selected by holding out the newest study plate. It is not an ensemble. On that plate the archived fit reduced mean valley-depth error by 48.6% and 53.9%, respectively, over 40 reads with scorable late intervals. Both application workflows were checked on 50 files, including 10 outside the quality criterion. Against the 40 stored predictions, 38 matched exactly. Two differed by one intensity unit at one scan each. Raw channels, selected calls, positions and inherited QVs matched input throughout. These are source-level checks on previously studied data.

## Known limitations

- The earlier 20% whole-waveform improvement goal and signal-preservation requirements were not met. v3.0.0 identifies an internal comparison checkpoint.
- Across the held fits, 15 retained late repeat sites gained a matched pair absent from both comparison traces and 131 lost a previously matched pair. Synthetic mixtures showed secondary-peak losses. The two unchanged PT controls with late repeat comparisons worsened on average.
- Peak separation still tends to be shallow between repeated letters near 1000. The model can move maxima relative to stored call positions. The research tail boundary was used in scoring only. It does not trim the app's output.
- For future evaluation use new paired plates, keep unchanged and failed reads visible, and retain this model hash as the comparison baseline. Do not count reads used to fit this artifact as independent tests.
