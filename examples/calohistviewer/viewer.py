#!/usr/bin/env python3
"""
CaloHistViewer
==================
A simple desktop GUI for exploring ROOT TH1 histograms laid out on an
ieta/iphi grid -- the same idea as the Flask "HistogramVisualizer" app,
but as a plain Tkinter window with no HTTP server involved.

Run:
    python3 viewer.py

Requires: numpy, uproot, matplotlib (tkinter ships with most Python installs).
"""
import os
import queue
import threading
import tkinter as tk
from tkinter import ttk, filedialog, messagebox

import numpy as np
import matplotlib
matplotlib.use("TkAgg")
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg
from matplotlib.figure import Figure
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.patches import Rectangle

from core.histgrid import (
    index_histograms, read_histogram, compute_heatmap,
    load_cache, save_cache, close_open_file,
    read_fit_function, eval_pi0_fit,
)

# Grid layout is fixed -- edit these if your detector geometry ever changes.
# (There's no UI for these anymore since they were always the same values.)
GRID = dict(n_ieta=96, n_iphi=256, ieta_min=0, iphi_min=0, order="ieta-major")

# Default folder for "Open .root file..." -- keep your .root files here and
# the dialog opens straight to them instead of wherever it last was.
ROOT_FILES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "root_files")

# A ROOT "kBird"/COLZ-style palette: dark blue (min) through teal/green up to
# yellow (max), with no red -- this is what ROOT's default kBird palette (and
# older "rainbow" COLZ palettes) look like, and reads well for physics maps.
COLZ_CMAP = LinearSegmentedColormap.from_list(
    "colz_bird",
    [
        (0.00, "#1b2a83"),  # dark blue
        (0.25, "#1e64ad"),  # blue
        (0.50, "#3aa5a0"),  # teal/green
        (0.75, "#8dc63f"),  # yellow-green
        (1.00, "#f9e721"),  # yellow
    ],
)
# Cells with no data (NaN in the grid -- e.g. no entries, or a failed fit)
# are masked out of the color scale entirely; render them plain white
# instead of matplotlib's default (transparent, which can pick up whatever
# is behind the axes) so "empty" always reads unambiguously as empty.
COLZ_CMAP.set_bad(color="white")


