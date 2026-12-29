// ImageBitmap owns the EXIF-corrected source. Call close() after the last render.
const invalid = '圖片資料不完整或已損壞。';
const animated = '不支援動畫圖片，請先匯出單張靜態圖片。';
function requireImage(condition, message = invalid) {
  if (!condition) throw new Error(message);
}

function checkSize(w, h) {
  requireImage(Number.isSafeInteger(w) && Number.isSafeInteger(h) && w > 0 && h > 0,
    '寬度與高度必須為正整數。');
  requireImage(w <= 16384 && h <= 16384 && w * h <= 32_000_000,
    '圖片過大，長邊最多 16,384 像素，總像素最多 3,200 萬。');
}

// Check the declared dimensions before asking the browser to allocate decoded pixels.
function checkJPEG(b, v) {
  let pos = 2, frame = false;
  while (pos + 4 <= b.length) {
    requireImage(b[pos++] === 0xff);
    while (b[pos] === 0xff) pos++;
    const marker = b[pos++];
    requireImage(pos + 2 <= b.length);
    const size = v.getUint16(pos);
    requireImage(size >= 2 && pos + size <= b.length);
    // SOF markers. C4, C8 and CC are tables or extensions, not frames.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      requireImage(!frame && size >= 8);
      checkSize(v.getUint16(pos + 5), v.getUint16(pos + 3));
      frame = true;
    }
    pos += size;
    if (marker === 0xda) {
      requireImage(frame);
      // Browser decoders sometimes silently display a truncated JPEG.
      for (let i = b.length - 1; i > pos; i--) {
        if (b[i] === 0xd9 && b[i - 1] === 0xff) return;
      }
      break;
    }
  }
  throw new Error(invalid);
}

function checkPNG(b, v, tag) {
  requireImage(b.length >= 45 && v.getUint32(8) === 13 && tag(12) === 'IHDR');
  checkSize(v.getUint32(16), v.getUint32(20));
  let hasPixels = false;
  for (let p = 33; p + 12 <= b.length;) {
    const size = v.getUint32(p), name = tag(p + 4);
    requireImage(p + size + 12 <= b.length && name !== 'IHDR');
    requireImage(name !== 'acTL' && name !== 'fcTL' && name !== 'fdAT', animated);
    if (name === 'IDAT' && size) hasPixels = true;
    if (name === 'IEND' && size === 0 && hasPixels) return;
    p += size + 12;
  }
  throw new Error(invalid);
}

function checkWebP(b, v, tag) {
  const end = v.getUint32(4, true) + 8;
  requireImage(end <= b.length);
  const u24 = i => v.getUint16(i, true) + (b[i + 2] << 16);
  let hasPixels = false;
  for (let p = 12; p + 8 <= end;) {
    const name = tag(p), size = v.getUint32(p + 4, true), data = p + 8;
    requireImage(data + size <= end);
    requireImage(name !== 'ANIM' && name !== 'ANMF', animated);
    if (name === 'VP8X') {
      requireImage(size >= 10);
      requireImage(!(b[data] & 2), animated);
      checkSize(1 + u24(data + 4), 1 + u24(data + 7));
    } else if (name === 'VP8L') {
      requireImage(size >= 5 && b[data] === 0x2f);
      const bits = v.getUint32(data + 1, true);
      checkSize(1 + (bits & 16383), 1 + ((bits >>> 14) & 16383));
      hasPixels = true;
    } else if (name === 'VP8 ') {
      requireImage(size >= 10 && u24(data + 3) === 0x2a019d);
      checkSize(v.getUint16(data + 6, true) & 16383, v.getUint16(data + 8, true) & 16383);
      hasPixels = true;
    }
    p = data + size + (size & 1);
  }
  requireImage(hasPixels);
}

async function inspect(file) {
  requireImage(file && file.size >= 12);
  requireImage(file.size <= 64 * 1024 * 1024, '單張圖片不可超過 64 MiB。');
  let bytes;
  try { bytes = await file.arrayBuffer(); }
  catch { throw new Error('讀取圖片失敗，請重新選擇檔案。'); }
  const b = new Uint8Array(bytes), v = new DataView(bytes);
  const tag = i => String.fromCharCode(b[i], b[i+1], b[i+2], b[i+3]);
  if (b[0] === 0xff && b[1] === 0xd8) {
    checkJPEG(b, v);
    return 'image/jpeg';
  }
  if (v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
    checkPNG(b, v, tag);
    return 'image/png';
  }
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    checkWebP(b, v, tag);
    return 'image/webp';
  }
  throw new Error('僅支援 JPG、PNG 與 WebP 靜態圖片。');
}

