"""Signal-driven resolution on a locally uniform base-spacing grid.

The input call positions define a coordinate grid, not synthetic peaks. Widths
are estimated from isolated measured peaks. Regularized Richardson-Lucy updates
act on measured signal; no reference sequence or comparator is accepted here.
This is a resolution model, not an empirically calibrated quality model.
"""
import numpy as np
from scipy.ndimage import gaussian_filter1d, percentile_filter, median_filter
from scipy.signal import find_peaks, peak_widths, savgol_filter


def _recover(observed, sigma, iterations, noise):
    """Damped nonnegative inverse with an additive noise floor in the ratio."""
    floor=max(float(noise),float(np.percentile(observed,95))*.002,1e-6)
    estimate=np.maximum(observed,floor*.01)
    for _ in range(iterations):
        prediction=gaussian_filter1d(estimate,sigma,mode='reflect')
        ratio=(observed+floor)/(prediction+floor)
        correction=gaussian_filter1d(ratio,sigma,mode='reflect')
        estimate*=np.clip(correction,.2,5.)**.8
        estimate=gaussian_filter1d(estimate,.35,mode='reflect')
    return np.maximum(estimate,0)


def condition_channels(trace):
    """Fixed signal conditioning used to generate the context model's inputs."""
    strength = 0.80
    iterations = 40
    peak_width = 0.24
    signal=np.array([trace.channels[k] for k in range(9,13)],float)
    detail=signal-savgol_filter(signal,min(7,signal.shape[1]//2*2-1),2,axis=1) if signal.shape[1]>=7 else signal*0
    noise_floor=max(.1,1.4826*float(np.median(np.abs(detail-np.median(detail)))))
    positions=np.unique(trace.ploc_in)
    if len(positions)<20:return {k:signal[k-9] for k in range(9,13)},{'resolved':False,'reason':'too few anchors'}
    spacing=float(np.median(np.diff(positions)))
    baseline_window=max(31,int(spacing*25)|1)
    signal-=percentile_filter(signal,5,size=(1,baseline_window),mode='reflect')
    signal=np.maximum(signal,0)
    if signal.shape[1]>=7:
        signal=np.maximum(savgol_filter(signal,7,2,axis=1),0)
    # Include acquisition margins, maintaining the spacing trend at either end.
    base_x=np.arange(len(positions),dtype=float)
    knots=np.r_[0,positions[positions>0],trace.n_scans-1]
    knots=np.unique(knots)
    units=np.interp(knots,positions,base_x)
    units[0]=-(positions[0]/max(spacing,1))
    units[-1]=len(positions)-1+(trace.n_scans-1-positions[-1])/max(spacing,1)
    samples_per_base=8
    grid=np.arange(units[0],units[-1]+1/samples_per_base,1/samples_per_base)
    scan_grid=np.interp(grid,units,knots)
    measured=np.array([np.interp(scan_grid,np.arange(trace.n_scans),x) for x in signal])
    # Learn broadening from isolated peaks; exclude unresolved same-dye shoulders.
    width_x=[];width_y=[]
    for x in measured:
        peaks,properties=find_peaks(x,prominence=max(float(np.percentile(x,95))*.08,1),distance=4)
        if len(peaks)<3:continue
        widths=peak_widths(x,peaks,rel_height=.5)[0]
        gap_left=np.r_[np.inf,np.diff(peaks)];gap_right=np.r_[np.diff(peaks),np.inf]
        good=(gap_left>16)&(gap_right>16)&(widths>2)&(widths<20)
        width_x.extend(peaks[good]);width_y.extend(widths[good])
    if len(width_x)<10:
        return {k:signal[k-9] for k in range(9,13)},{'resolved':False,'reason':'insufficient isolated peak widths'}
    width_x=np.array(width_x);width_y=np.array(width_y)
    # Overlap/add each locally stationary window. Same kernel for all four dyes
    # preserves relative gain; the width trend can change over the read.
    total=np.zeros_like(measured);weights=np.zeros(len(grid));sigmas=[];local_noise_levels=[];rounding_sigmas=[]
    block=1024;step=256
    for center in range(0,len(grid)+step,step):
        lo=max(0,center-block//2);hi=min(len(grid),center+block//2)
        if hi<=lo:continue
        nearest=np.argsort(np.abs(width_x-center))[:min(30,len(width_x))]
        fwhm=float(np.median(width_y[nearest]))
        observed_sigma=fwhm/2.355
        # Leave finite width: a fully inverted impulse train would misrepresent evidence.
        kernel_sigma=max(.35,observed_sigma*strength)
        kernel_sigma=min(kernel_sigma,8.)
        sigmas.append(kernel_sigma)
        w=np.maximum(np.hanning(hi-lo),1e-4)
        target_sigma=peak_width*samples_per_base
        if target_sigma>0:
            remaining_sigma=observed_sigma*np.sqrt(max(0.,1-strength**2))
            target_sigma=np.sqrt(max(target_sigma**2-remaining_sigma**2,(.04*samples_per_base)**2))
        start_scan=int(scan_grid[lo]);end_scan=min(trace.n_scans,int(scan_grid[hi-1])+1)
        local_detail=detail[:,start_scan:end_scan]
        local_noise=max(.1,1.4826*float(np.median(np.abs(local_detail-np.median(local_detail)))))
        local_noise_levels.append(local_noise);rounding_sigmas.append(target_sigma/samples_per_base)
        for ch in range(4):
            latent=_recover(measured[ch,lo:hi],kernel_sigma,iterations,
                            local_noise)
            finite=gaussian_filter1d(latent,target_sigma,mode='reflect') if target_sigma>0 else latent
            total[ch,lo:hi]+=finite*w
        weights[lo:hi]+=w
    restored=total/np.maximum(weights,1e-9)
    out={k:np.interp(np.arange(trace.n_scans),scan_grid,restored[k-9]) for k in range(9,13)}
    return out,{'resolved':True,'method':'noise-regularized inverse with finite-width reconvolution',
                'width_anchors':len(width_x),'median_kernel_sigma_base':float(np.median(sigmas)/samples_per_base),
                'strength':strength,'iterations':iterations,
                'target_peak_sigma_base':peak_width,'measured_noise_floor':noise_floor,
                'median_local_noise':float(np.median(local_noise_levels)),
                'median_rounding_sigma_base':float(np.median(rounding_sigmas)),
                'noise_regularization':1.,
                'model':'context-v3'}
