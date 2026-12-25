(() => {
  'use strict';

  const LARGE_DIM_THRESHOLD = 900;

  const els = {
    fileInput: document.getElementById('fileInput'),
    btnOpen: document.getElementById('btnOpen'),
    btnOpenUrl: document.getElementById('btnOpenUrl'),
    btnEmptyOpen: document.getElementById('btnEmptyOpen'),
    btnEmptyUrl: document.getElementById('btnEmptyUrl'),
    btnSample: document.getElementById('btnSample'),
    btnEmptySample: document.getElementById('btnEmptySample'),
    urlBar: document.getElementById('urlBar'),
    inputImageUrl: document.getElementById('inputImageUrl'),
    btnLoadUrl: document.getElementById('btnLoadUrl'),
    btnCloseUrl: document.getElementById('btnCloseUrl'),
    urlError: document.getElementById('urlError'),
    btnUndo: document.getElementById('btnUndo'),
    btnReset: document.getElementById('btnReset'),
    btnSave: document.getElementById('btnSave'),
    inputWidth: document.getElementById('inputWidth'),
    inputHeight: document.getElementById('inputHeight'),
    badgeWidthDelta: document.getElementById('badgeWidthDelta'),
    badgeHeightDelta: document.getElementById('badgeHeightDelta'),
    previewStatus: document.getElementById('previewStatus'),
    btnRetarget: document.getElementById('btnRetarget'),
    btnShowSeams: document.getElementById('btnShowSeams'),
    btnClearPreview: document.getElementById('btnClearPreview'),
    btnBannerScaleDown: document.getElementById('btnBannerScaleDown'),
    largeImageBanner: document.getElementById('largeImageBanner'),
    viewport: document.getElementById('viewport'),
    emptyState: document.getElementById('emptyState'),
    stageWrapper: document.getElementById('stageWrapper'),
    dimBadge: document.getElementById('dimBadge'),
    resizeFrame: document.getElementById('resizeFrame'),
    resizeGhost: document.getElementById('resizeGhost'),
    resizeGhostLabel: document.getElementById('resizeGhostLabel'),
    canvas: document.getElementById('canvas'),
    progressOverlay: document.getElementById('progressOverlay'),
    progressLabel: document.getElementById('progressLabel'),
    progressFill: document.getElementById('progressFill'),
    btnCancelOp: document.getElementById('btnCancelOp'),
  };

  const ctx = els.canvas.getContext('2d', { willReadFrequently: true });

  const state = {
    originalImage: null,
    currentImage: null,
    previewImage: null,
    filename: 'image.png',
    undoStack: [],
    isBusy: false,
    abortController: null,
  };

  function updateDeltaBadges() {
    if (!state.currentImage) return;
    const targetW = parseInt(els.inputWidth.value, 10);
    const targetH = parseInt(els.inputHeight.value, 10);

    applyDeltaBadge(els.badgeWidthDelta, targetW, state.currentImage.width);
    applyDeltaBadge(els.badgeHeightDelta, targetH, state.currentImage.height);
  }

  function applyDeltaBadge(badgeEl, target, current) {
    badgeEl.classList.remove('is-squeeze', 'is-stretch');
    if (!Number.isFinite(target)) {
      badgeEl.textContent = '—';
      return;
    }
    const diff = target - current;
    if (diff < 0) {
      badgeEl.textContent = diff + ' px';
      badgeEl.classList.add('is-squeeze');
    } else if (diff > 0) {
      badgeEl.textContent = '+' + diff + ' px';
      badgeEl.classList.add('is-stretch');
    } else {
      badgeEl.textContent = '0 px';
    }
  }

  function renderCurrentImage({ preserveInputs = false } = {}) {
    const baseImg = state.currentImage;
    if (!baseImg) return;

    const displayImg = state.previewImage || baseImg;
    els.canvas.width = displayImg.width;
    els.canvas.height = displayImg.height;
    const imgData = new ImageData(new Uint8ClampedArray(displayImg.data), displayImg.width, displayImg.height);
    ctx.putImageData(imgData, 0, 0);

    els.emptyState.hidden = true;
    els.stageWrapper.hidden = false;
    els.dimBadge.textContent = `${baseImg.width} \u00d7 ${baseImg.height} px`;
    if (!preserveInputs) {
      els.inputWidth.value = String(baseImg.width);
      els.inputHeight.value = String(baseImg.height);
    }
    els.largeImageBanner.hidden = Math.max(baseImg.width, baseImg.height) <= LARGE_DIM_THRESHOLD;
    els.previewStatus.hidden = !state.previewImage;
    els.btnClearPreview.hidden = !state.previewImage;

    updateDeltaBadges();
    syncControls();
  }

  function syncControls() {
    const hasImage = Boolean(state.currentImage);
    const disabled = !hasImage || state.isBusy;

    document.querySelectorAll('[data-requires-image]').forEach((el) => {
      el.disabled = disabled;
    });
    els.inputWidth.disabled = disabled;
    els.inputHeight.disabled = disabled;
    els.btnSave.disabled = disabled;
    els.btnReset.disabled = !state.originalImage || state.isBusy;
    els.btnUndo.disabled = state.undoStack.length === 0 || state.isBusy;
    els.btnOpen.disabled = state.isBusy;
    els.btnOpenUrl.disabled = state.isBusy;
    els.btnSample.disabled = state.isBusy;
    els.btnClearPreview.disabled = state.isBusy;
  }

  function loadImageBuffer(imgBuffer, name) {
    state.originalImage = ImageProc.cloneImage(imgBuffer);
    state.currentImage = ImageProc.cloneImage(imgBuffer);
    state.previewImage = null;
    state.filename = name || 'image.png';
    state.undoStack = [];
    renderCurrentImage();
  }

  function loadFromHtmlImage(htmlImg, name) {
    const w = htmlImg.naturalWidth || htmlImg.width;
    const h = htmlImg.naturalHeight || htmlImg.height;
    if (w < 2 || h < 2) {
      alert('Image must be at least 2x2 pixels.');
      return;
    }
    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const offCtx = offscreen.getContext('2d');
    offCtx.drawImage(htmlImg, 0, 0);
    const raw = offCtx.getImageData(0, 0, w, h);
    loadImageBuffer({ width: w, height: h, data: raw.data }, name);
  }

  function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      alert('Please select a valid image file.');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      loadFromHtmlImage(img, file.name);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      alert("Can't open image file.");
    };
    img.src = url;
  }

  function showUrlError(msg) {
    if (!msg) {
      els.urlError.hidden = true;
      els.urlError.textContent = '';
    } else {
      els.urlError.textContent = msg;
      els.urlError.hidden = false;
    }
  }

  function openUrlBar(prefill) {
    els.urlBar.hidden = false;
    showUrlError('');
    if (typeof prefill === 'string') {
      els.inputImageUrl.value = prefill;
    }
    els.inputImageUrl.focus();
    els.inputImageUrl.select();
  }

  function closeUrlBar() {
    els.urlBar.hidden = true;
    showUrlError('');
  }

  function extractFilenameFromUrl(urlStr) {
    if (urlStr.startsWith('data:') || urlStr.startsWith('blob:')) {
      return 'linked-image.png';
    }
    try {
      const parsed = new URL(urlStr, window.location.href);
      const segments = parsed.pathname.split('/').filter(Boolean);
      const last = segments.length ? decodeURIComponent(segments[segments.length - 1]) : '';
      return last || 'linked-image.png';
    } catch {
      return 'linked-image.png';
    }
  }

  function loadFromUrl(rawUrl) {
    if (state.isBusy) return;
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      showUrlError('Please enter an image URL.');
      return;
    }

    let resolvedUrl;
    try {
      const parsed = new URL(trimmed, window.location.href);
      if (parsed.protocol === 'data:') {
        if (!trimmed.toLowerCase().startsWith('data:image/')) {
          showUrlError('Data URL must be an image (data:image/...).');
          return;
        }
        resolvedUrl = trimmed;
      } else if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'blob:') {
        resolvedUrl = parsed.href;
      } else {
        showUrlError('Unsupported URL protocol. Use https://, http://, or data:image/.');
        return;
      }
    } catch {
      showUrlError('Invalid URL format.');
      return;
    }

    showUrlError('');
    els.btnLoadUrl.disabled = true;
    els.btnLoadUrl.textContent = 'Loading...';

    const img = new Image();
    const isLocalData = resolvedUrl.startsWith('data:') || resolvedUrl.startsWith('blob:');
    if (!isLocalData) {
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
    }

    const cleanup = () => {
      els.btnLoadUrl.disabled = false;
      els.btnLoadUrl.textContent = 'Load';
    };

    img.onload = () => {
      cleanup();
      try {
        loadFromHtmlImage(img, extractFilenameFromUrl(resolvedUrl));
        closeUrlBar();
      } catch (err) {
        showUrlError(
          'Image loaded, but pixel access was blocked by browser CORS policy. Download the image or copy-paste it instead.'
        );
      }
    };

    img.onerror = () => {
      cleanup();
      showUrlError(
        'Could not load image from link. Make sure the URL points directly to an image and the server allows cross-origin (CORS) access.'
      );
    };

    img.src = resolvedUrl;
  }

  /**
   * Loads the bundled sample photograph (embedded as a data URI for file:// compatibility).
   */
  function loadSampleImage() {
    if (state.isBusy) return;
    const src = window.SAMPLE_IMAGE_DATA_URL || 'Assets/sample.jpg';
    const img = new Image();
    img.onload = () => loadFromHtmlImage(img, 'sample.jpg');
    img.onerror = () => alert("Can't load sample image.");
    img.src = src;
  }

  function showProgress(label, done, total) {
    els.progressOverlay.hidden = false;
    els.progressLabel.textContent = label;
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;
    els.progressFill.style.width = pct + '%';
  }

  function hideProgress() {
    els.progressOverlay.hidden = true;
    els.progressFill.style.width = '0%';
  }

  async function withBusyTask(label, fn) {
    if (!state.currentImage || state.isBusy) return null;
    state.isBusy = true;
    state.abortController = new AbortController();
    syncControls();

    const t0 = performance.now();
    try {
      const result = await fn({
        signal: state.abortController.signal,
        onProgress: (done, total) => {
          showProgress(`${label}: seam ${done} / ${total}`, done, total);
        },
      });
      return { result, elapsed: Math.round(performance.now() - t0) };
    } catch (err) {
      if (!err || err.name !== 'AbortError') {
        alert('Operation failed: ' + (err && err.message ? err.message : String(err)));
      }
      return null;
    } finally {
      hideProgress();
      state.isBusy = false;
      state.abortController = null;
      syncControls();
    }
  }

  async function runOperation(label, fn) {
    const out = await withBusyTask(label, fn);
    if (!out) return;
    state.undoStack.push(state.currentImage);
    state.currentImage = out.result;
    state.previewImage = null;
    renderCurrentImage();
  }

  async function runPreview(label, fn) {
    const out = await withBusyTask(label, fn);
    if (!out) return;
    state.previewImage = out.result;
    renderCurrentImage({ preserveInputs: true });
  }

  function runTwoAxisProgress(opts, firstDelta, secondDelta, fn) {
    const total = firstDelta + secondDelta;
    let offset = 0;
    const makeOpts = (delta) => ({
      signal: opts.signal,
      onProgress: (done) => {
        if (opts.onProgress) opts.onProgress(offset + done, total);
      },
    });
    return fn(makeOpts, (delta) => {
      offset += delta;
    });
  }

  function runRetargetSequence(targetW, targetH) {
    runOperation('Retargeting', async (opts) => {
      const dW = Math.abs(targetW - state.currentImage.width);
      const dH = Math.abs(targetH - state.currentImage.height);
      return runTwoAxisProgress(opts, dW, dH, async (makeOpts, advance) => {
        let next = state.currentImage;
        if (dW > 0) {
          next = await ImageProc.retargetHorizontalAsync(next, targetW, makeOpts(dW));
          advance(dW);
        }
        if (dH > 0) {
          next = await ImageProc.retargetVerticalAsync(next, targetH, makeOpts(dH));
        }
        return next;
      });
    });
  }

  function combineSeamPreviews(baseImg, overlayImgs) {
    const out = ImageProc.cloneImage(baseImg);
    const dst = new Uint32Array(out.data.buffer, out.data.byteOffset, out.width * out.height);
    const redPixel = (() => {
      const b = new Uint8Array([255, 0, 0, 255]);
      return new Uint32Array(b.buffer)[0];
    })();
    for (const overlay of overlayImgs) {
      const src = new Uint32Array(overlay.data.buffer, overlay.data.byteOffset, overlay.width * overlay.height);
      for (let i = 0; i < dst.length; i++) {
        if (src[i] === redPixel) dst[i] = redPixel;
      }
    }
    return out;
  }

  function readValidatedTarget(inputEl, label) {
    const val = parseInt(inputEl.value, 10);
    if (!Number.isFinite(val) || val < 2) {
      alert(`${label} must be an integer >= 2.`);
      return null;
    }
    return val;
  }

  // Topbar & empty state events
  els.btnOpen.addEventListener('click', () => els.fileInput.click());
  els.btnEmptyOpen.addEventListener('click', () => els.fileInput.click());
  els.btnOpenUrl.addEventListener('click', () => {
    if (els.urlBar.hidden) openUrlBar();
    else closeUrlBar();
  });
  els.btnEmptyUrl.addEventListener('click', () => openUrlBar());
  els.btnCloseUrl.addEventListener('click', closeUrlBar);
  els.urlBar.addEventListener('submit', (e) => {
    e.preventDefault();
    loadFromUrl(els.inputImageUrl.value);
  });
  els.inputImageUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeUrlBar();
  });
  els.fileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleFile(file);
    e.target.value = '';
  });

  els.btnSample.addEventListener('click', loadSampleImage);
  els.btnEmptySample.addEventListener('click', loadSampleImage);

  els.btnUndo.addEventListener('click', () => {
    if (!state.undoStack.length || state.isBusy) return;
    state.currentImage = state.undoStack.pop();
    state.previewImage = null;
    renderCurrentImage();
  });

  els.btnReset.addEventListener('click', () => {
    if (!state.originalImage || state.isBusy) return;
    state.currentImage = ImageProc.cloneImage(state.originalImage);
    state.previewImage = null;
    state.undoStack = [];
    renderCurrentImage();
  });

  els.btnSave.addEventListener('click', () => {
    if (!state.currentImage) return;
    const active = state.previewImage || state.currentImage;
    const baseName = state.filename.replace(/\.[^.]+$/, '');
    const suffix = state.previewImage ? '_seams' : '';
    const outName = `${baseName}_${active.width}x${active.height}${suffix}.png`;
    els.canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  });

  // Width/Height live delta badges
  els.inputWidth.addEventListener('input', updateDeltaBadges);
  els.inputHeight.addEventListener('input', updateDeltaBadges);

  // Unified Retarget (runs horizontal then vertical on the working image) & non-destructive Show Seams
  els.btnRetarget.addEventListener('click', () => {
    const w = readValidatedTarget(els.inputWidth, 'Target width');
    const h = readValidatedTarget(els.inputHeight, 'Target height');
    if (w === null || h === null || !state.currentImage) return;
    if (w === state.currentImage.width && h === state.currentImage.height) {
      if (state.previewImage) {
        state.previewImage = null;
        renderCurrentImage({ preserveInputs: true });
      }
      return;
    }
    runRetargetSequence(w, h);
  });

  els.btnShowSeams.addEventListener('click', () => {
    const w = readValidatedTarget(els.inputWidth, 'Target width');
    const h = readValidatedTarget(els.inputHeight, 'Target height');
    if (w === null || h === null || !state.currentImage) return;

    const dW = Math.abs(w - state.currentImage.width);
    const dH = Math.abs(h - state.currentImage.height);
    if (dW === 0 && dH === 0) {
      state.previewImage = null;
      renderCurrentImage({ preserveInputs: true });
      return;
    }

    runPreview('Finding seams', (opts) =>
      runTwoAxisProgress(opts, dW, dH, async (makeOpts, advance) => {
        const overlays = [];
        if (dW > 0) {
          overlays.push(await ImageProc.showSeamsHorizontalAsync(state.currentImage, w, makeOpts(dW)));
          advance(dW);
        }
        if (dH > 0) {
          overlays.push(await ImageProc.showSeamsVerticalAsync(state.currentImage, h, makeOpts(dH)));
        }
        return overlays.length === 1
          ? overlays[0]
          : combineSeamPreviews(state.currentImage, overlays);
      })
    );
  });

  els.btnClearPreview.addEventListener('click', () => {
    if (!state.previewImage || state.isBusy) return;
    state.previewImage = null;
    renderCurrentImage({ preserveInputs: true });
  });

  els.btnBannerScaleDown.addEventListener('click', () => {
    runOperation('Scale down', () => ImageProc.scaleDown(state.currentImage, 2));
  });

  els.btnCancelOp.addEventListener('click', () => {
    if (state.abortController) state.abortController.abort();
  });

  // Drag & drop + Clipboard paste
  ['dragenter', 'dragover'].forEach((evt) => {
    els.viewport.addEventListener(evt, (e) => {
      e.preventDefault();
      els.viewport.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    els.viewport.addEventListener(evt, (e) => {
      e.preventDefault();
      els.viewport.classList.remove('is-dragover');
    });
  });
  els.viewport.addEventListener('drop', (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  window.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) handleFile(file);
        return;
      }
    }
    const active = document.activeElement;
    const isTyping = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
    if (isTyping) return;
    const text = (e.clipboardData.getData('text/plain') || '').trim();
    if (/^(https?:\/\/|data:image\/)/i.test(text)) {
      openUrlBar(text);
      loadFromUrl(text);
    }
  });

  // BONUS: Interactive frame drag-resize (mirrors ImageWindow.java componentResized)
  let dragSession = null;
  els.resizeFrame.querySelectorAll('.resize-handle').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      if (!state.currentImage || state.isBusy) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      dragSession = {
        axis: handle.dataset.axis,
        startX: e.clientX,
        startY: e.clientY,
        startW: state.currentImage.width,
        startH: state.currentImage.height,
        targetW: state.currentImage.width,
        targetH: state.currentImage.height,
      };
      els.resizeGhost.hidden = false;
      updateGhostBox();
    });

    handle.addEventListener('pointermove', (e) => {
      if (!dragSession) return;
      const dx = Math.round(e.clientX - dragSession.startX);
      const dy = Math.round(e.clientY - dragSession.startY);
      if (dragSession.axis.includes('x')) {
        dragSession.targetW = Math.max(2, dragSession.startW + dx);
      }
      if (dragSession.axis.includes('y')) {
        dragSession.targetH = Math.max(2, dragSession.startH + dy);
      }
      updateGhostBox();
    });

    const finishDrag = () => {
      if (!dragSession) return;
      const { targetW, targetH, startW, startH } = dragSession;
      dragSession = null;
      els.resizeGhost.hidden = true;

      if (targetW === startW && targetH === startH) return;
      runRetargetSequence(targetW, targetH);
    };

    handle.addEventListener('pointerup', finishDrag);
    handle.addEventListener('pointercancel', () => {
      dragSession = null;
      els.resizeGhost.hidden = true;
    });
  });

  function updateGhostBox() {
    if (!dragSession) return;
    els.resizeGhost.style.width = dragSession.targetW + 'px';
    els.resizeGhost.style.height = dragSession.targetH + 'px';
    els.resizeGhostLabel.textContent = `${dragSession.targetW} \u00d7 ${dragSession.targetH}`;
  }
})();