class HistVisualizerApp:
    def __init__(self, root):
        self.root = root
        root.title("CaloHistViewer — ROOT Histogram Grid")
        self._size_window_to_screen()
        root.minsize(1100, 650)  # keep both panels usable even if resized down

        self.root_path = None
        self.mapping = {}
        self.n_ieta = GRID["n_ieta"]
        self.n_iphi = GRID["n_iphi"]
        self.ieta_min = GRID["ieta_min"]
        self.iphi_min = GRID["iphi_min"]
        self.order = GRID["order"]

        self.hist_cache = {}          # uproot_key -> (counts, edges), this session only
        self.fit_cache = {}            # (ieta, iphi) -> fit params array or None, this session only
        self.heatmap_cache = {}       # metric -> (grid, vmin, vmax), this session; also persisted to disk
        self.last_grid = None         # numpy array, NaN for missing cells
        self.last_vmin = None
        self.last_vmax = None
        self.pinned = None            # (ieta, iphi) or None while pinned
        self._heatmap_drawn_once = False  # so draw_heatmap() knows whether to keep the current zoom

        # Click-and-drag-to-zoom on the heatmap: press records the start
        # point, motion (past a small pixel threshold, so a plain click
        # isn't mistaken for a drag) draws a live selection rectangle,
        # release zooms both axes to the dragged rectangle.
        self._drag_start = None         # (xdata, ydata) where the button went down
        self._drag_start_pixel = None   # (x, y) in pixels, for the drag threshold
        self._dragging = False          # True once movement passed the threshold
        self._drag_rect_patch = None    # the live rectangle Artist, while dragging
        self._press_was_dblclick = False  # pin/unpin now needs a double-click, not a single one

        # Background work: heavy indexing/heatmap computation runs on a
        # worker thread so the window stays responsive (no "beachball").
        # Results come back through this queue and are applied on the main
        # thread by _poll_queue(), which Tk keeps polling via root.after().
        self.task_queue = queue.Queue()
        self._hover_after_id = None
        self._last_hover_cell = None

        self._build_ui()
        self.root.after(80, self._poll_queue)

    def _size_window_to_screen(self):
        # A fixed 1250x700 doesn't adapt to the actual display, and can end
        # up partly off-screen depending on where the window manager places
        # it. Size to a comfortable fraction of the real screen instead, and
        # center it, so the heatmap + histogram panels always have real room.
        self.root.update_idletasks()
        screen_w = self.root.winfo_screenwidth()
        screen_h = self.root.winfo_screenheight()
        w = min(1600, int(screen_w * 0.85))
        h = min(950, int(screen_h * 0.85))
        x = (screen_w - w) // 2
        y = (screen_h - h) // 2
        self.root.geometry(f"{w}x{h}+{x}+{y}")

    # ---------------------------------------------------------------- UI
    def _build_ui(self):
        top = ttk.Frame(self.root, padding=8)
        top.pack(side="top", fill="x")

        self.open_btn = ttk.Button(top, text="Open .root file…", command=self.on_open_file)
        self.open_btn.pack(side="left")
        self.file_label = ttk.Label(top, text="No file loaded", foreground="#666")
        self.file_label.pack(side="left", padx=10)

        controls = ttk.Frame(self.root, padding=8)
        controls.pack(side="top", fill="x")

        ttk.Label(controls, text="Metric").pack(side="left")
        # Both read a pre-computed TH2 map directly (near-instant) -- the
        # fitted pi0 mass peak position and peak width per cell.
        self.var_metric = tk.StringVar(value="mass")
        self.metric_cb = ttk.Combobox(
            controls, textvariable=self.var_metric,
            values=["mass", "sigma"], width=8, state="readonly")
        self.metric_cb.pack(side="left", padx=(4, 10))
        self.metric_cb.bind("<<ComboboxSelected>>", lambda e: self.on_recompute())

        self.recompute_btn = ttk.Button(controls, text="Recompute", command=lambda: self.on_recompute(force=True),
                                         state="disabled")
        self.recompute_btn.pack(side="left", padx=(0, 20))

        ttk.Label(controls, text="Range min").pack(side="left")
        self.var_range_min = tk.StringVar(value="")
        ttk.Entry(controls, textvariable=self.var_range_min, width=8).pack(side="left", padx=(4, 10))

        ttk.Label(controls, text="max").pack(side="left")
        self.var_range_max = tk.StringVar(value="")
        ttk.Entry(controls, textvariable=self.var_range_max, width=8).pack(side="left", padx=(4, 10))

        ttk.Button(controls, text="Apply range", command=self.on_apply_range).pack(side="left", padx=(0, 4))
        ttk.Button(controls, text="Auto", command=self.on_auto_range).pack(side="left", padx=(0, 4))
        ttk.Button(controls, text="Reset zoom", command=self.on_reset_zoom).pack(side="left", padx=(0, 16))

        self.progress = ttk.Progressbar(controls, mode="indeterminate", length=120)
        self.progress.pack(side="left", padx=(0, 10))

        # Its own full-width row -- packed into `controls` on the right it kept
        # getting squeezed/truncated by the other widgets crowding that row.
        status_row = ttk.Frame(self.root, padding=(8, 0, 8, 4))
        status_row.pack(side="top", fill="x")
        self.status_label = ttk.Label(status_row, text="", foreground="#666", anchor="w")
        self.status_label.pack(side="left", fill="x", expand=True)

        main = ttk.Frame(self.root)
        main.pack(side="top", fill="both", expand=True, pady=(2, 4))

        # Heatmap and histogram now live as two Axes inside ONE Figure/canvas
        # (instead of two separate FigureCanvasTkAgg widgets side by side).
        # That's what lets us control the actual gap between them directly
        # via GridSpec's `wspace`, instead of fighting two independent sets
        # of figure margins that never quite lined up.
        self.fig = Figure(figsize=(12, 4.8), dpi=100)
        gs = self.fig.add_gridspec(1, 2, width_ratios=[2.76, 2], wspace=0.10)
        self.fig.subplots_adjust(left=0.06, right=0.98, top=0.84, bottom=0.13)

        self.ax_grid = self.fig.add_subplot(gs[0])
        self.ax_grid.set_title("Heatmap (open a file to begin)", fontsize=18)
        self.im = None

        self.ax_hist = self.fig.add_subplot(gs[1])
        self.ax_hist.set_title("Tower Mass Histogram", fontsize=17)

        self.canvas = FigureCanvasTkAgg(self.fig, master=main)
        self.canvas.get_tk_widget().pack(fill="both", expand=True)
        self.canvas.mpl_connect("motion_notify_event", self.on_motion)
        self.canvas.mpl_connect("button_press_event", self.on_press)
        self.canvas.mpl_connect("button_release_event", self.on_release)
        self.canvas.mpl_connect("figure_leave_event", self.on_leave)
        self.canvas.mpl_connect("scroll_event", self.on_scroll)

        bottom = ttk.Frame(self.root, padding=6)
        bottom.pack(side="bottom", fill="x")
        self.hover_label = ttk.Label(bottom, text="ieta: –, iphi: – (out of grid)", font=("Courier", 11))
        self.hover_label.pack(side="left")
        self.mode_label = ttk.Label(bottom, text="Mode: Hover", font=("Courier", 11, "bold"))
        self.mode_label.pack(side="right")

        # Pin/hold status, right under the plots -- a real Tk label (not
        # matplotlib text) so it can be large and bold without eating into
        # the figure's own margins. Always present (even when blank) so the
        # layout doesn't jump size when a cell gets pinned/unpinned.
        pin_row = ttk.Frame(self.root, padding=(8, 2, 8, 4))
        pin_row.pack(side="bottom", fill="x")
        self.pin_status_label = ttk.Label(
            pin_row, text="", foreground="#b8860b", anchor="center",
            font=("Helvetica", 16, "bold"),
        )
        self.pin_status_label.pack(side="top", fill="x")

    # ------------------------------------------------------------- busy UI
    def _set_busy(self, busy, text=""):
        state = "disabled" if busy else "normal"
        self.recompute_btn.config(state=state if self.mapping else "disabled")
        self.metric_cb.config(state="disabled" if busy else "readonly")
        self.open_btn.config(state=state)
        if busy:
            self.progress.start(12)
        else:
            self.progress.stop()
        self.status_label.config(text=text)

    # -------------------------------------------------------- file / index
    def on_open_file(self):
        path = filedialog.askopenfilename(
            title="Open ROOT file",
            initialdir=ROOT_FILES_DIR if os.path.isdir(ROOT_FILES_DIR) else None,
            filetypes=[("ROOT files", "*.root"), ("All files", "*.*")],
        )
        if not path:
            return
        close_open_file()  # release the previous file's cached handle, if any
        self.root_path = path
        self.file_label.config(text=os.path.basename(path))
        self.mapping = {}
        self.hist_cache.clear()
        self.fit_cache.clear()
        self.heatmap_cache.clear()
        self.pinned = None
        self._heatmap_drawn_once = False  # start the new file at full zoom
        self.mode_label.config(text="Mode: Hover")
        self.on_index()  # grid layout is fixed, so indexing kicks off right away

    def on_index(self):
        self._set_busy(True, "Checking cache…")

        def work(path=self.root_path):
            # A previous run may have already indexed (and even computed some
            # metrics for) this exact file -- reuse that instead of redoing
            # tens of seconds of work every time the same file is reopened.
            cached = load_cache(path, self.n_ieta, self.n_iphi, self.ieta_min, self.iphi_min, self.order)
            if cached is not None and cached["mapping"]:
                self.task_queue.put(("index_done_cached", cached))
                return
            try:
                mapping = index_histograms(path, self.n_ieta, self.n_iphi,
                                            self.ieta_min, self.iphi_min, self.order)
                self.task_queue.put(("index_done", mapping))
            except Exception as e:
                self.task_queue.put(("index_error", str(e)))

        threading.Thread(target=work, daemon=True).start()

    # -------------------------------------------------------------- heatmap
    def on_recompute(self, force=False):
        if not self.root_path or not self.mapping:
            return
        metric = self.var_metric.get()

        # Already have this metric (either from this session or loaded from
        # disk cache)? Just redraw -- no need to touch the file again.
        if not force and metric in self.heatmap_cache:
            grid, vmin, vmax = self.heatmap_cache[metric]
            self._apply_heatmap_result(grid, vmin, vmax, metric, from_cache=True)
            return

        self._set_busy(True, f"Computing heatmap ({metric})…")

        def work(path=self.root_path, mapping=self.mapping, n_ieta=self.n_ieta, n_iphi=self.n_iphi,
                 ieta_min=self.ieta_min, iphi_min=self.iphi_min, metric=metric):
            try:
                grid, vmin, vmax = compute_heatmap(path, mapping, n_ieta, n_iphi, ieta_min, iphi_min, metric)
                self.task_queue.put(("heatmap_done", (grid, vmin, vmax, metric)))
            except Exception as e:
                self.task_queue.put(("heatmap_error", str(e)))

        threading.Thread(target=work, daemon=True).start()

    def _apply_heatmap_result(self, grid, vmin, vmax, metric, from_cache):
        self.last_grid = np.array(
            [[np.nan if v is None else v for v in row] for row in grid], dtype=float
        )
        self.last_vmin, self.last_vmax = vmin, vmax
        self.var_range_min.set("")
        self.var_range_max.set("")
        suffix = " (cached)" if from_cache else ""
        self._set_busy(False, f"{len(self.mapping)} histograms indexed | metric={metric}{suffix}")
        self.draw_heatmap()

    def _persist_cache(self):
        """Write mapping + everything computed so far to disk, off the UI thread."""
        path, mapping, heatmaps = self.root_path, dict(self.mapping), dict(self.heatmap_cache)
        n_ieta, n_iphi, ieta_min, iphi_min, order = self.n_ieta, self.n_iphi, self.ieta_min, self.iphi_min, self.order

        def work():
            try:
                save_cache(path, n_ieta, n_iphi, ieta_min, iphi_min, order, mapping, heatmaps)
            except Exception:
                pass  # caching is a nice-to-have; never let it break the app

        threading.Thread(target=work, daemon=True).start()

    def current_range(self):
        vmin, vmax = self.last_vmin, self.last_vmax
        try:
            if self.var_range_min.get().strip():
                vmin = float(self.var_range_min.get())
        except ValueError:
            pass
        try:
            if self.var_range_max.get().strip():
                vmax = float(self.var_range_max.get())
        except ValueError:
            pass
        if vmax == vmin:
            vmax = vmin + 1e-12
        return vmin, vmax

    def _full_extent(self):
        # x-axis = ieta, y-axis = iphi (swapped from the original iphi-x/ieta-y layout).
        return ((self.ieta_min, self.ieta_min + self.n_ieta),
                (self.iphi_min, self.iphi_min + self.n_iphi))

    def draw_heatmap(self):
        if self.last_grid is None:
            return
        vmin, vmax = self.current_range()

        # ax_grid.clear() wipes the current xlim/ylim, so capture whatever
        # zoom window is active *before* clearing and reapply it after --
        # otherwise every redraw (switching metric, applying a range, etc.)
        # would silently reset any zoom you'd set up.
        prev_xlim = prev_ylim = None
        if self._heatmap_drawn_once:
            prev_xlim = self.ax_grid.get_xlim()
            prev_ylim = self.ax_grid.get_ylim()

        self.ax_grid.clear()
        full_x, full_y = self._full_extent()
        # last_grid is (n_ieta rows, n_iphi cols); transpose so columns=ieta (x-axis)
        # and rows=iphi (y-axis), matching the swapped extent above.
        self.im = self.ax_grid.imshow(
            self.last_grid.T, origin="lower", aspect="auto", cmap=COLZ_CMAP,
            vmin=vmin, vmax=vmax,
            extent=[full_x[0], full_x[1], full_y[0], full_y[1]],
        )
        self.ax_grid.set_xlabel("ieta", fontsize=18)
        self.ax_grid.set_ylabel("iphi", fontsize=18)
        self.ax_grid.set_title(f"{self.var_metric.get()} range  [{vmin:.3g} – {vmax:.3g}]", fontsize=18)
        # No colorbar -- the value range is already in the title above, and
        # dropping it removes the space-fighting that was breaking the layout.

        if prev_xlim is not None:
            self.ax_grid.set_xlim(prev_xlim)
            self.ax_grid.set_ylim(prev_ylim)
        self._heatmap_drawn_once = True

        self.canvas.draw_idle()

    def on_apply_range(self):
        self.draw_heatmap()

    def on_auto_range(self):
        self.var_range_min.set("")
        self.var_range_max.set("")
        self.draw_heatmap()

    @staticmethod
    def _clamp_range(lo, hi, full_lo, full_hi):
        """Keep a [lo, hi) zoom window inside [full_lo, full_hi], shrinking
        it to the full range if it would be wider than the whole grid."""
        width = hi - lo
        full_width = full_hi - full_lo
        if width >= full_width:
            return full_lo, full_hi
        if lo < full_lo:
            lo, hi = full_lo, full_lo + width
        elif hi > full_hi:
            lo, hi = full_hi - width, full_hi
        return lo, hi

    def on_scroll(self, event):
        # Mouse-wheel / trackpad zoom on the heatmap panel: scroll up (or
        # "in") zooms in centered on the cursor, scroll down/"out" zooms
        # back out, so you can focus on one region of the 96x256 grid
        # instead of always seeing the whole thing at once.
        if event.inaxes is not self.ax_grid or self.last_grid is None:
            return
        if event.xdata is None or event.ydata is None:
            return

        direction = getattr(event, "button", None)
        if direction not in ("up", "down"):
            step = getattr(event, "step", 0)
            direction = "up" if step > 0 else "down" if step < 0 else None
        if direction is None:
            return

        base_scale = 1.25
        scale = (1 / base_scale) if direction == "up" else base_scale

        cur_xlim = self.ax_grid.get_xlim()
        cur_ylim = self.ax_grid.get_ylim()
        xdata, ydata = event.xdata, event.ydata

        new_w = (cur_xlim[1] - cur_xlim[0]) * scale
        new_h = (cur_ylim[1] - cur_ylim[0]) * scale
        relx = (cur_xlim[1] - xdata) / (cur_xlim[1] - cur_xlim[0])
        rely = (cur_ylim[1] - ydata) / (cur_ylim[1] - cur_ylim[0])

        new_xlim = (xdata - new_w * (1 - relx), xdata + new_w * relx)
        new_ylim = (ydata - new_h * (1 - rely), ydata + new_h * rely)

        full_x, full_y = self._full_extent()
        new_xlim = self._clamp_range(new_xlim[0], new_xlim[1], full_x[0], full_x[1])
        new_ylim = self._clamp_range(new_ylim[0], new_ylim[1], full_y[0], full_y[1])

        self.ax_grid.set_xlim(new_xlim)
        self.ax_grid.set_ylim(new_ylim)
        self.canvas.draw_idle()

    def on_reset_zoom(self):
        if self.last_grid is None:
            return
        full_x, full_y = self._full_extent()
        self.ax_grid.set_xlim(full_x)
        self.ax_grid.set_ylim(full_y)
        self.canvas.draw_idle()

    # ------------------------------------------------------- background poll
    def _poll_queue(self):
        try:
            while True:
                kind, payload = self.task_queue.get_nowait()

                if kind == "index_done_cached":
                    self.mapping = payload["mapping"]
                    self.heatmap_cache = dict(payload["heatmaps"])
                    self.hist_cache.clear()
                    self.pinned = None
                    self.mode_label.config(text="Mode: Hover")
                    self.recompute_btn.config(state="normal")
                    self.on_recompute()  # instant if this metric is already cached

                elif kind == "index_done":
                    self.mapping = payload
                    self.hist_cache.clear()
                    self.pinned = None
                    self.mode_label.config(text="Mode: Hover")
                    self.recompute_btn.config(state="normal")
                    self._persist_cache()  # save the mapping right away
                    self.on_recompute()    # queues the heatmap background task

                elif kind == "index_error":
                    self._set_busy(False)
                    messagebox.showerror("Failed to read ROOT file", payload)

                elif kind == "heatmap_done":
                    grid, vmin, vmax, metric = payload
                    self.heatmap_cache[metric] = (grid, vmin, vmax)
                    self._apply_heatmap_result(grid, vmin, vmax, metric, from_cache=False)
                    self._persist_cache()  # so next time this metric is instant too

                elif kind == "heatmap_error":
                    self._set_busy(False)
                    messagebox.showerror("Failed to compute heatmap", payload)

        except queue.Empty:
            pass
        finally:
            self.root.after(80, self._poll_queue)

    # ------------------------------------------------- hover / click / hist
    def cell_from_event(self, event):
        if event.inaxes is not self.ax_grid or event.xdata is None or event.ydata is None:
            return None
        ieta = int(np.floor(event.xdata))
        iphi = int(np.floor(event.ydata))
        if not (self.ieta_min <= ieta < self.ieta_min + self.n_ieta and
                self.iphi_min <= iphi < self.iphi_min + self.n_iphi):
            return None
        return ieta, iphi

    def on_motion(self, event):
        # While a drag-to-zoom is in progress, motion updates the selection
        # rectangle instead of the cell hover-preview.
        if self._drag_start is not None:
            self._update_drag(event)
            return
        self._update_hover(event)

    def _update_hover(self, event):
        if self.pinned is not None or self.last_grid is None:
            return
        cell = self.cell_from_event(event)
        if cell is None:
            self.hover_label.config(text="ieta: –, iphi: – (out of grid)")
            return
        ieta, iphi = cell
        self.hover_label.config(text=f"ieta: {ieta}, iphi: {iphi}")

        # Skip redundant work when the mouse is still over the same cell.
        # Reads now come from a persistent cached file handle (sub-millisecond
        # once warmed up) instead of re-opening the ROOT file, so there's no
        # need to debounce any more -- update the instant the cell changes.
        if cell == self._last_hover_cell:
            return
        self._last_hover_cell = cell
        if self._hover_after_id is not None:
            self.root.after_cancel(self._hover_after_id)
            self._hover_after_id = None
        self.show_histogram(ieta, iphi)

    # ---------------------------------------------------- click-drag zoom
    def on_press(self, event):
        if event.inaxes is not self.ax_grid or self.last_grid is None:
            return
        if event.button != 1 or event.xdata is None or event.ydata is None:
            return
        self._drag_start = (event.xdata, event.ydata)
        self._drag_start_pixel = (event.x, event.y)
        self._dragging = False
        self._press_was_dblclick = bool(getattr(event, "dblclick", False))

    def _update_drag(self, event):
        if event.xdata is None or event.ydata is None:
            return
        # Require a few pixels of real movement before treating this as a
        # drag, so a normal click-to-pin doesn't get eaten by a 1px "zoom".
        if not self._dragging and event.x is not None and event.y is not None:
            dx = abs(event.x - self._drag_start_pixel[0])
            dy = abs(event.y - self._drag_start_pixel[1])
            if dx > 4 or dy > 4:
                self._dragging = True
        if self._dragging:
            x0, y0 = self._drag_start
            self._draw_drag_rect(x0, y0, event.xdata, event.ydata)

    def _draw_drag_rect(self, x0, y0, x1, y1):
        lo_x, hi_x = sorted((x0, x1))
        lo_y, hi_y = sorted((y0, y1))
        if self._drag_rect_patch is None:
            self._drag_rect_patch = Rectangle(
                (lo_x, lo_y), hi_x - lo_x, hi_y - lo_y,
                fill=False, edgecolor="white", linewidth=1.5, linestyle="--",
                zorder=5,
            )
            self.ax_grid.add_patch(self._drag_rect_patch)
        else:
            self._drag_rect_patch.set_bounds(lo_x, lo_y, hi_x - lo_x, hi_y - lo_y)
        self.canvas.draw_idle()

    def _clear_drag_rect(self):
        if self._drag_rect_patch is not None:
            try:
                self._drag_rect_patch.remove()
            except Exception:
                pass
            self._drag_rect_patch = None

    def _zoom_to_rect(self, x0, y0, x1, y1):
        full_x, full_y = self._full_extent()
        lo_x, hi_x = sorted((x0, x1))
        lo_y, hi_y = sorted((y0, y1))
        if (hi_x - lo_x) < 1e-9 or (hi_y - lo_y) < 1e-9:
            return  # degenerate rectangle -- ignore
        lo_x, hi_x = self._clamp_range(lo_x, hi_x, full_x[0], full_x[1])
        lo_y, hi_y = self._clamp_range(lo_y, hi_y, full_y[0], full_y[1])
        self.ax_grid.set_xlim(lo_x, hi_x)
        self.ax_grid.set_ylim(lo_y, hi_y)

    def on_release(self, event):
        if self._drag_start is None:
            return
        x0, y0 = self._drag_start
        was_dragging = self._dragging
        self._drag_start = None
        self._dragging = False
        self._clear_drag_rect()

        was_dblclick = self._press_was_dblclick
        self._press_was_dblclick = False

        if was_dragging:
            x1 = event.xdata if event.xdata is not None else x0
            y1 = event.ydata if event.ydata is not None else y0
            self._zoom_to_rect(x0, y0, x1, y1)
            self.canvas.draw_idle()
        elif was_dblclick:
            # Pin/unpin only on a double-click -- a plain single click does
            # nothing now, so it can't accidentally toggle the hold.
            self.on_click(event)

    def on_click(self, event):
        cell = self.cell_from_event(event)
        if cell is None:
            return
        if self.pinned is None:
            self.pinned = cell
            self.mode_label.config(text="Mode: Pinned")
            self.hover_label.config(text=f"ieta: {cell[0]}, iphi: {cell[1]} (pinned)")
            self.show_histogram(*cell)
        else:
            self.pinned = None
            self.mode_label.config(text="Mode: Hover")
            self.pin_status_label.config(text="")

    def on_leave(self, event):
        if self._drag_start is not None:
            self._drag_start = None
            self._dragging = False
            self._clear_drag_rect()
            self.canvas.draw_idle()
        if self.pinned is None:
            self.hover_label.config(text="ieta: –, iphi: – (out of grid)")

    def show_histogram(self, ieta, iphi):
        key = self.mapping.get((ieta, iphi))
        self.ax_hist.clear()

        held_text = "HELD — click the heatmap again to release" if self.pinned is not None else ""
        self.pin_status_label.config(text=held_text)

        if not key:
            self.ax_hist.set_title("No histogram for this cell", fontsize=17)
            self.canvas.draw_idle()
            return

        if key in self.hist_cache:
            counts, edges = self.hist_cache[key]
        else:
            try:
                counts, edges = read_histogram(self.root_path, key)
            except Exception as e:
                self.ax_hist.set_title(f"Failed to read histogram: {e}", fontsize=17)
                self.canvas.draw_idle()
                return
            self.hist_cache[key] = (counts, edges)

        centers = 0.5 * (edges[:-1] + edges[1:])
        widths = np.diff(edges)
        self.ax_hist.bar(
            centers, np.nan_to_num(counts, nan=0.0), width=widths,
            align="center", edgecolor="black", linewidth=0.5,
        )

        # Overlay the per-cell TF1 fit (f_pi0_tbt_<ieta>_<iphi>) on top of
        # its raw histogram, same idea as ROOT's h->Draw() + f->Draw("same").
        fit_key = (ieta, iphi)
        if fit_key in self.fit_cache:
            params = self.fit_cache[fit_key]
        else:
            try:
                params = read_fit_function(self.root_path, ieta, iphi)
            except Exception:
                params = None
            self.fit_cache[fit_key] = params
        if params is not None:
            xs = np.linspace(edges.min(), edges.max(), 300)
            try:
                ys = eval_pi0_fit(params, xs)
                # The fit's cubic background term can dip below zero at the
                # ends of the x-range -- clamp only for display, since a
                # physical invariant-mass distribution can't be negative.
                ys = np.clip(ys, 0.0, None)
                self.ax_hist.plot(xs, ys, color="red", linewidth=1.8, zorder=3)
            except Exception:
                pass

        # Title: cell coordinates, plus the fitted mass (peak, p1) and sigma
        # (width, p2) read straight off the fit params above -- the same
        # numbers as the "mass"/"sigma" heatmap for this cell.
        title = f"ieta={ieta}, iphi={iphi}"
        if params is not None and params.size >= 3:
            title += f"\npeak={params[1]:.3f}   width={params[2]:.4f}"
        self.ax_hist.set_title(title, fontsize=17)
        self.ax_hist.set_xlabel("Invariant Mass", fontsize=16)
        self.canvas.draw_idle()


def main():
    root = tk.Tk()
    HistVisualizerApp(root)
    root.mainloop()


if __name__ == "__main__":
    main()
