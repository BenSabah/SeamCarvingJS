/**
 * Client-side Seam Carving & Image Processing engine.
 * Faithful, cache-optimized JavaScript port of edu.cg.Retargeter and edu.cg.ImageProc
 * using flat typed arrays and incremental Forward Energy DP updates.
 */
(function (root) {
  'use strict';

  const LARGE_NUMBER = 0x3fffffff;
  const RED_U32 = (() => {
    const bytes = new Uint8Array([255, 0, 0, 255]);
    return new Uint32Array(bytes.buffer)[0];
  })();

  /**
   * Ensures an image object has a 4-byte-aligned Uint32Array view over its RGBA pixels.
   * @param {{width: number, height: number, data: Uint8ClampedArray}} img
   * @returns {Uint32Array}
   */
  function asUint32Pixels(img) {
    const { data, width, height } = img;
    const len = width * height;
    if (data.byteOffset % 4 === 0 && data.byteLength >= len * 4) {
      return new Uint32Array(data.buffer, data.byteOffset, len);
    }
    const copy = new Uint8ClampedArray(data);
    return new Uint32Array(copy.buffer, 0, len);
  }

  /**
   * Creates a new image buffer of the given dimensions.
   * @param {number} width
   * @param {number} height
   * @returns {{width: number, height: number, data: Uint8ClampedArray}}
   */
  function createImageBuffer(width, height) {
    return {
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    };
  }

  /**
   * Clones an image buffer.
   * @param {{width: number, height: number, data: Uint8ClampedArray}} img
   * @returns {{width: number, height: number, data: Uint8ClampedArray}}
   */
  function cloneImage(img) {
    return {
      width: img.width,
      height: img.height,
      data: new Uint8ClampedArray(img.data),
    };
  }

  class Retargeter {
    /**
     * Pre-processes seam order matrix using Forward Energy dynamic programming.
     * @param {{width: number, height: number, data: Uint8ClampedArray}} img
     * @param {number} k Number of seams to pre-process.
     * @param {boolean} isVertical True for vertical retargeting (rotates CW, carves, rotates CCW).
     * @param {{needSeamOrder?: boolean}} [options]
     */
    constructor(img, k, isVertical, options = {}) {
      this._init(img, k, isVertical, options);
      this._computeSeamsSync();
    }

    /**
     * Async factory with periodic yielding and progress callback for large seam counts.
     * @param {{width: number, height: number, data: Uint8ClampedArray}} img
     * @param {number} k
     * @param {boolean} isVertical
     * @param {{onProgress?: (done: number, total: number) => void, signal?: AbortSignal, needSeamOrder?: boolean}} [options]
     * @returns {Promise<Retargeter>}
     */
    static async createAsync(img, k, isVertical, options = {}) {
      const instance = Object.create(Retargeter.prototype);
      instance._init(img, k, isVertical, options);
      await instance._computeSeamsAsync(options);
      return instance;
    }

    _init(img, k, isVertical, options = {}) {
      this.isVertical = Boolean(isVertical);
      // Retargeter never mutates this.img, so horizontal mode can reference img directly.
      this.img = this.isVertical ? ImageProc.rotatePictureCW(img) : img;

      const width = this.img.width;
      const height = this.img.height;
      const maxCarvable = Math.max(0, width - 2);
      this.requestedK = Math.max(0, Math.trunc(k));
      this.k = Math.min(this.requestedK, maxCarvable);
      this.width = width;
      this.height = height;
      this.widthOfRelevance = width;
      this._needSeamOrder = options.needSeamOrder !== false;
      this._costsDirty = false;

      const totalPixels = width * height;
      this.helperMatrix = new Int32Array(totalPixels);
      this.grayScaleMatrix = new Uint8Array(totalPixels);
      this.costMatrix = new Int32Array(totalPixels);
      this.seamOrderMatrix = this._needSeamOrder ? new Int32Array(totalPixels) : null;
      this._seamCols = new Int32Array(height);

      const rgba = this.img.data;
      for (let y = 0; y < height; y++) {
        const rowOffset = y * width;
        for (let x = 0; x < width; x++) {
          const idx = rowOffset + x;
          const p = idx * 4;
          this.helperMatrix[idx] = x;
          this.grayScaleMatrix[idx] = Math.trunc(
            rgba[p] * 0.2989 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114
          );
        }
      }

      if (width >= 2 && height >= 1) {
        this._calculateFullCostsForWidth(width);
      }
    }

    /**
     * Full Forward Energy cost matrix calculation for initial width w.
     * @param {number} w
     */
    _calculateFullCostsForWidth(w) {
      const width = this.width;
      const height = this.height;
      const gray = this.grayScaleMatrix;
      const cost = this.costMatrix;

      if (w < 2) {
        for (let y = 0; y < height; y++) {
          cost[y * width] = LARGE_NUMBER;
        }
        this._costsDirty = false;
        return;
      }

      // Row 0 with sliding grayscale window.
      cost[0] = LARGE_NUMBER;
      cost[w - 1] = LARGE_NUMBER;
      if (w > 2) {
        let gL = gray[0];
        let gC = gray[1];
        for (let x = 1; x < w - 1; x++) {
          const gR = gray[x + 1];
          const d = gL - gR;
          cost[x] = d < 0 ? -d : d;
          gL = gC;
          gC = gR;
        }
      }

      // Remaining rows with Forward Energy DP and sliding window loads.
      for (let y = 1; y < height; y++) {
        const row = y * width;
        const prev = row - width;
        cost[row] = LARGE_NUMBER;
        cost[row + w - 1] = LARGE_NUMBER;

        if (w <= 2) continue;

        let gL = gray[row];
        let gC = gray[row + 1];
        let pL = cost[prev];
        let pC = cost[prev + 1];

        for (let x = 1; x < w - 1; x++) {
          const gR = gray[row + x + 1];
          const gU = gray[prev + x];
          const pR = cost[prev + x + 1];

          let center = gR - gL;
          if (center < 0) center = -center;
          let dUL = gU - gL;
          if (dUL < 0) dUL = -dUL;
          let dRU = gR - gU;
          if (dRU < 0) dRU = -dRU;

          const cCost = pC + center;
          const lCost = pL + center + dUL;
          const rCost = pR + center + dRU;

          let minCost = cCost;
          if (lCost < minCost) minCost = lCost;
          if (rCost < minCost) minCost = rCost;
          cost[row + x] = minCost;

          gL = gC;
          gC = gR;
          pL = pC;
          pC = pR;
        }
      }

      this._costsDirty = false;
    }

    /**
     * Incrementally updates costMatrix after removing seamCols[y] on each row.
     * Produces bit-for-bit identical costs to full recalculation while skipping
     * unaffected left prefixes and shifting unaffected right suffixes via copyWithin.
     * @param {number} oldW Width before seam removal.
     */
    _updateCostsIncremental(oldW) {
      const width = this.width;
      const height = this.height;
      const newW = oldW - 1;
      const gray = this.grayScaleMatrix;
      const cost = this.costMatrix;
      const seamCols = this._seamCols;

      if (newW <= 2) {
        for (let y = 0; y < height; y++) {
          const row = y * width;
          cost[row] = LARGE_NUMBER;
          if (newW === 2) cost[row + 1] = LARGE_NUMBER;
        }
        this._costsDirty = false;
        return;
      }

      // Row 0: only columns around seamCols[0] change; right suffix shifts left by 1.
      let sPrev = seamCols[0];
      let L = Math.max(1, sPrev - 1);
      let R = Math.min(newW - 2, sPrev);

      let firstChanged = R + 1;
      let lastChanged = L - 1;
      for (let x = L; x <= R; x++) {
        let d = gray[x - 1] - gray[x + 1];
        if (d < 0) d = -d;
        if (d !== cost[x] && firstChanged > R) firstChanged = x;
        if (d !== cost[x + 1]) lastChanged = x;
        cost[x] = d;
      }
      if (R + 1 <= newW - 2) {
        cost.copyWithin(R + 1, R + 2, oldW - 1);
      }
      cost[newW - 1] = LARGE_NUMBER;
      L = firstChanged > R ? newW : firstChanged;
      R = lastChanged;

      // Rows 1..height-1: propagate dirty cone [L, R] tightened by exact change bounds.
      for (let y = 1; y < height; y++) {
        const row = y * width;
        const prev = row - width;
        const s = seamCols[y];

        const rowL = Math.max(1, Math.min(L - 1, s - 1, sPrev));
        const rowR = Math.min(newW - 2, Math.max(R + 1, s, sPrev - 1));

        if (rowL <= rowR) {
          let first = rowR + 1;
          let last = rowL - 1;

          let gL = gray[row + rowL - 1];
          let gC = gray[row + rowL];
          let pL = cost[prev + rowL - 1];
          let pC = cost[prev + rowL];

          for (let x = rowL; x <= rowR; x++) {
            const gR = gray[row + x + 1];
            const gU = gray[prev + x];
            const pR = cost[prev + x + 1];

            let center = gR - gL;
            if (center < 0) center = -center;
            let dUL = gU - gL;
            if (dUL < 0) dUL = -dUL;
            let dRU = gR - gU;
            if (dRU < 0) dRU = -dRU;

            const cCost = pC + center;
            const lCost = pL + center + dUL;
            const rCost = pR + center + dRU;

            let minCost = cCost;
            if (lCost < minCost) minCost = lCost;
            if (rCost < minCost) minCost = rCost;

            if (minCost !== cost[row + x] && first > rowR) first = x;
            if (minCost !== cost[row + x + 1]) last = x;
            cost[row + x] = minCost;

            gL = gC;
            gC = gR;
            pL = pC;
            pC = pR;
          }

          if (rowR + 1 <= newW - 2) {
            cost.copyWithin(row + rowR + 1, row + rowR + 2, row + oldW - 1);
          }
          L = first > rowR ? newW : first;
          R = last;
        } else {
          if (rowR + 1 <= newW - 2) {
            cost.copyWithin(row + rowR + 1, row + rowR + 2, row + oldW - 1);
          }
          L = newW;
          R = -1;
        }

        cost[row + newW - 1] = LARGE_NUMBER;
        sPrev = s;
      }

      this._costsDirty = false;
    }

    /**
     * Extracts one minimum-energy seam, records its order, shifts pixels left, and updates costs.
     * @param {number} seamNumber 1-based seam index.
     * @param {boolean} updateCosts Whether to update costMatrix for subsequent seams.
     */
    _extractNextSeam(seamNumber, updateCosts) {
      const width = this.width;
      const height = this.height;
      const w = this.widthOfRelevance;
      if (w <= 2 || height < 1) return false;

      const cost = this.costMatrix;
      const gray = this.grayScaleMatrix;
      const helper = this.helperMatrix;
      const seamOrder = this.seamOrderMatrix;
      const seamCols = this._seamCols;

      const lastRow = (height - 1) * width;
      let curIndex = 1;
      let lowestCost = cost[lastRow + 1];
      for (let x = 2; x < w - 1; x++) {
        const c = cost[lastRow + x];
        if (c < lowestCost) {
          lowestCost = c;
          curIndex = x;
        }
      }

      seamCols[height - 1] = curIndex;
      if (seamOrder) {
        seamOrder[lastRow + helper[lastRow + curIndex]] = seamNumber;
      }
      gray.copyWithin(lastRow + curIndex, lastRow + curIndex + 1, lastRow + w);
      helper.copyWithin(lastRow + curIndex, lastRow + curIndex + 1, lastRow + w);

      for (let y = height - 2; y >= 0; y--) {
        const row = y * width;
        const leftVal = cost[row + curIndex - 1];
        const centerVal = cost[row + curIndex];
        const rightVal = cost[row + curIndex + 1];

        let min = leftVal;
        if (centerVal < min) min = centerVal;
        if (rightVal < min) min = rightVal;

        if (min === leftVal) {
          curIndex = curIndex - 1;
        } else if (min !== centerVal) {
          curIndex = curIndex + 1;
        }

        seamCols[y] = curIndex;
        if (seamOrder) {
          seamOrder[row + helper[row + curIndex]] = seamNumber;
        }
        gray.copyWithin(row + curIndex, row + curIndex + 1, row + w);
        helper.copyWithin(row + curIndex, row + curIndex + 1, row + w);
      }

      this.widthOfRelevance = w - 1;
      if (updateCosts) {
        this._updateCostsIncremental(w);
      } else {
        this._costsDirty = true;
      }
      return true;
    }

    _computeSeamsSync() {
      for (let i = 1; i <= this.k; i++) {
        if (!this._extractNextSeam(i, i < this.k)) break;
      }
    }

    async _computeSeamsAsync({ onProgress, signal } = {}) {
      let lastYield = performance.now();
      for (let i = 1; i <= this.k; i++) {
        if (signal && signal.aborted) {
          throw new DOMException('Operation aborted', 'AbortError');
        }
        if (!this._extractNextSeam(i, i < this.k)) break;
        if ((i & 3) === 0 || i === this.k) {
          const now = performance.now();
          if (now - lastYield >= 24) {
            if (onProgress) onProgress(i, this.k);
            await new Promise((resolve) => setTimeout(resolve, 0));
            lastYield = performance.now();
          }
        }
      }
      if (onProgress) onProgress(this.k, this.k);
    }

    /**
     * Produces the retargeted image with target width (or height if isVertical).
     * When isVertical is true, writes directly in CCW orientation to avoid an extra rotation buffer.
     * @param {number} newSize
     * @returns {{width: number, height: number, data: Uint8ClampedArray}}
     */
    retarget(newSize) {
      const width = this.width;
      const height = this.height;
      const squeeze = newSize <= width;
      const targetSize = squeeze
        ? Math.max(this.widthOfRelevance, Math.min(width, Math.trunc(newSize)))
        : width + this.k;

      const srcU32 = asUint32Pixels(this.img);

      if (this.isVertical) {
        // Output rotated CCW: width = height, height = targetSize; (x, y) -> (y, targetSize - x - 1).
        const res = createImageBuffer(height, targetSize);
        const dstU32 = asUint32Pixels(res);

        if (squeeze) {
          const helper = this.helperMatrix;
          const copyWidth = Math.min(this.widthOfRelevance, targetSize);
          for (let y = 0; y < height; y++) {
            const srcRow = y * width;
            for (let x = 0; x < copyWidth; x++) {
              const dstY = targetSize - x - 1;
              dstU32[dstY * height + y] = srcU32[srcRow + helper[srcRow + x]];
            }
          }
        } else {
          const seamOrder = this.seamOrderMatrix;
          for (let y = 0; y < height; y++) {
            const srcRow = y * width;
            let targetX = 0;
            for (let x = 0; x < width; x++) {
              const pixel = srcU32[srcRow + x];
              if (seamOrder[srcRow + x] > 0) {
                const dstY = targetSize - targetX++ - 1;
                dstU32[dstY * height + y] = pixel;
              }
              const dstY = targetSize - targetX++ - 1;
              dstU32[dstY * height + y] = pixel;
            }
          }
        }
        return res;
      }

      const res = createImageBuffer(targetSize, height);
      const dstU32 = asUint32Pixels(res);

      if (squeeze) {
        const helper = this.helperMatrix;
        const copyWidth = Math.min(this.widthOfRelevance, targetSize);
        for (let y = 0; y < height; y++) {
          const srcRow = y * width;
          const dstRow = y * targetSize;
          for (let x = 0; x < copyWidth; x++) {
            dstU32[dstRow + x] = srcU32[srcRow + helper[srcRow + x]];
          }
        }
      } else {
        const seamOrder = this.seamOrderMatrix;
        for (let y = 0; y < height; y++) {
          const srcRow = y * width;
          const dstRow = y * targetSize;
          let targetX = 0;
          for (let x = 0; x < width; x++) {
            const pixel = srcU32[srcRow + x];
            if (seamOrder[srcRow + x] > 0) {
              dstU32[dstRow + targetX++] = pixel;
            }
            dstU32[dstRow + targetX++] = pixel;
          }
        }
      }

      return res;
    }

    /**
     * Highlights seams selected for removal or duplication in solid red (#FF0000).
     * @param {number} newSize
     * @returns {{width: number, height: number, data: Uint8ClampedArray}}
     */
    showSeams(newSize) {
      if (!this.seamOrderMatrix) {
        throw new Error('Retargeter was initialized with needSeamOrder: false.');
      }
      const width = this.width;
      const height = this.height;
      let gap = Math.abs(width - Math.trunc(newSize));
      if (gap > this.k) gap = this.k;

      const srcU32 = asUint32Pixels(this.img);
      const seamOrder = this.seamOrderMatrix;

      if (this.isVertical) {
        const res = createImageBuffer(height, width);
        const dstU32 = asUint32Pixels(res);
        for (let y = 0; y < height; y++) {
          const srcRow = y * width;
          for (let x = 0; x < width; x++) {
            const idx = srcRow + x;
            const val = seamOrder[idx];
            const dstY = width - x - 1;
            dstU32[dstY * height + y] = val !== 0 && val <= gap ? RED_U32 : srcU32[idx];
          }
        }
        return res;
      }

      const res = createImageBuffer(width, height);
      const dstU32 = asUint32Pixels(res);
      for (let i = 0, len = width * height; i < len; i++) {
        const val = seamOrder[i];
        dstU32[i] = val !== 0 && val <= gap ? RED_U32 : srcU32[i];
      }
      return res;
    }

    getCostMatrix() {
      if (this._costsDirty) {
        this._calculateFullCostsForWidth(this.widthOfRelevance);
      }
      return this.costMatrix;
    }

    getSeamOrderMatrix() {
      return this.seamOrderMatrix;
    }
  }

  function _retargetAxis(img, targetSize, isVertical) {
    const target = Math.max(2, Math.trunc(targetSize));
    let current = img;
    const getDim = (im) => (isVertical ? im.height : im.width);

    if (target === getDim(current)) return cloneImage(current);
    if (target < getDim(current)) {
      return new Retargeter(current, getDim(current) - target, isVertical, {
        needSeamOrder: false,
      }).retarget(target);
    }
    while (getDim(current) < target) {
      const dim = getDim(current);
      const stepTarget = Math.min(target, dim + Math.max(1, dim - 2));
      current = new Retargeter(current, stepTarget - dim, isVertical).retarget(stepTarget);
    }
    return current;
  }

  async function _retargetAxisAsync(img, targetSize, isVertical, options = {}) {
    const target = Math.max(2, Math.trunc(targetSize));
    let current = img;
    const getDim = (im) => (isVertical ? im.height : im.width);

    if (target === getDim(current)) return cloneImage(current);
    if (target < getDim(current)) {
      const r = await Retargeter.createAsync(current, getDim(current) - target, isVertical, {
        ...options,
        needSeamOrder: false,
      });
      return r.retarget(target);
    }
    const totalDelta = target - getDim(current);
    let doneBase = 0;
    while (getDim(current) < target) {
      const dim = getDim(current);
      const stepTarget = Math.min(target, dim + Math.max(1, dim - 2));
      const stepK = stepTarget - dim;
      const r = await Retargeter.createAsync(current, stepK, isVertical, {
        signal: options.signal,
        onProgress: options.onProgress
          ? (d) => options.onProgress(doneBase + d, totalDelta)
          : undefined,
      });
      current = r.retarget(stepTarget);
      doneBase += stepK;
    }
    return current;
  }

  const ImageProc = {
    createImageBuffer,
    cloneImage,

    /**
     * Subsamples an image by taking every factor-th pixel in x and y.
     * @param {{width: number, height: number, data: Uint8ClampedArray}} img
     * @param {number} factor
     */
    scaleDown(img, factor) {
      const f = Math.trunc(factor);
      if (!Number.isFinite(f) || f <= 0) {
        throw new Error('Scale factor must be a positive integer.');
      }
      const newWidth = Math.floor(img.width / f);
      const newHeight = Math.floor(img.height / f);
      if (newWidth < 1 || newHeight < 1) {
        throw new Error('Image is too small to scale down by factor ' + f + '.');
      }
      const out = createImageBuffer(newWidth, newHeight);
      const srcU32 = asUint32Pixels(img);
      const dstU32 = asUint32Pixels(out);

      for (let y = 0; y < newHeight; y++) {
        const srcRow = y * f * img.width;
        const dstRow = y * newWidth;
        for (let x = 0; x < newWidth; x++) {
          dstU32[dstRow + x] = srcU32[srcRow + x * f];
        }
      }
      return out;
    },

    retargetHorizontal(img, targetWidth) {
      return _retargetAxis(img, targetWidth, false);
    },

    retargetVertical(img, targetHeight) {
      return _retargetAxis(img, targetHeight, true);
    },

    retargetHorizontalAsync(img, targetWidth, options) {
      return _retargetAxisAsync(img, targetWidth, false, options);
    },

    retargetVerticalAsync(img, targetHeight, options) {
      return _retargetAxisAsync(img, targetHeight, true, options);
    },

    showSeamsHorizontal(img, targetWidth) {
      const w = Math.max(2, Math.trunc(targetWidth));
      return new Retargeter(img, Math.abs(img.width - w), false).showSeams(w);
    },

    showSeamsVertical(img, targetHeight) {
      const h = Math.max(2, Math.trunc(targetHeight));
      return new Retargeter(img, Math.abs(img.height - h), true).showSeams(h);
    },

    async showSeamsHorizontalAsync(img, targetWidth, options = {}) {
      const w = Math.max(2, Math.trunc(targetWidth));
      const r = await Retargeter.createAsync(img, Math.abs(img.width - w), false, options);
      return r.showSeams(w);
    },

    async showSeamsVerticalAsync(img, targetHeight, options = {}) {
      const h = Math.max(2, Math.trunc(targetHeight));
      const r = await Retargeter.createAsync(img, Math.abs(img.height - h), true, options);
      return r.showSeams(h);
    },

    /**
     * Converts image to grayscale using ITU-R BT.601 weights (0.2989, 0.587, 0.114).
     */
    grayScale(img) {
      const { width, height, data } = img;
      const res = createImageBuffer(width, height);
      const out = res.data;
      const len = width * height * 4;

      for (let i = 0; i < len; i += 4) {
        const val = Math.trunc(data[i] * 0.2989 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
        out[i] = val;
        out[i + 1] = val;
        out[i + 2] = val;
        out[i + 3] = data[i + 3];
      }
      return res;
    },

    /**
     * Calculates gradient magnitude from red channel differences against left and top neighbors.
     * Matches gradientMagnitude() in ImageProc.java.
     */
    gradientMagnitude(img) {
      const { width, height, data } = img;
      const res = createImageBuffer(width, height);
      const out = res.data;

      for (let x = 0; x < width; x++) {
        out[x * 4 + 3] = data[x * 4 + 3];
      }
      for (let y = 1; y < height; y++) {
        const row = y * width;
        out[row * 4 + 3] = data[row * 4 + 3];
        for (let x = 1; x < width; x++) {
          const p = (row + x) * 4;
          const pAbove = (row - width + x) * 4;
          const pLeft = (row + x - 1) * 4;
          const current = data[p];
          const above = data[pAbove];
          const left = data[pLeft];
          const val = Math.min(255, Math.trunc(Math.hypot(left - current, above - current)));
          out[p] = val;
          out[p + 1] = val;
          out[p + 2] = val;
          out[p + 3] = data[p + 3];
        }
      }
      return res;
    },

    /**
     * Rotates image 90 degrees clockwise: (x, y) -> (height - y - 1, x).
     */
    rotatePictureCW(img) {
      const { width, height } = img;
      const res = createImageBuffer(height, width);
      const srcU32 = asUint32Pixels(img);
      const dstU32 = asUint32Pixels(res);

      for (let y = 0; y < height; y++) {
        const srcRow = y * width;
        const dstX = height - y - 1;
        for (let x = 0; x < width; x++) {
          dstU32[x * height + dstX] = srcU32[srcRow + x];
        }
      }
      return res;
    },

    /**
     * Rotates image 90 degrees counter-clockwise: (x, y) -> (y, width - x - 1).
     */
    rotatePictureCCW(img) {
      const { width, height } = img;
      const res = createImageBuffer(height, width);
      const srcU32 = asUint32Pixels(img);
      const dstU32 = asUint32Pixels(res);

      for (let y = 0; y < height; y++) {
        const srcRow = y * width;
        for (let x = 0; x < width; x++) {
          const dstY = width - x - 1;
          dstU32[dstY * height + y] = srcU32[srcRow + x];
        }
      }
      return res;
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ImageProc, Retargeter };
  } else {
    root.ImageProc = ImageProc;
    root.Retargeter = Retargeter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
