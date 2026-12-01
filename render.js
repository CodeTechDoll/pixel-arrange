function sourcePalette(rgba) {
  const colors = new Map();
  const palette = [];
  const indices = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < indices.length; i++) {
    const key = rgbKey(rgba, i);
    if (!colors.has(key)) {
      if (colors.size === 256) {
        const reduced = exports.quantize(rgba, 256, { format: 'rgb565' });
        return { palette: reduced, indices: exports.applyPalette(rgba, reduced, 'rgb565') };
      }
      colors.set(key, palette.length);
      palette.push([key >>> 16, (key >>> 8) & 255, key & 255]);
    }
    indices[i] = colors.get(key);
  }
  return { palette, indices };
}

function enlarge(indices, size, scale) {
  const width = size * scale;
  const output = new Uint8Array(width * width);
  for (let y = 0; y < size; y++) {
    const row = y * scale * width;
    for (let x = 0; x < size; x++) {
      const start = row + x * scale;
      output.fill(indices[y * size + x], start, start + scale);
    }
    for (let dy = 1; dy < scale; dy++) output.copyWithin(row + dy * width, row, row + width);
  }
  return output;
}

self.onmessage = ({ data: { source, target, size } }) => {
  try {
    const { palette, indices } = sourcePalette(source);
    const destination = matchPixels(source, target, size);
    const encoder = exports.GIFEncoder();
    const steps = 48;
    const width = 384;
    const finalRGBA = new Uint8ClampedArray(indices.length * 4);
    for (let f = 0; f <= steps; f++) {
      const layout = frameLayout(destination, size, f / steps);
      const frame = Uint8Array.from(layout, id => indices[id]);
      encoder.writeFrame(enlarge(frame, size, width / size), width, width, {
        palette: f === 0 ? palette : undefined,
        delay: f === 0 ? 650 : f === steps ? 1500 : 50,
        repeat: 0,
      });
      if (f === steps) {
        for (let i = 0; i < frame.length; i++) {
          finalRGBA.set(palette[frame[i]], i * 4);
          finalRGBA[i * 4 + 3] = 255;
        }
      }
      self.postMessage({ frame: f + 1, total: steps + 1 });
    }
    encoder.finish();
    const bytes = encoder.bytes();
    self.postMessage({ bytes, finalRGBA, colors: palette.length }, [bytes.buffer, finalRGBA.buffer]);
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  }
};
