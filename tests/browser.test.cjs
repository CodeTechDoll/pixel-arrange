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
  const name = kind + '.png';
  await page.locator('#' + kind + '-file').setInputFiles({
    name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await page.getByText(name, { exact: true }).waitFor();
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

test('README figures decode and place the illustrated tiles at their assigned destinations', async t => {
  const page = await openPage(t);
  for (const name of ['matching', 'motion']) {
    const file = await readFile(path.resolve(__dirname, '../assets', name + '.gif'));
    const samples = await page.evaluate(async ({ name, encoded }) => {
      const decoder = new ImageDecoder({
        type: 'image/gif', data: Uint8Array.from(atob(encoded), char => char.charCodeAt(0)),
      });
      await decoder.tracks.ready;
      await decoder.completed;
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 396;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const count = decoder.tracks.selectedTrack.frameCount;
      async function board(index, left, top, size, dx, dy) {
        const { image } = await decoder.decode({ frameIndex: index });
        ctx.drawImage(image, 0, 0);
        image.close();
        return Array.from({ length: size * size }, (_, i) =>
          Array.from(ctx.getImageData(left + dx * (i % size), top + dy * Math.floor(i / size), 1, 1).data).join(','));
      }
      let first, last;
      if (name === 'matching') {
        first = await board(0, 100, 151, 2, 62, 61);
        last = await board(count - 1, 440, 151, 2, 62, 61);
      } else {
        first = await board(0, 405, 129, 4, 44, 44);
        last = await board(count - 1, 405, 129, 4, 44, 44);
      }
      decoder.close();
      return { count, first, last };
    }, { name, encoded: file.toString('base64') });
    assert.ok(samples.count > 10);
    assert.ok(new Set(samples.first).size >= 4);
    const order = name === 'matching' ? [2, 0, 3, 1] : Array.from({ length: 16 }, (_, i) => 15 - i);
    assert.deepEqual(samples.last, order.map(i => samples.first[i]));
  }
});
