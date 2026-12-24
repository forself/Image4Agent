// Exercise the real browser codecs without a server, user files, or network access.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {geometry} from '../src/engine.js';

const shape = {width: 1200, height: 800};
function size(opts, width, height) {
  assert.deepEqual(geometry(shape, opts), {width, height});
}
size({}, 1200, 800);
size({rotation: 90}, 800, 1200);
size({resize: 'height', height: 300}, 450, 300);
size({resize: 'height', height: 1600}, 1200, 800);
size({resize: 'width', width: 1800, allowUpscale: true}, 1800, 1200);
size({resize: 'exact', width: 1600, height: 480}, 1600, 480);
size({resize: 'fit', width: 640, height: 480}, 640, 427);
size({resize: 'fit', width: 640, height: 480, rotation: 270}, 320, 480);
size({crop: {x: 0.1, y: 0.25, w: 0.3, h: 0.5}, rotation: 90, resize: 'width', width: 200}, 200, 180);
size({crop: {x: 0.999999, y: 0, w: 0.000001, h: 0.000001}}, 1, 1);
for (const settings of [
  {rotation: 45}, {crop: {x: 0.1, y: 0, w: 1, h: 1}}, {crop: {x: 0, y: 0, w: NaN, h: 0.5}},
  {resize: 'width', width: 0}, {resize: 'fit', width: Infinity, height: 2},
  {resize: 'exact', width: 8000, height: 8000}, {resize: 'exact', width: 16385, height: 1},
  {resize: 'unknown'}
]) assert.throws(() => geometry(shape, settings));

