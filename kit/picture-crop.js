/**
 * kit/picture-crop.js — the crop step every picture upload goes through.
 *
 * export: cropPictureFile(file, { maxLength }) → Promise<dataURL | null>
 *
 * Choosing a picture never saves it whole. This opens the crop sheet first:
 * the picture under a circular mask (the exact shape every picture in the
 * kit displays in), drag to position, pinch or the slider to zoom, then
 * Cancel (resolves null, nothing saved) or Use Photo (resolves the cropped
 * square as a data URL, sized and compressed to fit maxLength). The owner
 * picture (kit/profile.js) and every record picture (kit/record-picture.js:
 * customers, students, any entity with a picture) share this one step, so
 * no upload surface can bypass it.
 */

const OUTPUT = 256; // stored square, px; displays are discs of 84px and under
const MAX_ZOOM = 4;

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Decode the file honouring its EXIF orientation where the browser can. */
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      if (bmp && bmp.width && bmp.height) return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close && bmp.close() };
    } catch (_) { /* fall through to the img route */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file is not an image.'));
      i.src = url;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error('That file is not an image.');
    return { source: img, width, height, close: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

export async function cropPictureFile(file, { maxLength = 150000 } = {}) {
  const { source, width, height, close } = await decode(file);
  return new Promise((resolve) => {
    const overlay = el('div', 'sk-crop');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Crop Picture');
    const sheet = el('div', 'sk-crop__sheet');
    const title = el('h2', 'sk-crop__title', 'Crop Picture');
    const hint = el('p', 'sk-crop__hint', 'Drag to position. Pinch, or use the slider, to zoom.');
    const stage = el('div', 'sk-crop__stage');
    const img = el('img', 'sk-crop__img');
    img.alt = '';
    img.draggable = false;
    // A display copy only; the stored crop is drawn from the decoded source.
    const displayUrl = URL.createObjectURL(file);
    img.src = displayUrl;
    const ring = el('div', 'sk-crop__ring');
    stage.append(img, ring);

    const zoomRow = el('label', 'sk-crop__zoom');
    zoomRow.appendChild(el('span', null, 'Zoom'));
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '1';
    slider.max = String(MAX_ZOOM);
    slider.step = '0.01';
    slider.value = '1';
    slider.setAttribute('aria-label', 'Zoom');
    zoomRow.appendChild(slider);

    const actions = el('div', 'sk-crop__actions');
    const cancel = el('button', 'btn', 'Cancel');
    cancel.type = 'button';
    const use = el('button', 'btn btn-primary', 'Use Photo');
    use.type = 'button';
    actions.append(cancel, use);

    sheet.append(title, hint, stage, zoomRow, actions);
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);

    // Geometry: the stage is the crop square. baseScale covers it; zoom
    // multiplies; (x, y) is the picture's top-left inside the stage, clamped
    // so the square is always covered.
    let stageSize = stage.clientWidth || 300;
    let zoom = 1;
    let x = 0;
    let y = 0;
    const baseScale = () => stageSize / Math.min(width, height);
    function clamp() {
      const s = baseScale() * zoom;
      x = Math.min(0, Math.max(stageSize - width * s, x));
      y = Math.min(0, Math.max(stageSize - height * s, y));
    }
    function render() {
      clamp();
      const s = baseScale() * zoom;
      img.style.width = (width * s) + 'px';
      img.style.height = (height * s) + 'px';
      img.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
      slider.value = String(zoom);
    }
    function centre() {
      const s = baseScale() * zoom;
      x = (stageSize - width * s) / 2;
      y = (stageSize - height * s) / 2;
    }
    function setZoom(next, cx = stageSize / 2, cy = stageSize / 2) {
      const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
      if (clamped === zoom) { render(); return; }
      // Keep the point under (cx, cy) still while zooming.
      const ratio = clamped / zoom;
      x = cx - (cx - x) * ratio;
      y = cy - (cy - y) * ratio;
      zoom = clamped;
      render();
    }
    centre();
    render();
    // The stage size is final only once laid out; re-centre on the real size.
    requestAnimationFrame(() => {
      const real = stage.clientWidth;
      if (real && real !== stageSize) { stageSize = real; centre(); render(); }
    });

    const pointers = new Map();
    let pinchStart = 0;
    let pinchZoom = 1;
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
        pinchZoom = zoom;
      }
      e.preventDefault();
    });
    stage.addEventListener('pointermove', (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinchStart > 0) {
        const [a, b] = [...pointers.values()];
        const rect = stage.getBoundingClientRect();
        setZoom(pinchZoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinchStart),
          (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      } else if (pointers.size === 1) {
        x += e.clientX - prev.x;
        y += e.clientY - prev.y;
        render();
      }
    });
    const release = (e) => { pointers.delete(e.pointerId); pinchStart = 0; };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    slider.addEventListener('input', () => setZoom(parseFloat(slider.value) || 1));

    function finish(value) {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      URL.revokeObjectURL(displayUrl);
      close();
      resolve(value);
    }
    function onKey(e) { if (e.key === 'Escape') finish(null); }
    document.addEventListener('keydown', onKey);
    cancel.addEventListener('click', () => finish(null));
    use.addEventListener('click', () => {
      const s = baseScale() * zoom;
      const side = stageSize / s; // crop square in source pixels
      let out = OUTPUT;
      let url = '';
      while (out >= 96) {
        const canvas = document.createElement('canvas');
        canvas.width = out;
        canvas.height = out;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(source, -x / s, -y / s, side, side, 0, 0, out, out);
        url = canvas.toDataURL('image/png');
        if (url.length > maxLength) url = canvas.toDataURL('image/jpeg', 0.85);
        if (url.length <= maxLength) break;
        out = Math.round(out * 0.75);
      }
      finish(typeof url === 'string' && url.startsWith('data:image/') ? url : null);
    });
    use.focus();
  });
}
