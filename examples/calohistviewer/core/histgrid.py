import os
import pickle
import re
from typing import Dict, Tuple, Optional, List
import numpy as np
import uproot

# Try to parse ieta/iphi from TH1 names. Edit these if your naming differs.
IETA_IPHI_PATTERNS = [
    re.compile(r".*?\bieta\s*_?(-?\d+)\b.*?\biphi\s*_?(\d+)\b", re.IGNORECASE),
    re.compile(r".*?\bieta\s*_?(-?\d+)\b.*?\biphi\s*_?(\d+)\b", re.IGNORECASE),
    re.compile(r".*?ieta(-?\d+).*?iphi(\d+).*?", re.IGNORECASE),
    re.compile(r".*?ieta(-?\d+).*?phi(\d+).*?", re.IGNORECASE),
]

# Classes we treat as "per-cell 1D histograms" for indexing purposes. Filtering
# on this up front (via classnames(), see below) is what makes indexing fast:
# it lets us skip ever constructing the ~half of a typical file's keys that
# aren't histograms at all (fit functions, summary 2D plots, etc.) instead of
# building a full Python wrapper object for every single one just to check it.
HIST_CLASS_PREFIXES = ("TH1", "TProfile")

# The per-cell mass histograms in this dataset follow a known, fixed naming
# template: h_mass_tbt_lt_<ieta>_<iphi>. When a file matches it, we can build
# the whole (ieta, iphi) -> key mapping by direct string formatting instead of
# scanning/regex-matching -- verified against this dataset (all 24,576 cells
# present, zero misses) rather than assumed.
MASS_HIST_TEMPLATE = "h_mass_tbt_lt_{ieta}_{iphi}"

# Some quantities are *already* computed, once, for the whole grid at once and
# stored as a single TH2 histogram -- e.g. the fitted pi0 mass peak position
# and width from a per-cell Gaussian+background fit (see f_pi0_tbt_<ieta>_<iphi>
# in the same files). Selecting one of these metrics reads that one TH2
# directly instead of looping over and re-deriving stats from 24,576
# individual TH1s, which is what makes them dramatically faster.
TH2_METRIC_KEYS = {
    "mass": "h_peak_tbt",   # fitted pi0 mass peak position per cell
    "sigma": "h_sigma_tbt",  # fitted peak width per cell
}

# The per-cell fit function follows the same naming convention as the mass
# histogram it was fit to: f_pi0_tbt_<ieta>_<iphi>, same (ieta, iphi) as
# h_mass_tbt_lt_<ieta>_<iphi>. This is the Gaussian-peak-plus-cubic-background
# fit whose peak/width are what h_peak_tbt/h_sigma_tbt already summarize --
# reading it lets us draw the actual fit curve on top of the raw histogram.
FIT_FUNC_TEMPLATE = "f_pi0_tbt_{ieta}_{iphi}"


def try_extract_ieta_iphi(name: str) -> Optional[Tuple[int, int]]:
    for pat in IETA_IPHI_PATTERNS:
        m = pat.match(name)
        if m:
            try:
                return int(m.group(1)), int(m.group(2))
            except Exception:
                pass
    return None


def _th1_like_keys(root_path: str) -> List[str]:
    """List keys for histogram-like objects without constructing any of them.

    uproot.classnames() reads just the file's key/streamer table -- it does
    NOT decompress or build a Python object for each entry, so it's orders
    of magnitude cheaper than doing `f[key]` per object (which is what makes
    indexing a 24k-histogram file take well over a minute otherwise).
    """
    with uproot.open(root_path) as f:
        classnames = f.classnames(recursive=True)
    return [k for k, cls in classnames.items() if cls.startswith(HIST_CLASS_PREFIXES)]


def list_th1_keys(root_path: str) -> List[str]:
    return _th1_like_keys(root_path)


def index_histograms_by_template(
    root_path: str,
    n_ieta: int,
    n_iphi: int,
    ieta_min: int,
    iphi_min: int,
) -> Dict[Tuple[int, int], str]:
    """Build the (ieta, iphi) -> key mapping directly from the known naming
    template, IF every key it predicts actually exists in the file. Returns
    {} if the file doesn't match (e.g. a different dataset/naming scheme),
    so callers can fall back to the name-parsing/positional approaches.
    """
    available = {k.split(";")[0] for k in _th1_like_keys(root_path)}
    mapping = {}
    for i in range(n_ieta):
        ieta = ieta_min + i
        for j in range(n_iphi):
            iphi = iphi_min + j
            key = MASS_HIST_TEMPLATE.format(ieta=ieta, iphi=iphi)
            if key not in available:
                return {}  # template doesn't match this file -- bail out entirely
            mapping[(ieta, iphi)] = key
    return mapping


