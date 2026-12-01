// Keep exact colors until the grid exceeds GIF's 256-color limit. The Map
// lets every occurrence of an RGB color reuse the same palette index.
function sourcePalette(rgba) {
  const indexByColor = new Map();
  const palette = [];
  const indices = new Uint8Array(rgba.length / 4);
  for (let pixelId = 0; pixelId < indices.length; pixelId++) {
    const colorKey = rgbKey(rgba, pixelId);
    if (!indexByColor.has(colorKey)) {
      if (palette.length === 256) {
        const reducedPalette = exports.quantize(rgba, 256, { format: 'rgb565' });
        return { palette: reducedPalette, indices: exports.applyPalette(rgba, reducedPalette, 'rgb565') };
      }
      indexByColor.set(colorKey, palette.length);
      palette.push([colorKey >>> 16, (colorKey >>> 8) & 255, colorKey & 255]);
    }
    indices[pixelId] = indexByColor.get(colorKey);
  }
  return { palette, indices };
}

// Nearest-neighbor scaling gives each grid cell a solid square in the GIF.
// Expand one row horizontally, then copy that row into the rest of the square.
function enlarge(indices, gridSize, scale) {
  const outputWidth = gridSize * scale;
  const output = new Uint8Array(outputWidth * outputWidth);
  for (let y = 0; y < gridSize; y++) {
    const firstRow = y * scale * outputWidth;
    for (let x = 0; x < gridSize; x++) {
      const start = firstRow + x * scale;
      output.fill(indices[y * gridSize + x], start, start + scale);
    }
    for (let rowOffset = 1; rowOffset < scale; rowOffset++) {
      output.copyWithin(firstRow + rowOffset * outputWidth, firstRow, firstRow + outputWidth);
    }
  }
  return output;
}

// One worker job owns one GIF. Compute destinations and the palette once,
// then stream frames to the encoder in order. Only the finished still needs RGBA.
self.onmessage = ({ data: { source, target, size } }) => {
  try {
    const { palette, indices: colorBySource } = sourcePalette(source);
    const destinationBySource = matchPixels(source, target, size);
    const encoder = exports.GIFEncoder();
    const intervals = 48;
    const outputWidth = 384;
    const finalRGBA = new Uint8ClampedArray(colorBySource.length * 4);
    for (let frameNumber = 0; frameNumber <= intervals; frameNumber++) {
      const sourceByCell = frameLayout(destinationBySource, size, frameNumber / intervals);
      const frameColors = Uint8Array.from(sourceByCell, sourceId => colorBySource[sourceId]);
      const firstFrame = frameNumber === 0;
      const lastFrame = frameNumber === intervals;
      encoder.writeFrame(enlarge(frameColors, size, outputWidth / size), outputWidth, outputWidth, {
        palette: firstFrame ? palette : undefined,
        delay: firstFrame ? 650 : lastFrame ? 1500 : 50,
        repeat: 0,
      });
      if (lastFrame) {
        for (let cell = 0; cell < frameColors.length; cell++) {
          finalRGBA.set(palette[frameColors[cell]], cell * 4);
          finalRGBA[cell * 4 + 3] = 255;
        }
      }
      self.postMessage({ frame: frameNumber + 1, total: intervals + 1 });
    }
    encoder.finish();
    const bytes = encoder.bytes();
    self.postMessage({ bytes, finalRGBA, colors: palette.length }, [bytes.buffer, finalRGBA.buffer]);
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  }
};
