const el = id => document.getElementById(id);
const preview = el('preview');
const assets = { source: el('source-thumb'), target: el('target-thumb') };
const revisions = { source: 0, target: 0 };
const pendingImages = new Set();
const workerURL = URL.createObjectURL(new Blob([el('worker-code').textContent], { type: 'text/javascript' }));
let worker, gifURL, stillURL, playing;
let generation = 0;
let renderStatus = '';

function updateStatus(message = renderStatus) {
  renderStatus = message;
  el('save').disabled = !gifURL || pendingImages.size > 0;
  el('status').textContent = pendingImages.size ? 'Opening selected photo…' : message;
}

function sample(image, size, fit) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const factor = size / (fit ? Math.max : Math.min)(image.naturalWidth, image.naturalHeight);
  const w = image.naturalWidth * factor;
  const h = image.naturalHeight * factor;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
  return ctx.getImageData(0, 0, size, size).data;
}

function showResult(play) {
  playing = play;
  preview.src = play ? gifURL : stillURL;
  preview.alt = play ? 'Source pixels moving into the shape of the target' : 'Final rearrangement of the source pixels';
  el('caption').textContent = play ? 'Animation preview' : 'Final frame';
  el('playback').textContent = play ? 'Show final frame' : 'Play animation';
}

function renderFailed(message) {
  worker?.terminate();
  worker = null;
  el('error').textContent = message;
  el('progress').hidden = true;
  updateStatus('Render interrupted.');
  el('retry').hidden = false;
}

async function render() {
  const thisGeneration = ++generation;
  worker?.terminate();
  worker = null;
  preview.src = assets.target.src;
  preview.alt = 'Target photo';
  el('caption').textContent = 'Target photo';
  if (gifURL) URL.revokeObjectURL(gifURL);
  gifURL = null;
  stillURL = null;
  el('playback').hidden = el('retry').hidden = true;
  el('progress').hidden = false;
  el('progress').removeAttribute('value');
  el('error').textContent = '';
  updateStatus('Matching source pixels…');
  try {
    await Promise.all(Object.values(assets).map(image => image.decode()));
    if (thisGeneration !== generation) return;
    const size = Number(el('size').value);
    const fit = el('framing').value === 'contain';
    el('source-thumb').style.objectFit = fit ? 'contain' : 'cover';
    const source = sample(assets.source, size, fit);
    const target = sample(assets.target, size, false);
    worker = new Worker(workerURL);
    worker.onerror = event => {
      if (thisGeneration === generation) renderFailed(event.message || 'Could not start the image worker.');
    };
    worker.onmessage = ({ data }) => {
      if (thisGeneration !== generation) return;
      if (data.error) return renderFailed(data.error);
      if (!data.bytes) {
        if (data.frame === 1) updateStatus('Rearranging pixels…');
        el('progress').max = data.total;
        el('progress').value = data.frame;
        return;
      }
      const blob = new Blob([data.bytes], { type: 'image/gif' });
      gifURL = URL.createObjectURL(blob);
      const still = document.createElement('canvas');
      still.width = still.height = size;
      still.getContext('2d').putImageData(new ImageData(data.finalRGBA, size, size), 0, 0);
      stillURL = still.toDataURL();
      showResult(!matchMedia('(prefers-reduced-motion: reduce)').matches);
      el('progress').hidden = true;
      el('playback').hidden = false;
      updateStatus(data.colors === 1
        ? 'Single-color source. Every arrangement looks the same.'
        : 'GIF ready · 384 × 384 · ' + (blob.size / 1000000).toFixed(1) + ' MB');
      worker.terminate();
      worker = null;
    };
    worker.postMessage({ source, target, size }, [source.buffer, target.buffer]);
  } catch (error) {
    if (thisGeneration === generation) renderFailed(error.message || 'Image processing failed.');
  }
}

for (const kind of ['source', 'target']) {
  const input = el(kind + '-file');
  el('pick-' + kind).onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    const revision = ++revisions[kind];
    pendingImages.add(kind);
    updateStatus();
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (revision !== revisions[kind]) {
        URL.revokeObjectURL(url);
        return;
      }
      const old = assets[kind].src;
      pendingImages.delete(kind);
      assets[kind] = image;
      el(kind + '-thumb').src = url;
      el(kind + '-name').textContent = file.name;
      if (old.startsWith('blob:')) URL.revokeObjectURL(old);
      render();
    } catch {
      URL.revokeObjectURL(url);
      if (revision === revisions[kind]) {
        pendingImages.delete(kind);
        el('error').textContent = 'Could not open ' + file.name + '. Try a PNG, JPEG or WebP.';
        updateStatus();
      }
    }
  };
}
el('size').onchange = el('framing').onchange = el('retry').onclick = render;
el('playback').onclick = () => showResult(!playing);
el('save').onclick = () => {
  if (!gifURL || pendingImages.size) return;
  const link = document.createElement('a');
  link.href = gifURL;
  link.download = 'pixel-arrange.gif';
  document.body.append(link);
  link.click();
  link.remove();
};
render();