def index_histograms_by_name(root_path: str) -> Dict[Tuple[int, int], str]:
    mapping = {}
    for key_str in _th1_like_keys(root_path):
        disp = key_str.split(";")[0]
        pos = try_extract_ieta_iphi(disp)
        if pos:
            mapping[pos] = key_str
    return mapping


def index_histograms_fallback_by_position(
    root_path: str,
    n_ieta: int,
    n_iphi: int,
    ieta_min: int,
    iphi_min: int,
    order: str = "ieta-major",
) -> Dict[Tuple[int, int], str]:
    """Map TH1s by order if names don't encode ieta/iphi."""
    keys = list_th1_keys(root_path)
    total_cells = n_ieta * n_iphi
    if not keys:
        return {}
    keys = keys[:total_cells]

    mapping = {}
    idx = 0
    if order == "ieta-major":
        for i in range(n_ieta):
            for j in range(n_iphi):
                if idx >= len(keys): break
                mapping[(ieta_min + i, iphi_min + j)] = keys[idx]; idx += 1
    else:  # iphi-major
        for j in range(n_iphi):
            for i in range(n_ieta):
                if idx >= len(keys): break
                mapping[(ieta_min + i, iphi_min + j)] = keys[idx]; idx += 1
    return mapping


def index_histograms(
    root_path: str,
    n_ieta: int,
    n_iphi: int,
    ieta_min: int,
    iphi_min: int,
    order: str = "ieta-major",
) -> Dict[Tuple[int, int], str]:
    """Prefer the known naming template (fast + exact); then name-based
    regex matching; then fall back to position mapping."""
    by_template = index_histograms_by_template(root_path, n_ieta, n_iphi, ieta_min, iphi_min)
    if by_template:
        return by_template
    by_name = index_histograms_by_name(root_path)
    if by_name:
        return by_name
    return index_histograms_fallback_by_position(
        root_path, n_ieta, n_iphi, ieta_min, iphi_min, order
    )


# read_histogram() is called on every single hover, potentially dozens of
# times a second as the mouse crosses new cells. Re-opening the ROOT file
# from scratch each time (re-parsing its header and key table) is the
# dominant cost there, so keep the most recently opened file handle around
# and reuse it instead -- only re-open when the target file actually changes.
_open_file_cache = {"path": None, "file": None}


def _get_open_file(root_path: str):
    if _open_file_cache["path"] != root_path or _open_file_cache["file"] is None:
        old = _open_file_cache.get("file")
        if old is not None:
            try:
                old.close()
            except Exception:
                pass
        _open_file_cache["file"] = uproot.open(root_path)
        _open_file_cache["path"] = root_path
    return _open_file_cache["file"]


def close_open_file():
    """Release the cached file handle, e.g. when switching to a new file."""
    old = _open_file_cache.get("file")
    if old is not None:
        try:
            old.close()
        except Exception:
            pass
    _open_file_cache["path"] = None
    _open_file_cache["file"] = None


def read_histogram(root_path: str, uproot_key: str):
    f = _get_open_file(root_path)
    h = f[uproot_key]
    counts, edges = h.to_numpy()
    return counts, edges


def read_fit_function(root_path: str, ieta: int, iphi: int):
    """Read the per-cell TF1 fit-function parameters for (ieta, iphi), if
    the file has one. Returns a numpy array of the 7 fit parameters
    [p0..p6] (see eval_pi0_fit), or None if this cell has no fit function
    (missing key, or an object that doesn't look like the expected TF1).

    Verified against this dataset: for a well-fit cell, the p1/p2
    parameters here match h_peak_tbt/h_sigma_tbt for the same cell exactly.
    """
    key = FIT_FUNC_TEMPLATE.format(ieta=ieta, iphi=iphi)
    f = _get_open_file(root_path)
    try:
        obj = f[key]
    except Exception:
        return None  # this cell just has no fit function in the file -- expected

    # Anything past this point is unexpected (e.g. a different uproot version
    # modeling TF1 differently) -- let it propagate instead of masking it as
    # "no fit function", so a real problem is visible instead of silent.
    #
    # fClingParameters comes back as an uproot STLVector. np.asarray() on it
    # directly works on some uproot versions but not others (seen failing
    # with "'STLVector' object has no attribute '_vector'" on 5.3.8) --
    # going through list() first uses STLVector's plain iteration protocol,
    # which is stable across versions, instead of a version-specific fast path.
    raw_params = obj.member("fFormula").member("fClingParameters")
    params = np.asarray(list(raw_params), dtype=float)
    if params.size < 7:
        return None
    return params


