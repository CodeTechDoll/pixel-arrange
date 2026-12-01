const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const test = require('node:test');
const sourceCode = fs.readFileSync(path.join(__dirname, 'morph.js'), 'utf8');
const { matchPixels, frameLayout } = vm.runInNewContext(sourceCode + '\n;({matchPixels, frameLayout})');

function picture(gridSize, getColor) {
  return Uint8Array.from(Array.from({ length: gridSize * gridSize }, (_, id) => [...getColor(id), 255]).flat());
}

test('an exactly attainable target is recovered, including repeated colors', () => {
  const gridSize = 11;
  const ink = i => [i % 7 * 30, i % 4 * 70, 200];
  const source = picture(gridSize, ink);
  const target = picture(gridSize, i => ink((i * 17 + 12) % (gridSize * gridSize)));
  const failOnSplit = () => assert.fail('Identical color counts should use the direct pairing');
  const mapping = matchPixels(source, target, gridSize, failOnSplit);
  const finalLayout = frameLayout(mapping, gridSize, 1);
  for (const [cell, id] of finalLayout.entries()) {
    assert.deepEqual(source.subarray(4 * id, 4 * id + 4), target.subarray(4 * cell, 4 * cell + 4));
  }
});

test('every frame covers every pixel exactly once on odd and even grids', () => {
  for (const gridSize of [1, 7, 32]) {
    const source = picture(gridSize, i => [47 * i % 256, 7 * i % 256, 133 * i % 256]);
    const target = picture(gridSize, i => [i % gridSize * 7, 92, i % 19]);
    const mapping = matchPixels(source, target, gridSize);
    const ids = Array.from({ length: gridSize * gridSize }, (_, i) => i);
    for (const t of [0, .01, .2, .5, .8, .99, 1]) {
      const frame = Array.from(frameLayout(mapping, gridSize, t));
      assert.deepEqual(frame.slice().sort((a, b) => a - b), ids);
      if (t === 0) assert.deepEqual(frame, ids);
      if (t === 1) frame.forEach((id, slot) => assert.equal(mapping[id], slot));
    }
  }
});

test('with different palettes, the dark source colors move to the target silhouette', () => {
  const gridSize = 24;
  const inner = i => Math.hypot(i % gridSize - 12, Math.floor(i / gridSize) - 12) < 7;
  const source = picture(gridSize, i => inner((i + 111) % (gridSize * gridSize)) ? [12, 4, 2] : [245, 189, 116]);
  const target = picture(gridSize, i => inner(i) ? [6, 20, 80] : [210, 245, 255]);
  const end = frameLayout(matchPixels(source, target, gridSize), gridSize, 1);
  const correct = end.reduce((sum, id, cell) => sum + ((source[4 * id] < 100) === inner(cell)), 0);
  assert.ok(correct / end.length > .98);
});

test('crossing paths still fill the grid when all desired midpoints coincide', () => {
  const size = 64;
  const count = size * size;
  // A half-turn around the center sends each cell to its opposite.
  const rotated = Uint32Array.from({ length: count }, (_, id) => count - 1 - id);
  const layout = frameLayout(rotated, size, .5);
  const seen = new Set(layout);
  assert.equal(seen.size, count);
  const center = (size - 1) / 2;
  let farFromMidpoint = 0;
  for (const [cell, id] of layout.entries()) {
    assert.ok(id < count);
    const midX = ((id % size) + (rotated[id] % size)) / 2;
    const midY = (Math.floor(id / size) + Math.floor(rotated[id] / size)) / 2;
    assert.equal(midX, center);
    assert.equal(midY, center);
    if (Math.hypot(cell % size - midX, Math.floor(cell / size) - midY) > size / 4) {
      farFromMidpoint++;
    }
  }
  assert.ok(farFromMidpoint > count / 2);
});

test('the split trace covers both child pairs down to the same matches as the unobserved run', () => {
  const gridSize = 3;
  const source = picture(gridSize, id => [id * 21, 150, 24]);
  const target = picture(gridSize, id => [45, 19, 240 - id * 23]);
  const splits = [];
  const mapping = matchPixels(source, target, gridSize, split => splits.push(split));
  assert.deepEqual(mapping, matchPixels(source, target, gridSize));

  // Each pending group must be consumed by a split or by a single output pair.
  const key = ids => Array.from(ids).sort((a, b) => a - b).join(',');
  const allIds = Array.from({ length: gridSize * gridSize }, (_, id) => id);
  const pending = new Map([[key(allIds), key(allIds)]]);
  const leaves = new Set();
  for (const { lower, upper } of splits) {
    const sourceGroup = key([...lower.source, ...upper.source]);
    assert.equal(pending.get(sourceGroup), key([...lower.target, ...upper.target]));
    pending.delete(sourceGroup);
    const sizeDifference = upper.source.length - lower.source.length;
    assert.ok(sizeDifference === 0 || sizeDifference === 1);
    for (const group of [lower, upper]) {
      assert.equal(group.source.length, group.target.length);
      if (group.source.length === 1) {
        assert.equal(mapping[group.source[0]], group.target[0]);
        leaves.add(group.source[0]);
      } else {
        pending.set(key(group.source), key(group.target));
      }
    }
  }
  assert.equal(pending.size, 0);
  assert.deepEqual([...leaves].sort((a, b) => a - b), allIds);
});
