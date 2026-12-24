// ZIP32, method 0 (STORE). Encoded images are already compressed.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const extensions = { jpeg: '.jpg', png: '.png', webp: '.webp' };

function leaf(name) {
  // Flatten paths even for archives extracted on a different operating system.
  const clean = String(name ?? '').normalize('NFC').split(/[\\/]/).pop()
    .replace(/[\x00-\x1f\x7f<>:"|?*\u202a-\u202e\u2066-\u2069\ud800-\udfff]/gu, '_')
    .replace(/^[.\s]+|[.\s]+$/gu, '');
  return clean || 'image';
}

function fitName(stem, suffix) {
  // Reserve room for the extension and the disambiguating suffix, even for CJK.
  const bytes = new Uint8Array(240 - encoder.encode(suffix).length);
  const { written } = encoder.encodeInto(stem, bytes);
  const name = decoder.decode(bytes.subarray(0, written)).replace(/[.\s]+$/gu, '') || 'image';
  const full = name + suffix;
  return /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])\s*(?:\.|$)/iu.test(full)
    ? '_' + full : full;
}

export function fileName(originalName, format) {
  if (!Object.hasOwn(extensions, format)) throw new Error('不支援這個圖片格式。');
  return fitName(leaf(originalName).replace(/\.[^.]+$/u, ''), '-edited' + extensions[format]);
}

function uniqueName(name, used) {
  const base = leaf(name);
  const ext = base.match(/\.[a-z0-9]{1,16}$/i)?.[0] ?? '';
  const stem = base.slice(0, base.length - ext.length);
  const first = fitName(stem, ext);
  const key = first.toUpperCase();
  if (!used.has(key)) {
    used.set(key, 1);
    return encoder.encode(first);
  }
  const marker = stem.endsWith('-edited') && stem.length > 7 ? '-edited' : '';
  const prefix = stem.slice(0, stem.length - marker.length);
  let n = used.get(key);
  let candidate;
  do {
    candidate = fitName(prefix, marker + ' (' + (++n) + ')' + ext);
  } while (used.has(candidate.toUpperCase()));
  used.set(key, n);
  used.set(candidate.toUpperCase(), 1);
  return encoder.encode(candidate);
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});

async function checksum(blob, cancelled) {
  let crc = 0xffffffff;
  const chunk = 1024 * 1024;
  for (let i = 0; i < blob.size; i += chunk) {
    if (cancelled()) throw new DOMException('已取消', 'AbortError');
    const bytes = new Uint8Array(await blob.slice(i, i + chunk).arrayBuffer());
    for (let j = 0; j < bytes.length; j++) {
      crc = (crc >>> 8) ^ table[(crc ^ bytes[j]) & 255];
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export async function createZip(entries, cancelled = () => false) {
  if (!Array.isArray(entries) || !entries.length) throw new Error('請先加入圖片。');
  if (entries.length >= 0xffff) throw new Error('圖片過多，請分批下載。');

  // Preflight the complete archive, including its two copies of every filename.
  // Avoid the sentinel values reserved for ZIP64.
  const used = new Map();
  const files = [];
  let total = 22;
  for (const item of entries) {
    if (!(item?.blob instanceof Blob)) throw new Error('圖片資料不完整，請重新匯出。');
    const name = uniqueName(item.name, used);
    total += 30 + 46 + 2 * name.length + item.blob.size;
    if (total >= 0xffffffff) throw new Error('ZIP 達到 4 GiB 上限，請分批下載。');
    files.push({ name, blob: item.blob });
  }

  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, blob } of files) {
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8
    local.setUint16(12, 0x0021, true); // 1980-01-01, omit source timestamps
    try {
      local.setUint32(14, await checksum(blob, cancelled), true);
    } catch (cause) {
      if (cause?.name === 'AbortError') throw cause;
      throw new Error('無法讀取圖片，請重新加入後再試。', { cause });
    }
    local.setUint32(18, blob.size, true);
    local.setUint32(22, blob.size, true);
    local.setUint16(26, name.length, true);
    parts.push(local, name, blob);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
    central.setUint32(42, offset, true);
    directory.push(central, name);
    offset += 30 + name.length + blob.size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, total - offset - 22, true);
  end.setUint32(16, offset, true);
  return new Blob(parts.concat(directory, end), { type: 'application/zip' });
}
