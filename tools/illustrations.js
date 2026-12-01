const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const paper = '#f7f3e8', ink = '#25271f', muted = '#56594f', line = '#b9b8a9';
const accent = '#a33721';
const sourceColors = ['#dea346', '#2e425a', '#985538', '#f4d79e'];
const targetColors = ['#767973', '#acafa6', '#e4e5d9', '#343a3d'];

function rgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function rgbaGrid(colors) {
  return Uint8Array.from(colors.flatMap(color => [...rgb(color), 255]));
}

function label(text, x, y, size, color = ink, align = 'center', weight = 500, family = 'sans-serif') {
  ctx.font = weight + ' ' + size + 'px ' + family;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function stroke(x1, y1, x2, y2, color = line, width = 2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function tile(x, y, size, fill, text, fontSize = 24) {
  const [r, g, b] = rgb(fill);
  ctx.fillStyle = fill;
  ctx.fillRect(x - size/2, y - size/2, size, size);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - size/2, y - size/2, size, size);
  label(text, x, y + 1, fontSize, (r * .21 + g * .72 + b * .07) > 145 ? ink : '#ffffff', 'center', 700);
}

function header(title, step) {
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  label(title, 22, 34, 34, ink, 'left', 700, 'Georgia, serif');
  label(step, 618, 34, 21, accent, 'right', 700);
  stroke(22, 62, 618, 62, ink);
}

function caption(first, second) {
  stroke(22, 316, 618, 316);
  label(first, 22, 342, 23, ink, 'left', 600);
  label(second, 22, 372, 21, muted, 'left');
}

function lerp(a, b, t) { return a + (b - a) * t; }
function eased(t) { return t * t * (3 - 2 * t); }

// These four distinct tones make brightness the median split at every level.
const destination = Array.from(matchPixels(rgbaGrid(sourceColors), rgbaGrid(targetColors), 2));
const darkToLight = [1, 2, 0, 3];
if (destination.join() !== '1,3,0,2') throw Error('Update the matching illustration to the new assignment.');
const targetOrder = darkToLight.map(id => destination[id]);
const letters = 'ABCD';

// Diagram coordinates for the original grid, the two halves, or the final pairs.
function matchingTilePosition(stage, side, id) {
  const left = side === 'source';
  const cx = left ? 150 : 490;
  const rank = (left ? darkToLight : targetOrder).indexOf(id);
  if (stage === 2) return [left ? 244 : 396, 136 + rank * 44, 37];
  const slot = stage === 1 ? rank : id;
  return [cx + (slot % 2 - .5) * 62, 168 + Math.floor(slot / 2) * (stage === 1 ? 80 : 61), 55];
}

function drawMatching({ stage, progress }) {
  const titles = ['Read the two grids', 'Split by brightness', 'Pair one tile per cell', 'Place the source colors'];
  const captions = [
    ['Letters follow the source tiles.', 'Numbers mark the target cells.'],
    ['Dark goes with dark. Light goes with light.', 'Both sides contribute two tiles to each group.'],
    ['Split each pair of groups once more.', 'Tile B gets cell 4. Each cell gets one tile.'],
    ['The result uses the four original colors.', 'B lands in the darkest target cell, at bottom right.'],
  ];
  header(titles[stage], (stage + 1) + ' / 4');
  const t = eased(progress);
  const oldStage = Math.max(0, stage - 1);
  const leftHeader = lerp(oldStage === 2 ? 244 : 150, stage === 2 ? 244 : 150, t);
  const rightHeader = lerp(oldStage === 2 ? 396 : 490, stage === 2 ? 396 : 490, t);
  label('Source tiles', leftHeader, 92, 23);
  label(stage === 3 ? 'Result' : 'Target cells', rightHeader, 92, 23);
  if (stage === 1) {
    ctx.globalAlpha = t;
    label('Darker half', 320, 168, 21, muted);
    label('Lighter half', 320, 248, 21, muted);
    ctx.globalAlpha = 1;
  }
  if (stage === 2) {
    ctx.globalAlpha = t;
    for (let i = 0; i < 4; i++) {
      const y = 136 + i * 44;
      stroke(274, y, 364, y, accent, 2);
      stroke(355, y - 5, 364, y, accent);
      stroke(355, y + 5, 364, y, accent);
    }
    ctx.globalAlpha = 1;
  }
  // Once paired, animate the source copies on the right into their assigned slots.
  for (const side of ['source', 'target']) {
    for (let id = 0; id < 4; id++) {
      const [startX, startY, startSize] = matchingTilePosition(oldStage, side, id);
      const [endX, endY, endSize] = matchingTilePosition(stage, side, id);
      const source = side === 'source';
      const result = !source && stage === 3;
      const sourceId = result ? destination.indexOf(id) : id;
      const color = source || result ? sourceColors[sourceId] : targetColors[id];
      const text = source || result ? letters[sourceId] : String(id + 1);
      tile(lerp(startX, endX, t), lerp(startY, endY, t), lerp(startSize, endSize, t), color, text);
    }
  }
  caption(...captions[stage]);
}

const rotation = Uint32Array.from({ length: 16 }, (_, id) => 15 - id);
const colors = [
  '#f7bc4e', '#b46c40', '#b46c40', '#b46c40',
  '#71968b', '#71968b', '#71968b', '#71968b',
  '#6c819c', '#6c819c', '#6c819c', '#6c819c',
  '#75677e', '#75677e', '#75677e', '#75677e',
];
const pitch = 44;
function boardCell(left, id) {
  return [left + (id % 4 + .5) * pitch, 121 + (Math.floor(id / 4) + .5) * pitch];
}

function drawMotion({ progress }) {
  header('When paths cross', Math.round(progress * 100) + '%');
  label('Where tiles aim', 156, 92, 23);
  label('Where tiles appear', 484, 92, 23);
  for (const left of [68, 396]) {
    for (let i = 0; i <= 4; i++) {
      stroke(left + pitch*i, 121, left + pitch*i, 297, line, 1);
      stroke(left, 121 + pitch*i, left + pitch*4, 121 + pitch*i, line, 1);
    }
  }
  const u = eased(progress);
  const occupied = frameLayout(rotation, 4, progress);
  // Draw A last to keep its label legible when ideal positions start to overlap.
  for (let id = 15; id >= 0; id--) {
    const [x, y] = boardCell(68, id);
    const [endX, endY] = boardCell(68, rotation[id]);
    tile(lerp(x, endX, u), lerp(y, endY, u), 27, colors[id], String.fromCharCode(65 + id), 17);
  }
  for (const [cell, id] of occupied.entries()) {
    const [x, y] = boardCell(396, cell);
    tile(x, y, 39, colors[id], String.fromCharCode(65 + id), 22);
  }
  if (progress === .5) {
    ctx.fillStyle = ink;
    ctx.fillRect(116, 192, 80, 35);
    label('×16', 156, 210, 23, '#ffffff', 'center', 700);
    caption('All 16 paths meet at one point.', 'The rendered grid still gives each tile its own cell.');
  } else if (progress === 1) {
    caption('Every tile has reached its destination.', 'Follow A from the top left to the bottom right.');
  } else {
    caption('Send each tile to its opposite cell.', 'Follow the yellow A on both boards.');
  }
}

function timeline(figure) {
  if (figure === 'matching' || figure === 'subdivision') {
    const lastStage = figure === 'matching' ? 3 : subdivisionSteps.length + 1;
    const frames = [{ stage: 0, progress: 1, delay: 2000 }];
    for (let stage = 1; stage <= lastStage; stage++) {
      for (let i = 1; i <= 10; i++) {
        frames.push({ stage, progress: i/10, delay: i === 10 ? 2300 : 75 });
      }
    }
    return frames;
  }
  return Array.from({ length: 41 }, (_, i) => ({
    progress: i/40,
    delay: i === 20 ? 2500 : (i === 0 || i === 40) ? 1800 : 75,
  }));
}

function renderIllustration(figure) {
  const frames = timeline(figure);
  const draw = { matching: drawMatching, subdivision: drawSubdivision, motion: drawMotion }[figure];
  // Sample the held scenes for one shared palette, including text antialiasing.
  const holds = frames.filter(frame => frame.delay > 1000);
  const stride = canvas.width * canvas.height * 4;
  const samples = new Uint8Array(holds.length * stride);
  for (const [i, frame] of holds.entries()) {
    draw(frame);
    samples.set(ctx.getImageData(0, 0, canvas.width, canvas.height).data, i * stride);
  }
  const palette = exports.quantize(samples, 256);
  const encoder = exports.GIFEncoder();
  for (const [i, frame] of frames.entries()) {
    draw(frame);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const indices = exports.applyPalette(pixels, palette);
    encoder.writeFrame(indices, canvas.width, canvas.height, {
      palette: i === 0 ? palette : undefined, delay: frame.delay, repeat: 0,
    });
  }
  encoder.finish();
  const encoded = encoder.bytesView();
  let binary = '';
  for (let offset = 0; offset < encoded.length; offset += 8192) {
    binary += String.fromCharCode(...encoded.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}
