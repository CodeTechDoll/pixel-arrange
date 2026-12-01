# Pixel Arrange

[![CI](https://github.com/CodeTechDoll/pixel-arrange/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/CodeTechDoll/pixel-arrange/actions/workflows/ci.yml)
[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/CodeTechDoll/pixel-arrange?quickstart=1)

Make a GIF in which the pixels of one picture move into the shape of another. In the example below, the astronaut’s orange suit supplies much of Rayla’s fur. Try a black-and-white source and the cat will be black and white too.

![The original astronaut portrait, the pixels in motion, and the resulting square orange cat, from left to right](assets/arrangement.png)

## Try it

**[Download the offline app](https://github.com/CodeTechDoll/pixel-arrange/raw/refs/heads/main/downloads/pixel-arrange.zip)**, unzip it, and open `pixel-arrange.html` in a browser. The file contains the app, the GIF encoder, and both example photos.

**[Open in GitHub Codespaces](https://codespaces.new/CodeTechDoll/pixel-arrange?quickstart=1)** to run it from GitHub. Create or resume your codespace. If the preview tab doesn’t open automatically, open the **Ports** panel and click the globe beside **8000 · Pixel Arrange**. Each invited reviewer can start their own private preview. [GitHub’s port forwarding guide](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace)

1. Choose a **Source image**. This picture supplies all the colors.
2. Change the **Target image** to the picture you want the pixels to resemble. The preview updates automatically.
3. Select **Download GIF** to save the animation. **Show final frame** lets you inspect where the pixels landed.

Both images are sampled onto a square grid. The default is a center crop. Choose **Fit on white** to include the entire source. Its white padding becomes part of the picture, and transparent areas are also filled with white. A finer **Pixel grid** captures more detail. All image processing runs in your browser.

**Which pixels are preserved?** At the default 128 × 128 setting, a camera photo supplies 16,384 tiles. Resizing can blend neighboring pixels into a single tile color. If that grid has more than 256 colors, the GIF encoder reduces its palette once. From then on every frame uses exactly the same tiles and color counts. The target determines their destinations.

## How it works

Imagine making a mosaic with an exact supply of colored tiles. The source gives you the tiles. The target tells you where the shadows, highlights, and colors should go.

### 1. Give each tile a destination

![Four lettered source tiles and four numbered target cells split into dark and light pairs. The darkest tile, B, gets cell 4. The result contains the original four source colors.](assets/matching.gif)

The matcher can split both pictures into a darker half and a lighter half. Within the two dark groups it might next split warmer colors from cooler ones. It keeps dividing matching groups into equal counts, sometimes using position to keep nearby tiles together. When each group has one tile left, that source tile has a destination. The target’s outline can come through even when the source has a very different palette.

#### Follow one tile through four splits

![Source tile F and its possible target cells stay highlighted on two four-by-four grids. Four splits narrow sixteen candidates to eight darker cells, four warmer cells, two cells farther left, and finally cell 2 in the upper row. The last frame shows every pair.](assets/subdivision.gif)

Watch the outlined **F**. It starts with 16 possible destinations. Its first split leaves 8 darker cells. Warmth narrows those to 4, column position to 2, and row position to 1. F lands in **cell 2**. The other halves fade so you can follow F. The matcher visits those branches too and places all sixteen tiles.

Notice how the highlighted cells can be scattered across a picture. At this stage a group is a list of cell IDs. The matcher favors a feature with a large spread in both groups, so a different pair of images can produce a different sequence of splits.

### 2. Move the tiles and keep the grid full

![Sixteen lettered tiles aim at their opposites. On the left all their ideal paths meet at the center. On the right the actual renderer fills sixteen separate cells throughout. Yellow A finishes at bottom right.](assets/motion.gif)

To animate, each tile aims along a straight line to its destination. A tile going from the top left to the top right aims along the top edge. Each frame places the tiles into separate cells, so their visible paths can bend considerably where many lines cross. In the half-turn example above, every tile exchanges places with its opposite. That particular choice makes all the lines meet at the center halfway through.

### Implementation details

- **Sampling and palette.** The working grid has 64, 128, or 192 cells per side. Matching uses the sampled RGB values. The encoder builds one palette from the source. Up to 256 distinct source colors are retained exactly. Above that limit the source is quantized once. Every frame then uses the same palette indices in the same quantities.
- **Assignment.** If the two grids contain identical RGB values with identical counts, sorting by RGB gives an exact color pairing before GIF quantization. Otherwise each pixel gets five features. The first combines weighted brightness with its rank within the picture. The next two measure red versus blue and green versus red/blue. The last two are its grid coordinates. Brightness has the largest weight.
- **Partitioning.** In each pair of equal-sized groups, measure the spread of every feature in both groups. Pick the feature with the largest shared spread (the smaller of the two spreads), partition each group at its median, and pair the corresponding halves. Singletons give a one-to-one mapping. This heuristic needs no all-pairs distance matrix and gives no guarantee of globally minimum color error or travel.
- **Motion.** At time `t` between zero and one, the renderer interpolates coordinates using `t²(3 − 2t)` for a smooth start and finish. It recursively splits the output rectangle along its longer side, sending each half exactly as many pixels as it has cells, ranked by desired position on that axis. This produces a permutation for every frame, including when several desired positions coincide.
- **Export.** A worker writes 49 frames at 384 × 384. Grid cells scale by a whole number so their edges stay sharp. The 4.5-second loop holds the first frame for 0.65 seconds and the last for 1.5 seconds.

### A guide to the code

| Where to look | What to look for |
| --- | --- |
| `matchPixels` and `pairGroups` in [morph.js](morph.js) | **Divide and conquer.** Each recursive call handles one source group and its corresponding target group. It splits both, visits both child pairs, and records the final match at each leaf. The shared ranges and call stack form an implicit binary tree. |
| `partitionAtRank` in [morph.js](morph.js) | **Quickselect.** Two indices scan inwards and swap IDs across a pivot. Quickselect keeps working on the side containing the requested rank until the boundary is in place. The matcher can then use the two halves without sorting every group. |
| `measurePixelFeatures` and `frameLayout` in [morph.js](morph.js) | **Typed arrays.** Each feature has its own array indexed by pixel ID. `destinationBySource[id]` answers “where does this tile go?” Each frame’s `sourceByCell[cell]` answers “which tile do I draw here?” During motion the splits divide actual output rectangles. |
| `sourcePalette` in [render.js](render.js) and `render` in [app.js](app.js) | A **Map** looks up the GIF palette index for an RGB color. A **Set** tracks image slots that are still decoding. The UI sends the pixel buffers to a **Web Worker** so it remains responsive during encoding. |

## Build and test

The runtime is plain HTML and JavaScript. Python 3 rebuilds the standalone file with its standard library. Node.js 22 and Playwright run the tests.

```sh
python build.py
npm ci
npx playwright install chromium
npm test
```

On Linux, `npx playwright install --with-deps chromium` also installs Chromium’s system libraries. To run only the pixel-mapping tests, use `node --test morph.test.cjs`.

Run `npm run diagrams` to regenerate the three explanatory GIFs. The four-tile example uses the matcher's destinations. The subdivision walkthrough observes its actual splits using an optional callback, and the motion example draws the frame layout beside its ideal coordinates.

CI rebuilds the page and its download archive and checks that both match the committed copies. Tests cover exact color matches, different palettes, crowded paths, and one-to-one placement. The browser tests upload two images, download the GIF, and independently decode all 49 frames to check their colors, positions at each endpoint, and timing. They also exercise a replacement image that fails to load while a render is finishing.

The editable sources are [the matcher and motion code](morph.js), [the GIF worker](render.js), [the browser controls](app.js), and [the page template](page.html). To serve the built app locally, run `python -m http.server 8000 --directory docs` and open `http://localhost:8000`. The same `docs` folder is ready for static hosting. For a future GitHub Pages site, choose **Deploy from a branch → main → /docs**. On a personal account, enabling Pages publishes the site publicly. [GitHub Pages publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Credits

The pixel-rearrangement idea was inspired by [Spu7Nix’s Obamify](https://github.com/Spu7Nix/obamify). GIF encoding uses Matt DesLauriers’ [gifenc](https://github.com/mattdesl/gifenc), distributed with its [MIT license](vendor/gifenc-LICENSE.md). The sample source is NASA’s portrait of astronaut Eileen Collins, distributed by [scikit-image](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut). The sample target is Square Rayla.

## License

The original Pixel Arrange code, including the illustration scripts, is copyright © 2026 CodeTechDoll and available under the [MIT License](LICENSE). The standalone HTML includes that notice and the separate gifenc notice. The example photographs and rendered media are outside the scope of the code license.
