/**
 * Clears a near-white background that touches the image border.
 * White enclosed by the drawing (eye whites, the steam puff) stays opaque.
 * Pixels on the cut get a soft alpha, and the white paper is unmixed from
 * those pixels so the outline does not keep a pale halo.
 *
 * `rgba` is straight alpha, width * height * 4.
 * Returns a new buffer.
 *
 * `options.enclosed` also clears near-white holes that do not touch the
 * border, between `y0` and `y1`. The wordmark uses that so the counters in
 * a, d, A, and o are transparent. The acorns do not: their eye whites and
 * steam puff are enclosed on purpose.
 */
export function knockOutNearWhite(rgba, width, height, options = {}) {
  const enclosed = options.enclosed === true;
  const y0 = options.y0 ?? 0;
  const y1 = options.y1 ?? height - 1;
  const src = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba);
  const out = new Uint8Array(src);
  const count = width * height;
  const background = new Uint8Array(count);

  // A pixel this close to paper, and this gray, is the backdrop.
  const hardDistance = 16;
  const hardChroma = 14;
  // Only pixels that touch the cleared backdrop are softened, and only when
  // they are still light. That stops the matte eating cream or eye white.
  const softDistance = 78;
  const softChroma = 48;

  function offset(pixel) {
    return pixel * 4;
  }

  function distanceFromWhite(pixel) {
    const i = offset(pixel);
    return Math.max(255 - src[i], 255 - src[i + 1], 255 - src[i + 2]);
  }

  function chroma(pixel) {
    const i = offset(pixel);
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    return Math.max(r, g, b) - Math.min(r, g, b);
  }

  function isPaper(pixel) {
    return distanceFromWhite(pixel) <= hardDistance && chroma(pixel) <= hardChroma;
  }

  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;

  function pushPaper(x, y) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const pixel = y * width + x;
    if (background[pixel] || !isPaper(pixel)) return;
    background[pixel] = 1;
    queue[tail] = pixel;
    tail += 1;
  }

  if (enclosed) {
    const top = Math.max(0, y0);
    const bottom = Math.min(height - 1, y1);
    for (let y = top; y <= bottom; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const pixel = y * width + x;
        if (src[pixel * 4 + 3] === 0 || !isPaper(pixel)) continue;
        background[pixel] = 1;
      }
    }
  } else {
    for (let x = 0; x < width; x += 1) {
      pushPaper(x, 0);
      pushPaper(x, height - 1);
    }
    for (let y = 0; y < height; y += 1) {
      pushPaper(0, y);
      pushPaper(width - 1, y);
    }

    while (head < tail) {
      const pixel = queue[head];
      head += 1;
      const x = pixel % width;
      const y = (pixel - x) / width;
      pushPaper(x - 1, y);
      pushPaper(x + 1, y);
      pushPaper(x, y - 1);
      pushPaper(x, y + 1);
    }
  }

  // Two-pixel fringe, 8-connected, so a one-pixel JPEG ring does not stay.
  const fringe = new Uint8Array(count);
  function considerFringe(x, y) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const pixel = y * width + x;
    if (background[pixel] || fringe[pixel]) return;
    if (distanceFromWhite(pixel) > softDistance || chroma(pixel) > softChroma) return;
    fringe[pixel] = 1;
  }

  for (let pixel = 0; pixel < count; pixel += 1) {
    if (!background[pixel]) continue;
    const x = pixel % width;
    const y = (pixel - x) / width;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        considerFringe(x + dx, y + dy);
      }
    }
  }

  const firstRing = [];
  for (let pixel = 0; pixel < count; pixel += 1) {
    if (fringe[pixel]) firstRing.push(pixel);
  }
  for (const pixel of firstRing) {
    const x = pixel % width;
    const y = (pixel - x) / width;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        considerFringe(x + dx, y + dy);
      }
    }
  }

  function clampChannel(value) {
    if (value < 0) return 0;
    if (value > 255) return 255;
    return Math.round(value);
  }

  for (let pixel = 0; pixel < count; pixel += 1) {
    const i = offset(pixel);
    if (background[pixel]) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }
    if (!fringe[pixel]) {
      if (!enclosed) out[i + 3] = 255;
      continue;
    }
    const min = Math.min(src[i], src[i + 1], src[i + 2]);
    const alpha = 255 - min;
    if (alpha < 10) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }
    if (alpha > 248) {
      out[i + 3] = 255;
      continue;
    }
    const coverage = alpha / 255;
    const keep = 1 - coverage;
    out[i] = clampChannel((src[i] - 255 * keep) / coverage);
    out[i + 1] = clampChannel((src[i + 1] - 255 * keep) / coverage);
    out[i + 2] = clampChannel((src[i + 2] - 255 * keep) / coverage);
    out[i + 3] = alpha;
  }

  return out;
}
