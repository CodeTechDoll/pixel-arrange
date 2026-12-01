const element = id => document.getElementById(id);
const preview = element('preview');
const selectedImages = { source: element('source-thumb'), target: element('target-thumb') };
const selectionRevisions = { source: 0, target: 0 };
const pendingImages = new Set();
const workerScriptUrl = URL.createObjectURL(new Blob([element('worker-code').textContent], { type: 'text/javascript' }));
let worker, gifUrl, finalFrameUrl, isPlaying;
let currentRenderId = 0;
let renderStatus = '';

function updateStatus(message = renderStatus) {
  renderStatus = message;
  element('save').disabled = !gifUrl || pendingImages.size > 0;
  element('status').textContent = pendingImages.size ? 'Opening selected photo…' : message;
}

// Sample both pictures on the same square grid. Paint the white matte first so
// transparent input pixels and any padding from a fitted image get the same treatment.
function sampleGrid(image, size, fitWholeImage) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const referenceSide = fitWholeImage
    ? Math.max(image.naturalWidth, image.naturalHeight)
    : Math.min(image.naturalWidth, image.naturalHeight);
  const scale = size / referenceSide;
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);
  return ctx.getImageData(0, 0, size, size).data;
}

// Show the encoded GIF or its final still from the same render.
function showResult(play) {
  isPlaying = play;
  preview.src = play ? gifUrl : finalFrameUrl;
  preview.alt = play ? 'Source pixels moving into the shape of the target' : 'Final rearrangement of the source pixels';
  element('caption').textContent = play ? 'Animation preview' : 'Final frame';
  element('playback').textContent = play ? 'Show final frame' : 'Play animation';
}

function renderFailed(message) {
  worker?.terminate();
  worker = null;
  element('error').textContent = message;
  element('progress').hidden = true;
  updateStatus('Render interrupted.');
  element('retry').hidden = false;
}

// Latest render wins. Decoding can finish after a second selection or settings
// change, so check the render ID before starting work or accepting a worker reply.
async function render() {
  const renderId = ++currentRenderId;
  worker?.terminate();
  worker = null;
  preview.src = selectedImages.target.src;
  preview.alt = 'Target photo';
  element('caption').textContent = 'Target photo';
  if (gifUrl) URL.revokeObjectURL(gifUrl);
  gifUrl = null;
  finalFrameUrl = null;
  element('playback').hidden = element('retry').hidden = true;
  element('progress').hidden = false;
  element('progress').removeAttribute('value');
  element('error').textContent = '';
  updateStatus('Matching source pixels…');
  try {
    await Promise.all(Object.values(selectedImages).map(image => image.decode()));
    if (renderId !== currentRenderId) return;
    const size = Number(element('size').value);
    const fitWholeImage = element('framing').value === 'contain';
    element('source-thumb').style.objectFit = fitWholeImage ? 'contain' : 'cover';
    const source = sampleGrid(selectedImages.source, size, fitWholeImage);
    const target = sampleGrid(selectedImages.target, size, false);
    worker = new Worker(workerScriptUrl);
    worker.onerror = event => {
      if (renderId === currentRenderId) renderFailed(event.message || 'Could not start the image worker.');
    };
    worker.onmessage = ({ data }) => {
      if (renderId !== currentRenderId) return;
      if (data.error) return renderFailed(data.error);
      if (!data.bytes) {
        if (data.frame === 1) updateStatus('Rearranging pixels…');
        element('progress').max = data.total;
        element('progress').value = data.frame;
        return;
      }
      const blob = new Blob([data.bytes], { type: 'image/gif' });
      gifUrl = URL.createObjectURL(blob);
      const still = document.createElement('canvas');
      still.width = still.height = size;
      still.getContext('2d').putImageData(new ImageData(data.finalRGBA, size, size), 0, 0);
      finalFrameUrl = still.toDataURL();
      showResult(!matchMedia('(prefers-reduced-motion: reduce)').matches);
      element('progress').hidden = true;
      element('playback').hidden = false;
      updateStatus(data.colors === 1
        ? 'Single-color source. Every arrangement looks the same.'
        : 'GIF ready · 384 × 384 · ' + (blob.size / 1000000).toFixed(1) + ' MB');
      worker.terminate();
      worker = null;
    };
    // Transfer the pixel buffers to the worker to avoid copying both images.
    worker.postMessage({ source, target, size }, [source.buffer, target.buffer]);
  } catch (error) {
    if (renderId === currentRenderId) renderFailed(error.message || 'Image processing failed.');
  }
}

for (const kind of ['source', 'target']) {
  const input = element(kind + '-file');
  element('pick-' + kind).onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    // Source and target decode independently. Only the latest selection for
    // this slot can replace its image; a failed decode keeps the previous one.
    const selectionId = ++selectionRevisions[kind];
    pendingImages.add(kind);
    updateStatus();
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (selectionId !== selectionRevisions[kind]) {
        URL.revokeObjectURL(url);
        return;
      }
      const previousUrl = selectedImages[kind].src;
      pendingImages.delete(kind);
      selectedImages[kind] = image;
      element(kind + '-thumb').src = url;
      element(kind + '-name').textContent = file.name;
      if (previousUrl.startsWith('blob:')) URL.revokeObjectURL(previousUrl);
      render();
    } catch {
      URL.revokeObjectURL(url);
      if (selectionId === selectionRevisions[kind]) {
        pendingImages.delete(kind);
        element('error').textContent = 'Could not open ' + file.name + '. Try a PNG, JPEG or WebP.';
        updateStatus();
      }
    }
  };
}
element('size').onchange = element('framing').onchange = element('retry').onclick = render;
element('playback').onclick = () => showResult(!isPlaying);
element('save').onclick = () => {
  if (!gifUrl || pendingImages.size) return;
  const link = document.createElement('a');
  link.href = gifUrl;
  link.download = 'pixel-arrange.gif';
  document.body.append(link);
  link.click();
  link.remove();
};
render();