def eval_pi0_fit(params: np.ndarray, x: np.ndarray) -> np.ndarray:
    """Evaluate the pi0-mass fit function at x, matching the TF1 formula
    stored per cell as f_pi0_tbt_<ieta>_<iphi>:
        [0]/[2]/2.5*exp(-0.5*((x-[1])/[2])^2) + [3] + [4]*x + [5]*x^2 + [6]*x^3
    i.e. a Gaussian peak (amplitude/position/width = p0/p1/p2) plus a cubic
    polynomial background (p3..p6).
    """
    p0, p1, p2, p3, p4, p5, p6 = params[:7]
    with np.errstate(divide="ignore", invalid="ignore"):
        gauss = np.where(p2 != 0, p0 / p2 / 2.5 * np.exp(-0.5 * ((x - p1) / p2) ** 2), 0.0)
    return gauss + p3 + p4 * x + p5 * x**2 + p6 * x**3


def stats_from_hist(counts: np.ndarray, edges: np.ndarray):
    # Some cells (e.g. detector regions with no acceptance) come back as
    # all-NaN bin content from uproot rather than all-zero. Treat those bins
    # as "no entries" instead of letting int(nan) blow up the whole request.
    clean_counts = np.nan_to_num(counts, nan=0.0, posinf=0.0, neginf=0.0)
    entries = int(np.sum(clean_counts))
    info = {"entries": entries, "mean": None, "std": None, "maxbin": None}
    if entries > 0:
        centers = 0.5 * (edges[:-1] + edges[1:])
        mean = float((centers * clean_counts).sum() / entries)
        var = float((clean_counts * (centers - mean) ** 2).sum() / entries)
        info["mean"] = mean
        info["std"] = float(np.sqrt(var))
        info["maxbin"] = float(centers[np.argmax(clean_counts)])
    return info


def metric_value(counts: np.ndarray, edges: np.ndarray, metric: str) -> float:
    metric = (metric or "mean").lower()
    s = stats_from_hist(counts, edges)
    if s["entries"] <= 0:
        # No data at all in this cell -- render it as missing/blank (white)
        # rather than a colored "0", for every metric including "entries"
        # itself, so an empty cell always looks empty on the heatmap.
        return float("nan")
    if metric == "entries":
        return float(s["entries"])
    if metric == "std":
        return float(s["std"]) if s["std"] is not None else float("nan")
    if metric == "maxbin":
        return float(s["maxbin"]) if s["maxbin"] is not None else float("nan")
    # default mean
    return float(s["mean"]) if s["mean"] is not None else float("nan")


def _grid_stats(values: np.ndarray):
    """1st/99th percentile vmin/vmax over the finite values of a 2D array,
    matching the same convention used for the per-cell-derived metrics."""
    finite = values[np.isfinite(values)]
    if finite.size:
        vmin, vmax = float(np.nanpercentile(finite, 1)), float(np.nanpercentile(finite, 99))
        if vmin == vmax:
            vmax = vmin + 1e-12
    else:
        vmin, vmax = 0.0, 1.0
    return vmin, vmax


def read_th2_grid(root_path: str, th2_key: str, n_ieta: int, n_iphi: int, treat_zero_as_missing: bool = True):
    """Read an already-computed (n_ieta x n_iphi) TH2 map in one shot -- this
    is the fast path for metrics like 'mass'/'sigma' that are pre-baked into
    the file instead of needing to be derived from thousands of TH1s.

    A meaningful fraction of cells in these maps (~13% in the sample data)
    hold an exact 0.0 -- ROOT's default TF1 parameter value when the per-cell
    Gaussian+background fit never ran or failed to converge, not a real
    measurement. Left in, those zeros anchor the 1st-percentile end of the
    color range at 0.0 instead of at the real (much tighter) data range, so
    by default we treat exact zeros as missing: excluded from the vmin/vmax
    calculation and rendered as blank cells, same as other missing data.
    """
    with uproot.open(root_path) as f:
        obj = f[th2_key]
        values, xedges, yedges = obj.to_numpy()
    values = np.asarray(values, dtype=float)
    if values.shape != (n_ieta, n_iphi):
        raise ValueError(
            f"{th2_key} has shape {values.shape}, expected ({n_ieta}, {n_iphi}) -- "
            "grid settings don't match this file's TH2 map."
        )

    stats_values = values
    if treat_zero_as_missing:
        stats_values = np.where(values == 0.0, np.nan, values)

    vmin, vmax = _grid_stats(stats_values)
    grid = [
        [None if not np.isfinite(stats_values[i, j]) else float(stats_values[i, j]) for j in range(n_iphi)]
        for i in range(n_ieta)
    ]
    return grid, vmin, vmax


