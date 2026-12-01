// A pixel ID is its row-major cell number: row * gridSize + column. The ID
// stays with the source tile even when groups or animation frames reorder it.
function pixelIds(count) {
  return Uint32Array.from({ length: count }, (_, index) => index);
}

// In-place quickselect. In [start, end), put the lowest (rank - start) IDs
// by the supplied ordering before rank. The two halves can remain unsorted.
function partitionAtRank(ids, start, end, rank, compare) {
  let left = start;
  let right = end - 1;
  while (left < right) {
    const pivotId = ids[Math.floor((left + right) / 2)];
    let scanLeft = left;
    let scanRight = right;
    while (scanLeft <= scanRight) {
      while (compare(ids[scanLeft], pivotId) < 0) scanLeft++;
      while (compare(ids[scanRight], pivotId) > 0) scanRight--;
      if (scanLeft <= scanRight) {
        const savedId = ids[scanLeft];
        ids[scanLeft] = ids[scanRight];
        ids[scanRight] = savedId;
        scanLeft++;
        scanRight--;
      }
    }
    if (rank <= scanRight) right = scanRight;
    else if (rank >= scanLeft) left = scanLeft;
    else return;
  }
}

// Three color bytes fit in one integer for equality checks and palette lookups.
// The browser has already composited transparency over white.
function rgbKey(rgba, pixelId) {
  const offset = pixelId * 4;
  return (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
}

function idsSortedByColor(rgba) {
  const ids = pixelIds(rgba.length / 4);
  const colorKeys = ids.map(id => rgbKey(rgba, id));
  return ids.sort((first, second) => colorKeys[first] - colorKeys[second] || first - second);
}

const featureNames = ['brightness', 'warmth', 'green contrast', 'horizontal position', 'vertical position'];

// One typed array per feature, indexed by pixel ID. Group splits rearrange IDs
// while the RGB pixels and feature values stay at their original addresses.
function measurePixelFeatures(rgba, gridSize) {
  const pixelCount = gridSize * gridSize;
  const features = featureNames.map(() => new Float32Array(pixelCount));
  const [brightness, warmth, greenContrast, horizontal, vertical] = features;
  for (let id = 0; id < pixelCount; id++) {
    const offset = id * 4;
    const red = rgba[offset];
    const green = rgba[offset + 1];
    const blue = rgba[offset + 2];
    brightness[id] = (54 * red + 183 * green + 19 * blue) / (256 * 255);
    warmth[id] = (red - blue) / 255 * 0.46;
    greenContrast[id] = (2 * green - red - blue) / 510 * 0.46;
    horizontal[id] = (id % gridSize) / gridSize * 0.14;
    vertical[id] = Math.floor(id / gridSize) / gridSize * 0.14;
  }

  // Combine the measured tone with its relative rank in this picture. Even
  // a dim source can supply the target's highlights. Tied tones share a rank.
  const darkestFirst = pixelIds(pixelCount).sort((a, b) => brightness[a] - brightness[b]);
  for (let start = 0; start < pixelCount;) {
    let end = start + 1;
    const tone = brightness[darkestFirst[start]];
    while (end < pixelCount && brightness[darkestFirst[end]] === tone) end++;
    const relativeRank = (start + end - 1) / (2 * Math.max(1, pixelCount - 1));
    for (let index = start; index < end; index++) {
      brightness[darkestFirst[index]] = 1.5 * relativeRank + 0.5 * tone;
    }
    start = end;
  }
  return features;
}

// Sum of squared deviations from the group mean. The groups being compared
// have equal counts, so this ranks features in the same order as variance.
function featureSpread(values, ids, start, end) {
  let sum = 0;
  let sumOfSquares = 0;
  for (let index = start; index < end; index++) {
    const value = values[ids[index]];
    sum += value;
    sumOfSquares += value * value;
  }
  return Math.max(0, sumOfSquares - sum * sum / (end - start));
}

// Return the destination cell for each source ID. The optional callback lets
// a diagram observe completed splits. Snapshots are copied only when requested.
function matchPixels(source, target, gridSize, onSplit) {
  const sourceIds = idsSortedByColor(source);
  const targetIds = idsSortedByColor(target);
  const destinationBySource = new Uint32Array(sourceIds.length);
  const sameColorsAndCounts = sourceIds.every((id, index) => rgbKey(source, id) === rgbKey(target, targetIds[index]));
  if (sameColorsAndCounts) {
    for (let index = 0; index < sourceIds.length; index++) {
      destinationBySource[sourceIds[index]] = targetIds[index];
    }
    return destinationBySource;
  }

  const sourceFeatures = measurePixelFeatures(source, gridSize);
  const targetFeatures = measurePixelFeatures(target, gridSize);

  // Each call is one node of an implicit binary tree: the same index range
  // in the two ID arrays represents two groups that must match each other.
  function pairGroups(start, end) {
    if (end - start === 1) {
      destinationBySource[sourceIds[start]] = targetIds[start];
      return;
    }

    let splitAxis = 0;
    let largestSharedSpread = -1;
    for (let axis = 0; axis < sourceFeatures.length; axis++) {
      const sharedSpread = Math.min(featureSpread(sourceFeatures[axis], sourceIds, start, end),
                                    featureSpread(targetFeatures[axis], targetIds, start, end));
      if (sharedSpread > largestSharedSpread) {
        splitAxis = axis;
        largestSharedSpread = sharedSpread;
      }
    }

    // Take the same number of lower-ranked cells on each side. Pixel ID
    // breaks ties at the median, including in completely flat regions.
    const middle = Math.floor((start + end) / 2);
    const sourceValues = sourceFeatures[splitAxis];
    const targetValues = targetFeatures[splitAxis];
    partitionAtRank(sourceIds, start, end, middle, (a, b) => sourceValues[a] - sourceValues[b] || a - b);
    partitionAtRank(targetIds, start, end, middle, (a, b) => targetValues[a] - targetValues[b] || a - b);
    onSplit?.({
      feature: featureNames[splitAxis],
      lower: { source: sourceIds.slice(start, middle), target: targetIds.slice(start, middle) },
      upper: { source: sourceIds.slice(middle, end), target: targetIds.slice(middle, end) },
    });
    pairGroups(start, middle);
    pairGroups(middle, end);
  }
  pairGroups(0, sourceIds.length);
  return destinationBySource;
}

// Return the source ID occupying each output cell. This is the reverse lookup
// direction from matchPixels. The first and last layouts are known exactly.
function frameLayout(destinationBySource, gridSize, fraction) {
  const sourceIds = pixelIds(gridSize * gridSize);
  if (fraction <= 0) return sourceIds;
  const sourceByCell = new Uint32Array(sourceIds.length);
  if (fraction >= 1) {
    for (const id of sourceIds) sourceByCell[destinationBySource[id]] = id;
    return sourceByCell;
  }

  // Smoothstep changes the speed on the line between the two endpoints.
  // Several tiles may aim at the same point, especially when paths cross.
  const progress = fraction * fraction * (3 - 2 * fraction);
  const desiredX = new Float32Array(sourceIds.length);
  const desiredY = new Float32Array(sourceIds.length);
  for (const id of sourceIds) {
    const startX = id % gridSize;
    const startY = Math.floor(id / gridSize);
    const destination = destinationBySource[id];
    desiredX[id] = startX + (destination % gridSize - startX) * progress;
    desiredY[id] = startY + (Math.floor(destination / gridSize) - startY) * progress;
  }
  const byX = (a, b) => desiredX[a] - desiredX[b] || desiredY[a] - desiredY[b] || a - b;
  const byY = (a, b) => desiredY[a] - desiredY[b] || desiredX[a] - desiredX[b] || a - b;

  // Split the actual rectangle on its longer side. Each half takes exactly
  // as many IDs as it has cells, so even a pile-up fills the entire frame.
  function fillRectangle(start, left, top, width, height) {
    if (width * height === 1) {
      sourceByCell[top * gridSize + left] = sourceIds[start];
      return;
    }
    const end = start + width * height;
    if (width >= height) {
      const leftWidth = Math.floor(width / 2);
      const cut = start + leftWidth * height;
      partitionAtRank(sourceIds, start, end, cut, byX);
      fillRectangle(start, left, top, leftWidth, height);
      fillRectangle(cut, left + leftWidth, top, width - leftWidth, height);
    } else {
      const topHeight = Math.floor(height / 2);
      const cut = start + topHeight * width;
      partitionAtRank(sourceIds, start, end, cut, byY);
      fillRectangle(start, left, top, width, topHeight);
      fillRectangle(cut, left, top + topHeight, width, height - topHeight);
    }
  }
  fillRectangle(0, 0, 0, gridSize, gridSize);
  return sourceByCell;
}