const channel = process.env.BROWSER_CHANNEL || 'chrome';
const browser = await chromium.launch({channel});
try {
  const page = await browser.newPage({offline: true});
  const requests = [];
  page.on('request', req => requests.push(req.url()));
  const script = await readFile(new URL('../src/engine.js', import.meta.url));
  const result = await page.evaluate(async scriptURL => {
    const {decode, render, geometry} = await import(scriptURL);
    let checks = 0;
    function ok(value, hint) {
      if (!value) throw new Error(hint);
      checks++;
    }
    async function rejects(promise, pattern) {
      try { await promise; }
      catch (error) { ok(pattern.test(error.message), error.message); return; }
      throw new Error('Expected rejection ' + pattern);
    }
    function pixel(image, x, y, expected, tolerance = 0) {
      const c = document.createElement('canvas');
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const actual = ctx.getImageData(x, y, 1, 1).data;
      ok(expected.every((v, i) => Math.abs(v - actual[i]) <= tolerance),
        'pixel ' + x + ',' + y + ': ' + actual + ' != ' + expected);
    }
    async function roundtrip(source, settings) {
      const expected = geometry(source, settings);
      const {blob, width, height} = await render(source, settings);
      ok(blob.type === 'image/' + settings.format, 'mime');
      ok(width === expected.width && height === expected.height, 'geometry');
      const decoded = await decode(blob);
      ok(decoded.width === width && decoded.height === height, 'encoded dimensions');
      return {blob, decoded};
    }

    const r = [255,0,0,255], g = [0,255,0,255], b = [0,0,255,255], t = [0,0,0,0], white = [255,255,255,255];
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    for (const [x, y, rgb] of [[0,0,'red'], [48,0,'lime'], [0,32,'blue']]) {
      ctx.fillStyle = rgb;
      ctx.fillRect(x, y, 48, 32);
    }
    const png = await new Promise(resolve => canvas.toBlob(resolve));
    // Incorrect or absent filename extensions and MIME hints must not alter decoding.
    const source = await decode(new File([png], 'photo.jpg', {type: 'image/jpeg'}));
    for (const [rotation, corners] of [[0,[r,g,b,t]], [90,[b,r,t,g]], [180,[t,b,g,r]], [270,[g,t,r,b]]]) {
      const {decoded} = await roundtrip(source, {format: 'png', rotation});
      for (const [i, color] of corners.entries()) {
        pixel(decoded, i % 2 ? decoded.width - 8 : 8, i < 2 ? 8 : decoded.height - 8, color);
      }
      decoded.close();
    }
    const {decoded: crop} = await roundtrip(source, {
      format: 'png', rotation: 90, crop: {x: 0.5, y: 0, w: 0.5, h: 1},
      resize: 'fit', width: 32, height: 32
    });
    ok(crop.width === 32 && crop.height === 24, 'crop before rotation, fit after rotation');
    pixel(crop, 5, 12, t);
    pixel(crop, 27, 12, g);
    crop.close();
    const {decoded: enlarged} = await roundtrip(source, {
      format: 'png', crop: {x: 0.5, y: 0, w: 0.5, h: 0.5},
      resize: 'width', width: 240, allowUpscale: true
    });
    pixel(enlarged, 0, 0, g);
    pixel(enlarged, 0, 159, g);
    enlarged.close();

    // Odd, off-grid crop edges expose downsampling filters that read outside the crop.
    canvas.width = 500;
    canvas.height = 450;
    ctx.fillStyle = 'red';
    ctx.fillRect(0, 0, 500, 450);
    ctx.fillStyle = 'lime';
    ctx.fillRect(5, 2, 257, 235);
    // Decode a real PNG. Browsers may use different filters for canvas-backed bitmaps.
    const bordered = await decode(await new Promise(resolve => canvas.toBlob(resolve)));
    for (const [width, height, rotation] of [
      [129, 118, 0], [26, 24, 0], [118, 129, 90], [129, 235, 180], [118, 257, 270]
    ]) {
      const {decoded} = await roundtrip(bordered, {
        format: 'png', crop: {x: 5/500, y: 2/450, w: 257/500, h: 235/450},
        resize: 'exact', width, height, rotation
      });
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(decoded, 0, 0);
      const pixels = ctx.getImageData(0, 0, width, height).data;
      decoded.close();
      ok(pixels.every((value, i) => value === g[i % 4]),
        'crop bleed at ' + width + 'x' + height + ', rotation ' + rotation);
    }
    bordered.close();

    const {decoded: jpeg, blob: jpg} = await roundtrip(source, {format: 'jpeg', quality: 92});
    pixel(jpeg, 72, 48, white, 6);
    jpeg.close();
    const {decoded: webp, blob: web} = await roundtrip(source, {format: 'webp', quality: 80});
    pixel(webp, 72, 48, t);
    pixel(webp, 24, 48, b, 6);
    webp.close();

    // APP1 with one little-endian TIFF orientation field.
    for (const orientation of [2,6]) {
      const app1 = Uint8Array.of(255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,
        1,0,18,1,3,0,1,0,0,0,orientation,0,0,0,0,0,0,0);
      const oriented = await decode(new Blob([jpg.slice(0,2), app1, jpg.slice(2)]));
      ok(oriented.width === (orientation === 6 ? 64 : 96), 'EXIF width');
      pixel(oriented, 12, 12, orientation === 6 ? b : g, 8);
      const {decoded} = await roundtrip(oriented, {
        format: 'png', crop: {x: 0, y: 0, w: 0.5, h: 0.5},
        resize: 'width', width: 100, allowUpscale: true
      });
      pixel(decoded, 12, 12, orientation === 6 ? b : g, 8);
      oriented.close();
      decoded.close();
    }

    // A deterministic, textured input makes the quality control observable.
    canvas.width = canvas.height = 256;
    const noise = ctx.createImageData(256, 256);
    let seed = 13;
    for (let k = 0; k < noise.data.length; k++) {
      seed = Math.imul(seed, 1664525) + 1013904223 | 0;
      noise.data[k] = k % 4 === 3 ? 255 : seed >>> 24;
    }
    ctx.putImageData(noise, 0, 0);
    const texture = await createImageBitmap(canvas);
    const compression = {};
    for (const format of ['jpeg', 'webp']) {
      const low = await render(texture, {format, quality: 25});
      const high = await render(texture, {format, quality: 95});
      ok(low.blob.size < high.blob.size, format + ' quality');
      compression[format] = [low.blob.size, high.blob.size];
    }
    texture.close();

    await rejects(render(source, {quality: 0}), /品質/);
    await rejects(render(source, {format: 'tiff'}), /格式/);
    await rejects(decode(new Blob(['invalid image file'], {type: 'image/png'})), /僅支援/);
    for (const file of [jpg, web, png]) await rejects(decode(file.slice(0, -4)), /完整|損壞/);
    const oversized = await png.arrayBuffer();
    new DataView(oversized).setUint32(16, 20000);
    await rejects(decode(new Blob([oversized])), /過大/);
    const actl = Uint8Array.of(0,0,0,8,97,99,84,76,0,0,0,2,0,0,0,0,0,0,0,0);
    await rejects(decode(new Blob([png.slice(0,33), actl, png.slice(33)])), /動畫/);
    const anim = await web.arrayBuffer();
    new Uint8Array(anim)[20] |= 2; // VP8X animation flag
    await rejects(decode(new Blob([anim])), /動畫/);
    const block = new Blob([new Uint8Array(1024 * 1024)]);
    await rejects(decode(new Blob(Array(65).fill(block))), /64 MiB/);
    source.close();
    return {checks, compression};
  }, 'data:text/javascript;base64,' + script.toString('base64'));
  assert.deepEqual(requests, []);
  console.log('Engine OK, offline ' + channel, result);
} finally {
  await browser.close();
}