def compute_heatmap(
    root_path: str,
    mapping: Dict[Tuple[int, int], str],
    n_ieta: int,
    n_iphi: int,
    ieta_min: int,
    iphi_min: int,
    metric: str = "mean",
):
    """Return (grid 2D list, vmin, vmax) for the chosen metric.

    For metrics backed by a pre-computed TH2 (see TH2_METRIC_KEYS), this reads
    that one histogram directly and ignores `mapping` entirely -- no need to
    loop over any TH1s. Everything else falls back to the per-cell loop over
    `mapping`, deriving the metric from each raw histogram individually.
    """
    metric = (metric or "mean").lower()
    if metric in TH2_METRIC_KEYS:
        return read_th2_grid(root_path, TH2_METRIC_KEYS[metric], n_ieta, n_iphi)

    grid = [[float("nan") for _ in range(n_iphi)] for _ in range(n_ieta)]
    vals = []
    with uproot.open(root_path) as f:
        for (ieta, iphi), key in mapping.items():
            y = ieta - ieta_min
            x = iphi - iphi_min
            if not (0 <= y < n_ieta and 0 <= x < n_iphi):
                continue
            obj = f[key]
            if not hasattr(obj, "to_numpy"):
                continue
            counts, edges = obj.to_numpy()
            value = metric_value(counts, edges, metric)
            grid[y][x] = value
            if np.isfinite(value):
                vals.append(value)
    vmin, vmax = _grid_stats(np.array(vals, dtype=float)) if vals else (0.0, 1.0)

    # convert NaN to None for JSON/pickle-friendliness
    for y in range(n_ieta):
        for x in range(n_iphi):
            if not np.isfinite(grid[y][x]):
                grid[y][x] = None
    return grid, vmin, vmax


# ---------------------------------------------------------------- disk cache
# Indexing + reading tens of thousands of individual TH1s from a ROOT file is
# slow (see above); it's *always* slow the first time a given file is opened,
# no matter how it's read. So the other half of speeding this up is: never
# pay that cost twice for the same file. We cache the index mapping and every
# metric's heatmap that's been computed so far, next to the source file, and
# reuse it as long as the file hasn't changed (checked via size + mtime) and
# the grid settings match.

CACHE_DIR_NAME = ".histcache"
CACHE_VERSION = 2  # bumped: zero-entry / failed-fit cells are now excluded
                    # from vmin/vmax and rendered blank -- old caches predate
                    # that and must be recomputed, not reused as-is.


def _cache_path(root_path: str) -> str:
    root_path = os.path.abspath(root_path)
    cache_dir = os.path.join(os.path.dirname(root_path), CACHE_DIR_NAME)
    os.makedirs(cache_dir, exist_ok=True)
    return os.path.join(cache_dir, os.path.basename(root_path) + ".cache.pkl")


def _file_fingerprint(root_path: str):
    st = os.stat(root_path)
    return (st.st_size, int(st.st_mtime))


def load_cache(root_path: str, n_ieta: int, n_iphi: int, ieta_min: int, iphi_min: int, order: str):
    """Return {'mapping': ..., 'heatmaps': {metric: (grid, vmin, vmax)}} or None."""
    path = _cache_path(root_path)
    if not os.path.exists(path):
        return None
    try:
        with open(path, "rb") as fh:
            data = pickle.load(fh)
    except Exception:
        return None  # corrupt/old cache -- just recompute
    if data.get("version") != CACHE_VERSION:
        return None
    if data.get("fingerprint") != _file_fingerprint(root_path):
        return None  # source file changed since we cached it
    if data.get("grid_key") != (n_ieta, n_iphi, ieta_min, iphi_min, order):
        return None
    return {"mapping": data.get("mapping", {}), "heatmaps": data.get("heatmaps", {})}


def save_cache(root_path: str, n_ieta: int, n_iphi: int, ieta_min: int, iphi_min: int, order: str,
                mapping: Dict[Tuple[int, int], str], heatmaps: dict):
    data = {
        "version": CACHE_VERSION,
        "fingerprint": _file_fingerprint(root_path),
        "grid_key": (n_ieta, n_iphi, ieta_min, iphi_min, order),
        "mapping": mapping,
        "heatmaps": heatmaps,
    }
    path = _cache_path(root_path)
    tmp_path = path + ".tmp"
    with open(tmp_path, "wb") as fh:
        pickle.dump(data, fh, protocol=pickle.HIGHEST_PROTOCOL)
    os.replace(tmp_path, path)  # atomic on both macOS and Linux
