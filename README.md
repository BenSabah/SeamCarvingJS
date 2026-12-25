<p align="center">
  <img src="Assets/logo.png" alt="Seam Carving Studio Logo" />
</p>

<h1 align="center">Seam Carving Studio</h1>

<p align="center">
  A zero-dependency, 100% client-side web app for content-aware image retargeting using the <strong>Forward Energy</strong> dynamic programming seam carving algorithm.
</p>

## Features

- **Forward Energy seam carving** — JavaScript port of `Retargeter` / `ImageProc` using flat typed arrays (`Int32Array`,
  `Uint8Array`, `Uint32Array`) and incremental DP updates for fast horizontal and vertical retargeting.
- **Shrink & stretch images** — Resize by exact pixel dimensions with live delta badges, or drag the interactive right,
  bottom, and corner resize handles to retarget directly on the canvas.
- **Seam visualization** — Preview computed seams overlaid in red before applying, and clear the preview at any time.
- **Multiple image sources** — Open local files, drag & drop onto the viewport, paste an image or link from the
  clipboard, load from a URL (`https://...` or `data:image/...`), or launch with the built-in sample photo.
- **Non-blocking progress UI** — Asynchronous seam computation yields periodically with a live progress bar and
  **Cancel** button for large operations.
- **Large image advisory** — Automatically warns when an image exceeds 900 px and offers a one-click **Scale Down ÷2**
  option.
- **Undo, reset & PNG export** — Full undo stack, one-click reset to the original image, and instant **Save as PNG**.
- **Privacy-first** — Everything runs locally in your browser with no backend or build step.

## Requirements

- Any modern desktop or mobile web browser (HTML5 Canvas & ES6+).
- No build tools, Node.js, or server required to run.

## Try Online

Launch the live app on [GitHub Pages](https://bensabah.github.io/SeamCarvingJS/).

## Usage

1. Load an image via **Open Image...**, **Load URL...**, **Try Sample**, drag & drop, or clipboard paste.
2. Enter a target **Width** and/or **Height** in pixels (or drag the edge/corner handles on the image frame).
3. Click **Show Seams** to preview the seams that will be removed or inserted.
4. Click **Retarget** to apply the resize (use **Cancel** if you want to abort a long computation).
5. Use **Undo** or **Reset to Original** to revert changes, and **Save as PNG** to download the result.

## Running Locally

Open `index.html` directly in a browser, or serve the folder with any static HTTP server:

```powershell
# Example using Python
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Project Structure

- [`index.html`](index.html) — App shell, toolbar, retarget controls, and canvas workspace.
- [`styles.css`](styles.css) — Layout, theme, resize frame handles, and overlays.
- [`js/imageProc.js`](js/imageProc.js) — `Retargeter` and `ImageProc` Forward Energy seam carving engine.
- [`js/app.js`](js/app.js) — UI wiring, drag-to-resize handles, URL/file/clipboard loading, undo stack, and progress
  control.
- [`js/sampleImage.js`](js/sampleImage.js) — Embedded sample image loader.
- [`Assets/logo.png`](Assets/logo.png) — App logo (`128×128`).
- [`Assets/sample.jpg`](Assets/sample.jpg) — Default sample photograph.
