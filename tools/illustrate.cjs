// Render the README figures with the same matcher, frame layout and GIF encoder as the app.
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

async function renderFigures() {
  const root = path.resolve(__dirname, '..');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<canvas width="640" height="396"></canvas>');
    await page.addScriptTag({ content: 'const exports = {};' });
    await page.addScriptTag({ path: path.join(root, 'vendor/gifenc.cjs') });
    await page.addScriptTag({ path: path.join(root, 'morph.js') });
    await page.addScriptTag({ path: path.join(__dirname, 'illustrations.js') });
    await page.addScriptTag({ path: path.join(__dirname, 'subdivision.js') });
    for (const name of ['matching', 'subdivision', 'motion']) {
      const data = await page.evaluate(figure => renderIllustration(figure), name);
      await fs.writeFile(path.join(root, 'assets', name + '.gif'), Buffer.from(data, 'base64'));
    }
  } finally {
    await browser.close();
  }
}

renderFigures().catch(error => { console.error(error); process.exitCode = 1; });
