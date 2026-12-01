// The worker supplies opaque, equally sized RGBA square grids.
function sequence(count) {
  return Uint32Array.from({ length: count }, (_, i) => i);
}

// Partition an id array around rank k. The comparator breaks ties by id.
function selectRank(ids, start, end, k, compare) {
  let left = start;
  let right = end - 1;
  while (left < right) {
    const pivot = ids[(left + right) >>> 1];
    let i = left;
    let j = right;
    while (i <= j) {
      while (compare(ids[i], pivot) < 0) i++;
      while (compare(ids[j], pivot) > 0) j--;
      if (i <= j) {
        const saved = ids[i];
        ids[i++] = ids[j];
        ids[j--] = saved;
      }
    }
    if (k <= j) right = j;
    else if (k >= i) left = i;
    else break;
  }
}

function rgbKey(rgba, i) {
  const offset = i * 4;
  return (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
}

function descriptors(rgba, size) {
  const count = size * size;
  const fields = Array.from({ length: 5 }, () => new Float32Array(count));
  const [light, warmth, green, x, y] = fields;
  for (let i = 0; i < count; i++) {
    const [r, g, b] = rgba.subarray(i * 4, i * 4 + 3);
    light[i] = (54 * r + 183 * g + 19 * b) / 65280;
    warmth[i] = (r - b) / 255 * 0.46;
    green[i] = (2 * g - r - b) / 510 * 0.46;
    x[i] = (i % size) / size * 0.14;
    y[i] = Math.floor(i / size) / size * 0.14;
  }
  // Relative tones keep the face legible even in a very different exposure.
  // Give equal tones equal ranks, including a completely flat image.
  const order = sequence(count).sort((a, b) => light[a] - light[b]);
  for (let lo = 0; lo < count;) {
    let hi = lo + 1;
    const tone = light[order[lo]];
    while (hi < count && light[order[hi]] === tone) hi++;
    const rank = (lo + hi - 1) / (2 * Math.max(1, count - 1));
    for (let p = lo; p < hi; p++) light[order[p]] = 1.5 * rank + 0.5 * tone;
    lo = hi;
  }
  return fields;
}

function spread(field, ids, lo, hi) {
  let total = 0;
  let squares = 0;
  for (let i = lo; i < hi; i++) {
    const value = field[ids[i]];
    total += value;
    squares += value * value;
  }
  return Math.max(0, squares - total * total / (hi - lo));
}

function matchPixels(source, target, size) {
  const count = size * size;
  const destination = new Uint32Array(count);
  const byColor = (rgba) => {
    const keys = sequence(count).map(i => rgbKey(rgba, i));
    return sequence(count).sort((a, b) => keys[a] - keys[b] || a - b);
  };
  const a = byColor(source);
  const b = byColor(target);
  if (a.every((id, i) => rgbKey(source, id) === rgbKey(target, b[i]))) {
    for (let i = 0; i < count; i++) destination[a[i]] = b[i];
    return destination;
  }

  const sourceFields = descriptors(source, size);
  const targetFields = descriptors(target, size);
  function pair(lo, hi) {
    if (hi - lo === 1) {
      destination[a[lo]] = b[lo];
      return;
    }
    // Split both populations on the feature where they share the most variation.
    let bestAxis = 0;
    let bestSpread = -1;
    for (let axis = 0; axis < sourceFields.length; axis++) {
      const shared = Math.min(spread(sourceFields[axis], a, lo, hi),
                              spread(targetFields[axis], b, lo, hi));
      if (shared > bestSpread) {
        bestAxis = axis;
        bestSpread = shared;
      }
    }
    const mid = (lo + hi) >>> 1;
    const s = sourceFields[bestAxis];
    const t = targetFields[bestAxis];
    selectRank(a, lo, hi, mid, (i, j) => s[i] - s[j] || i - j);
    selectRank(b, lo, hi, mid, (i, j) => t[i] - t[j] || i - j);
    pair(lo, mid);
    pair(mid, hi);
  }
  pair(0, count);
  return destination;
}

// Return the source id occupying each output cell. Straight lines describe
// desired positions. Filling every cell can bend the visible paths substantially.
function frameLayout(destination, size, fraction) {
  const ids = sequence(size * size);
  if (fraction <= 0) return ids;
  const layout = new Uint32Array(ids.length);
  if (fraction >= 1) {
    for (const id of ids) layout[destination[id]] = id;
    return layout;
  }
  const t = fraction * fraction * (3 - 2 * fraction);
  const x = new Float32Array(ids.length);
  const y = new Float32Array(ids.length);
  for (const id of ids) {
    const fromX = id % size;
    const fromY = Math.floor(id / size);
    x[id] = fromX + ((destination[id] % size) - fromX) * t;
    y[id] = fromY + (Math.floor(destination[id] / size) - fromY) * t;
  }
  const byX = (i, j) => x[i] - x[j] || y[i] - y[j] || i - j;
  const byY = (i, j) => y[i] - y[j] || x[i] - x[j] || i - j;
  function place(start, left, top, width, height) {
    if (width * height === 1) {
      layout[top * size + left] = ids[start];
      return;
    }
    // Partition by desired position but allocate exactly the capacity of each half.
    // Rounding trajectories independently would overwrite pixels and leave holes.
    const end = start + width * height;
    if (width >= height) {
      const half = width >>> 1;
      const cut = start + half * height;
      selectRank(ids, start, end, cut, byX);
      place(start, left, top, half, height);
      place(cut, left + half, top, width - half, height);
    } else {
      const half = height >>> 1;
      const cut = start + half * width;
      selectRank(ids, start, end, cut, byY);
      place(start, left, top, width, half);
      place(cut, left, top + half, width, height - half);
    }
  }
  place(0, 0, 0, size, size);
  return layout;
}
