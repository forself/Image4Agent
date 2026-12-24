import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { fileName, createZip } from '../src/archive.js';

function entry(name, text = name) {
  return { name, blob: new Blob([text]) };
}

async function read(entries) {
  const zip = await createZip(entries);
  assert.equal(zip.type, 'application/zip');
  return JSZip.loadAsync(await zip.arrayBuffer(), { checkCRC32: true });
}

test('輸出檔名保留原名、替換副檔名並標記編輯版本', () => {
  assert.equal(fileName('相簿.原稿.PNG', 'jpeg'), '相簿.原稿-edited.jpg');
  assert.equal(fileName('海邊🌊', 'webp'), '海邊🌊-edited.webp');
  assert.equal(fileName('C:\\fakepath\\photo.jpg', 'png'), 'photo-edited.png');
  assert.equal(fileName('../../', 'jpeg'), 'image-edited.jpg');
  assert.equal(fileName('a:*?|.jpg', 'jpeg'), 'a____-edited.jpg');
  assert.throws(() => fileName('test.jpg', 'toString'), /格式/);
  assert.throws(() => fileName('test.jpg', '../x'), /格式/);
});

test('JSZip 跨庫讀取與標準 CRC32 測試向量', async () => {
  const archive = await createZip([entry('照片.png', '123456789'), entry('空白.png', '')]);
  const bytes = await archive.arrayBuffer();
  const view = new DataView(bytes);
  assert.equal(view.getUint16(6, true), 0x0800);
  assert.equal(view.getUint16(8, true), 0);
  assert.equal(view.getUint32(14, true), 0xcbf43926);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  assert.equal(await zip.file('照片.png').async('string'), '123456789');
  assert.equal(await zip.file('空白.png').async('string'), '');
  const payloadStart = 30 + view.getUint16(26, true);
  view.setUint8(payloadStart, 0);
  await assert.rejects(JSZip.loadAsync(bytes, { checkCRC32: true }), /CRC32/);
});

test('大小寫、Unicode 正規化及既有編號衝突都不覆寫', async () => {
  const names = ['A.png', 'A (2).png', 'a.PNG', 'A.png', 'é.jpg', 'e\u0301.jpg', 'x', 'x'];
  const zip = await read(names.map((name, i) => entry(name, String(i))));
  const expected = ['A.png', 'A (2).png', 'a (3).PNG', 'A (4).png', 'é.jpg', 'é (2).jpg', 'x', 'x (2)'];
  assert.deepEqual(Object.keys(zip.files), expected);
  for (const [i, name] of expected.entries()) {
    assert.equal(await zip.file(name).async('string'), String(i));
  }
});

test('扁平化不安全路徑、控制字元、保留名稱與超長檔名', async () => {
  const huge = fileName('東京🌇'.repeat(100) + '.JPG', 'webp');
  const names = ['../a.jpg', '..\\a.jpg', '/a.jpg', '..', 'a\0b.png', 'NUL.png',
    'con .png', 'lpt¹.webp', 'A\u202eexe.jpg', '.hidden.jpg. ', huge, huge];
  const zip = await read(names.map(n => entry(n)));
  const result = Object.keys(zip.files);
  assert.equal(result.length, names.length);
  assert.deepEqual(result.slice(0, 10), ['a.jpg', 'a (2).jpg', 'a (3).jpg', 'image',
    'a_b.png', '_NUL.png', '_con.png', '_lpt¹.webp', 'A_exe.jpg', 'hidden.jpg']);
  for (const name of result) {
    assert.equal(zip.files[name].unsafeOriginalName, name);
    assert.ok(Buffer.byteLength(name) <= 255);
    assert.doesNotMatch(name, /[/\\\uFFFD]/);
  }
  assert.match(result[10], /-edited\.webp$/);
  assert.match(result[11], /-edited \(2\)\.webp$/);
});

test('多段讀取二進位內容，只對切片要求 ArrayBuffer', async () => {
  let slices = 0;
  class ChunkOnly extends Blob {
    arrayBuffer() { assert.fail('不應整張圖片讀入記憶體'); }
    slice(start, end) {
      assert.ok(end - start <= 1024 * 1024);
      slices++;
      return super.slice(start, end);
    }
  }
  const input = Uint8Array.from({ length: 2 * 1024 * 1024 + 59 }, (_, i) => i % 251);
  const zip = await read([{ name: 'bytes.png', blob: new ChunkOnly([input]) }]);
  assert.equal(slices, 3);
  assert.deepEqual(await zip.file('bytes.png').async('uint8array'), input);
});

test('空清單、讀取錯誤與 ZIP32 邊界在封裝前攔下', async () => {
  await assert.rejects(createZip([]), /加入/);
  await assert.rejects(createZip([null]), /不完整/);
  await assert.rejects(createZip(new Array(0xffff)), /過多/);
  class Large extends Blob {
    // The combined entries exceed the limit only after adding the ZIP headers.
    get size() { return 0x7fffffff - 10; }
    slice() { throw new Error('不應嘗試讀取'); }
  }
  await assert.rejects(createZip([{ name: 'a', blob: new Large() },
    { name: 'b', blob: new Large() }]), /4 GiB/);
  class Unreadable extends Blob {
    slice() { throw new Error('I/O'); }
  }
  await assert.rejects(createZip([{ name: 'bad', blob: new Unreadable(['!']) }]), /無法讀取/);
});