export async function decode(file) {
  const mime = await inspect(file);
  requireImage(typeof createImageBitmap === 'function', '瀏覽器不支援圖片解碼，請更新瀏覽器。');
  let source;
  try {
    source = await createImageBitmap(file.slice(0, file.size, mime), {imageOrientation: 'from-image'});
  } catch {
    throw new Error('解碼失敗，請確認圖片完整或改用較小的圖片。');
  }
  try { checkSize(source.width, source.height); }
  catch (error) { source.close(); throw error; }
  return source;
}

function pixels(n) {
  requireImage(Number.isSafeInteger(n) && n > 0, '請輸入以像素為單位的正整數。');
  return n;
}

export function plan(source, settings) {
  const {width: W, height: H} = source;
  checkSize(W, H);
  const {rotation = 0, resize = 'original', width, height, allowUpscale} = settings;
  const {x, y, w, h} = settings.crop ?? {x: 0, y: 0, w: 1, h: 1};
  requireImage([x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0
    && x + w <= 1 + 1e-8 && y + h <= 1 + 1e-8, '裁切範圍必須在原圖內。');
  requireImage([0, 90, 180, 270].includes(rotation), '旋轉角度必須為 0、90、180 或 270 度。');
  // Snap the two edges independently so adjoining crops have a common boundary.
  const sx = Math.min(W - 1, Math.round(x * W)), sy = Math.min(H - 1, Math.round(y * H));
  const sw = Math.max(1, Math.min(W, Math.round((x + w) * W)) - sx);
  const sh = Math.max(1, Math.min(H, Math.round((y + h) * H)) - sy);
  const [rw, rh] = rotation % 180 ? [sh, sw] : [sw, sh];
  let scale = 1;
  switch (resize) {
    case 'original': break;
    case 'width': scale = pixels(width) / rw; break;
    case 'height': scale = pixels(height) / rh; break;
    case 'fit': scale = Math.min(pixels(width) / rw, pixels(height) / rh); break;
    case 'exact': pixels(width); pixels(height); break;
    default: throw new Error('不支援此尺寸調整方式。');
  }
  if (!allowUpscale) scale = Math.min(1, scale);
  const outW = resize === 'exact' ? width : Math.max(1, Math.round(rw * scale));
  const outH = resize === 'exact' ? height : Math.max(1, Math.round(rh * scale));
  checkSize(outW, outH);
  return {sx, sy, sw, sh, rotation, width: outW, height: outH};
}

export function geometry(source, settings = {}) {
  const {width, height} = plan(source, settings);
  return {width, height};
}

export async function render(source, settings = {}) {
  const {sx, sy, sw, sh, rotation, width, height} = plan(source, settings);
  const {format = 'jpeg', quality = 85} = settings;
  requireImage(['jpeg', 'png', 'webp'].includes(format), '不支援此輸出格式。');
  if (format !== 'png') {
    requireImage(Number.isFinite(quality) && quality >= 1 && quality <= 100, '圖片品質需介於 1 到 100。');
  }
  const mime = 'image/' + format;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    requireImage(ctx, '無法建立畫布，請縮小輸出尺寸。');
    if (format === 'jpeg') {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingQuality = 'high';
    if (rotation === 90) ctx.setTransform(0, 1, -1, 0, width, 0);
    if (rotation === 180) ctx.setTransform(-1, 0, 0, -1, width, height);
    if (rotation === 270) ctx.setTransform(0, -1, 1, 0, 0, height);
    const [dw, dh] = rotation % 180 ? [height, width] : [width, height];
    // Both upsampling and downsampling can sample outside the crop.
    // Isolate it at native resolution before applying either filter.
    if ((dw !== sw || dh !== sh) && (sw < source.width || sh < source.height)) {
      // Another ImageBitmap crop could apply the original EXIF rotation twice.
      const region = document.createElement('canvas');
      region.width = sw;
      region.height = sh;
      try {
        const tile = region.getContext('2d');
        requireImage(tile, '無法建立裁切畫布，請縮小圖片。');
        tile.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
        ctx.drawImage(region, 0, 0, dw, dh);
      } finally {
        region.width = region.height = 1;
      }
    } else {
      ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
    }
    ctx.resetTransform();
    if(settings.applyAdjust)await settings.applyAdjust(canvas,settings.adjust);
    const limited=await settings.encodeTarget?.(canvas,mime,quality/100,settings.adjust);
    const blob = limited || await new Promise(resolve => canvas.toBlob(resolve, mime, quality / 100));
    requireImage(blob && blob.size, '圖片輸出失敗，請縮小輸出尺寸。');
    requireImage(blob.type === mime, '瀏覽器無法輸出此格式，請更換輸出格式。');
    return {blob, width, height};
  } finally {
    canvas.width = canvas.height = 1;
  }
}
