const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const test = require('node:test');
const sourceCode = fs.readFileSync(path.join(__dirname, 'morph.js'), 'utf8');
const { matchPixels, frameLayout } = vm.runInNewContext(sourceCode + '\n;({matchPixels, frameLayout})');

function picture(n, getColor) {
  return Uint8Array.from(Array.from({length: n * n}, (_, i) => [...getColor(i), 255]).flat());
}

test('an exactly attainable target is recovered, including repeated colors', () => {
  const n = 11;
  const ink = i => [i % 7 * 30, i % 4 * 70, 200];
  const a = picture(n, ink);
  const b = picture(n, i => ink((i * 17 + 12) % (n * n)));
  const end = frameLayout(matchPixels(a, b, n), n, 1);
  for (const [cell, id] of end.entries()) {
    assert.deepEqual(a.subarray(4 * id, 4 * id + 4), b.subarray(4 * cell, 4 * cell + 4));
  }
});

test('every frame covers every pixel exactly once on odd and even grids', () => {
  for (const n of [1, 7, 32]) {
    const a = picture(n, i => [47 * i % 256, 7 * i % 256, 133 * i % 256]);
    const b = picture(n, i => [i % n * 7, 92, i % 19]);
    const mapping = matchPixels(a, b, n);
    const ids = Array.from({ length: n * n }, (_, i) => i);
    for (const t of [0, .01, .2, .5, .8, .99, 1]) {
      const frame = Array.from(frameLayout(mapping, n, t));
      assert.deepEqual(frame.slice().sort((a, b) => a - b), ids);
      if (t === 0) assert.deepEqual(frame, ids);
      if (t === 1) frame.forEach((id, slot) => assert.equal(mapping[id], slot));
    }
  }
});

test('with different palettes, the dark source colors move to the target silhouette', () => {
  const n = 24;
  const inner = i => Math.hypot(i % n - 12, Math.floor(i / n) - 12) < 7;
  const a = picture(n, i => inner((i + 111) % (n * n)) ? [12, 4, 2] : [245, 189, 116]);
  const b = picture(n, i => inner(i) ? [6, 20, 80] : [210, 245, 255]);
  const end = frameLayout(matchPixels(a, b, n), n, 1);
  const correct = end.reduce((sum, id, cell) => sum + ((a[4 * id] < 100) === inner(cell)), 0);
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
