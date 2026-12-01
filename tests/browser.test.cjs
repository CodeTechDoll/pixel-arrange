const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const standalone = pathToFileURL(path.resolve(__dirname, '../docs/index.html')).href;
let browser;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function openPage(t, url = standalone) {
  const context = await browser.newContext({
    offline: url.startsWith('file:'),
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(url);
  await ready(page);
  return page;
}

function ready(page) {
  return page.waitForFunction(() => !document.getElementById('save').disabled);
}

async function uploadPng(page, kind, name, png) {
  await page.locator('#' + kind + '-file').setInputFiles({
    name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await page.getByText(name, { exact: true }).waitFor();
}

async function pickPattern(page, kind, width, reversed) {
  const png = await page.evaluate(({ width, reversed }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = reversed ? 'blue' : 'red';
    ctx.fillRect(0, 0, width, 64);
    ctx.fillStyle = reversed ? 'red' : 'blue';
    ctx.fillRect(width / 2, 0, width / 2, 64);
    return canvas.toDataURL().split(',')[1];
  }, { width, reversed });
  await uploadPng(page, kind, kind + '.png', png);
}

test('offline image selection exports every frame with the source color counts', async t => {
  const page = await openPage(t);
  assert.equal(await page.locator('#caption').textContent(), 'Final frame');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByLabel('Pixel grid').selectOption('64');
  await pickPattern(page, 'source', 128, false);
  await pickPattern(page, 'target', 64, true);
  await ready(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download GIF' }).click();
  const result = await download;
  assert.equal(result.suggestedFilename(), 'pixel-arrange.gif');
  const bytes = await readFile(await result.path());
  assert.equal(bytes.toString('ascii', 0, 6), 'GIF89a');

  // Decode the actual download with the browser's GIF codec, independently of the encoder.
  const details = await page.evaluate(async encoded => {
    const data = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const decoder = new ImageDecoder({ type: 'image/gif', data });
    await decoder.tracks.ready;
    await decoder.completed;
    const track = decoder.tracks.selectedTrack;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 384;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let duration = 0;
    let hasIntermediate = false;
    for (let f = 0; f < track.frameCount; f++) {
      const { image } = await decoder.decode({ frameIndex: f });
      if (image.displayWidth !== 384 || image.displayHeight !== 384) throw Error('Wrong GIF dimensions');
      duration += image.duration;
      ctx.drawImage(image, 0, 0);
      image.close();
      const rgba = ctx.getImageData(0, 0, 384, 384).data;
      let red = 0;
      let redOnLeft = 0;
      for (let offset = 0; offset < rgba.length; offset += 4) {
        const r = rgba[offset];
        if ((r !== 0 && r !== 255) || rgba[offset + 1] !== 0 ||
            rgba[offset + 2] !== 255 - r || rgba[offset + 3] !== 255) {
          throw Error('Unexpected color in frame ' + f);
        }
        if (r === 255) {
          red++;
          if ((offset / 4) % 384 < 192) redOnLeft++;
        }
      }
      if (red !== 384 * 192) throw Error('Lost source pixels in frame ' + f);
      if (f === 0 && redOnLeft !== red) throw Error('Wrong source frame');
      if (f === track.frameCount - 1 && redOnLeft !== 0) throw Error('Wrong target frame');
      if (redOnLeft > 0 && redOnLeft < red) hasIntermediate = true;
    }
    const frames = track.frameCount;
    decoder.close();
    return { frames, duration, hasIntermediate };
  }, bytes.toString('base64'));
  assert.deepEqual(details, { frames: 49, duration: 4500000, hasIntermediate: true });
});

test('grid sampling blends fine stripes, flattens transparency, and supplies the GIF palette', async t => {
  const page = await openPage(t);
  await page.getByLabel('Pixel grid').selectOption('64');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(256, 256);
    // Black and white stripes on the left, a color gradient in the middle,
    // and untouched transparent pixels on the right exercise all three steps.
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 192; x++) {
        const stripe = x % 2 === 0 ? 0 : 255;
        const color = x < 64 ? [stripe, stripe, stripe, 255] : [x, y, (x + 3 * y) % 256, 255];
        pixels.data.set(color, 4 * (y * 256 + x));
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL().split(',')[1];
  });
  await uploadPng(page, 'source', 'stripes-and-gradient.png', png);
  await ready(page);
  const samples = await page.evaluate(async () => {
    const grid = sampleGrid(document.getElementById('source-thumb'), 64, false);
    const still = document.getElementById('preview');
    await still.decode();
    const finished = sampleGrid(still, 64, false);
    function colorCount(rgba) {
      const colors = new Set();
      for (let i = 0; i < rgba.length; i += 4) colors.add(rgba.subarray(i, i + 4).join(','));
      return colors.size;
    }
    function tileAt(column, row) {
      const offset = (row * 64 + column) * 4;
      return Array.from(grid.subarray(offset, offset + 4));
    }
    return {
      stripes: tileAt(8, 32), clear: tileAt(60, 32),
      sampledColors: colorCount(grid), finalColors: colorCount(finished),
    };
  });
  const gray = samples.stripes[0];
  assert.ok(gray > 0 && gray < 255);
  assert.deepEqual(samples.stripes, [gray, gray, gray, 255]);
  assert.deepEqual(samples.clear, [255, 255, 255, 255]);
  assert.ok(samples.sampledColors > 256);
  assert.ok(samples.finalColors > 1 && samples.finalColors <= 256);
});

test('a pending or invalid replacement cannot download a stale selection', async t => {
  const page = await openPage(t, process.env.PIXEL_ARRANGE_URL || standalone);
  await page.evaluate(() => {
    const originalDecode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function () {
      if (!this.isConnected && this.src.startsWith('blob:')) {
        HTMLImageElement.prototype.decode = originalDecode;
        await new Promise(resolve => { window.finishSelection = resolve; });
      }
      return originalDecode.call(this);
    };
  });
  const save = page.getByRole('button', { name: 'Download GIF' });
  await page.getByLabel('Source image file').setInputFiles({
    name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid'),
  });
  await page.waitForFunction(() => typeof window.finishSelection === 'function');
  assert.equal(await save.isDisabled(), true);
  await page.getByLabel('Pixel grid').selectOption('64');
  await page.getByRole('button', { name: 'Play animation' }).waitFor();
  assert.equal(await save.isDisabled(), true);
  await page.evaluate(() => window.finishSelection());
  await page.getByRole('alert').filter({ hasText: 'broken.png' }).waitFor();
  await ready(page);
  assert.match(await page.getByRole('status').textContent(), /GIF ready/);
});

// Sample flat tile interiors from the committed GIFs with the browser's own decoder.
async function sampleFigure(page, name, requests) {
  const file = await readFile(path.resolve(__dirname, '../assets', name + '.gif'));
  return page.evaluate(async ({ encoded, requests }) => {
    const decoder = new ImageDecoder({
      type: 'image/gif', data: Uint8Array.from(atob(encoded), char => char.charCodeAt(0)),
    });
    await decoder.tracks.ready;
    await decoder.completed;
    const frameCount = decoder.tracks.selectedTrack.frameCount;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 396;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const boards = [];
    for (const { frame, left, top, size, columnStep, rowStep } of requests) {
      const { image } = await decoder.decode({ frameIndex: frame ?? frameCount - 1 });
      ctx.drawImage(image, 0, 0);
      image.close();
      const colors = [];
      for (let cell = 0; cell < size * size; cell++) {
        const x = left + columnStep * (cell % size);
        const y = top + rowStep * Math.floor(cell / size);
        colors.push(Array.from(ctx.getImageData(x, y, 1, 1).data).join(','));
      }
      boards.push(colors);
    }
    decoder.close();
    return { frameCount, boards };
  }, { encoded: file.toString('base64'), requests });
}

test('README figures decode and place the illustrated tiles at their assigned destinations', async t => {
  const page = await openPage(t);
  for (const name of ['matching', 'motion']) {
    const matching = name === 'matching';
    const geometry = matching
      ? { top: 151, size: 2, columnStep: 62, rowStep: 61 }
      : { top: 129, size: 4, columnStep: 44, rowStep: 44 };
    const { frameCount, boards: [first, last] } = await sampleFigure(page, name, [
      { ...geometry, frame: 0, left: matching ? 100 : 405 },
      { ...geometry, left: matching ? 440 : 405 },
    ]);
    assert.ok(frameCount > 10);
    assert.ok(new Set(first).size >= 4);
    const order = matching ? [2, 0, 3, 1] : Array.from({ length: 16 }, (_, cell) => 15 - cell);
    assert.deepEqual(last, order.map(id => first[id]));
  }
});

test('the subdivision GIF highlights both groups through all four splits and places F in cell 2', async t => {
  const page = await openPage(t);
  const requests = [];
  for (const frame of [0, 10, 20, 30, 40, 50]) {
    for (const left of [62, 422]) requests.push({ frame, left, top: 130, size: 4, columnStep: 44, rowStep: 44 });
  }
  const { boards } = await sampleFigure(page, 'subdivision', requests);
  const [source, target] = boards;
  // A tile still in F's group retains its opening color. IDs here are zero-based.
  const activeIds = (original, current) => original.flatMap((color, id) => color === current[id] ? [id] : []);
  const sourceGroups = [[0, 2, 5, 7, 9, 11, 12, 14], [2, 5, 11, 12], [5, 12], [5]];
  const targetGroups = [[1, 3, 4, 6, 8, 10, 13, 15], [1, 6, 8, 15], [1, 8], [1]];
  for (let split = 0; split < 4; split++) {
    assert.deepEqual(activeIds(source, boards[2 + split * 2]), sourceGroups[split]);
    assert.deepEqual(activeIds(target, boards[3 + split * 2]), targetGroups[split]);
  }
  const finalTarget = boards.at(-1);
  assert.equal(finalTarget[1], source[5]);
  assert.deepEqual(finalTarget.slice().sort(), source.slice().sort());
});
