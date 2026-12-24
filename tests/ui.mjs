import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import JSZip from 'jszip';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'output/playwright');
const quick = process.argv.includes('--quick');
const viewports = [
  ['chrome', 1440, 900], ['msedge', 1024, 768],
  ['chrome', 768, 1024], ['msedge', 390, 844],
];
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', woff2: 'font/woff2', txt: 'text/plain' };
const server = createServer(async (req, res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1);
  try {
    if (!/^(assets\/)?[\w.-]+\.\w+$/.test(file)) throw Error();
    const body = await readFile(path.join(root, file));
    res.writeHead(200, { 'Content-Type': mime[file.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

async function offlineIndex(temp) {
  const bytes = await readFile(path.join(root, 'dist/Image4Agent.zip')).catch(err => {
    if (err.code !== 'ENOENT') throw err;
  });
  if (!bytes) return ['file', pathToFileURL(path.join(root, 'index.html')).href];
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const index = Object.keys(zip.files).find(name => /^(?:Image4Agent\/)?index\.html$/.test(name));
  assert.ok(index, 'ZIP 缺少 index.html');
  for (const item of Object.values(zip.files)) {
    if (item.dir) continue;
    const file = path.resolve(temp, item.name);
    assert.ok(file.startsWith(temp + path.sep) && !/[:\\]/.test(item.name));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, await item.async('nodebuffer'));
  }
  return ['zip', pathToFileURL(path.join(temp, index)).href];
}

function observeStartup() {
  const metrics = window.startupTest = { cls: 0, lcp: 0, ready: 0, shifts: [] };
  let first, previous, value = 0;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue;
      if (!previous || entry.startTime - previous >= 1000 || entry.startTime - first >= 5000) {
        first = entry.startTime;
        value = 0;
      }
      previous = entry.startTime;
      value += entry.value;
      metrics.cls = Math.max(metrics.cls, value);
      metrics.shifts.push({
        time: entry.startTime, score: entry.value,
        nodes: entry.sources.map(({ node, previousRect, currentRect }) => ({
          name: node?.id || node?.className || node?.parentElement?.id || node?.nodeName,
          old: [previousRect.x, previousRect.y, previousRect.width, previousRect.height],
          now: [currentRect.x, currentRect.y, currentRect.width, currentRect.height],
        })),
      });
    }
  }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver(list => {
    metrics.lcp = list.getEntries().at(-1).startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  function check() {
    if (document.documentElement?.dataset.ready === 'true') metrics.ready = Math.round(performance.now());
    else requestAnimationFrame(check);
  }
  requestAnimationFrame(check);
}

async function sampleFiles(page) {
  const images = await page.evaluate(() => [[80, 60], [40, 28]].map(([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = 'red';
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'cyan';
    g.fillRect(w / 2, 0, w / 2, h);
    return c.toDataURL().split(',')[1];
  }));
  return images.map(data => ({ name: '同名.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }));
}

async function download(page, locator) {
  const [result] = await Promise.all([page.waitForEvent('download'), locator.click()]);
  assert.equal(await result.failure(), null);
  return { name: result.suggestedFilename(), bytes: await readFile(await result.path()) };
}

async function inspect(page, bytes, ext, rotated, dimensions = rotated ? [60, 60] : [40, 28]) {
  if (ext === 'jpg') assert.equal(bytes.readUInt16BE(0), 0xffd8);
  else assert.equal(ext === 'png' ? bytes.toString('ascii', 1, 4) : bytes.toString('ascii', 8, 12), ext.toUpperCase());
  const info = await page.evaluate(async data => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(data)]));
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const g = c.getContext('2d');
    g.drawImage(image, 0, 0);
    image.close();
    const red = (x, y) => g.getImageData(x, y, 1, 1).data[0] > 128;
    return [c.width, c.height, red(4, 4), red(c.width - 5, 4), red(4, c.height - 5)];
  }, Array.from(bytes));
  assert.deepEqual(info, [...dimensions, true, rotated, !rotated]);
  return info.slice(0, 2);
}

async function exercise(page, row, url) {
  page.setDefaultTimeout(10000);
  const ready = () => page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  const shot = name => page.screenshot({ path: path.join(out, row.id + '-' + name + '.png'), fullPage: true });
  const click = selector => row.width <= 1024 ? page.locator(selector).tap() : page.locator(selector).click();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.addInitScript(observeStartup);
  await page.goto(url);
  await ready();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(750);
  Object.assign(row, await page.evaluate(() => ({
    ...window.startupTest,
    fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
    online: navigator.onLine,
    preview: document.querySelector('#preview').getBoundingClientRect().width,
  })));
  row.overflow = await overflow();
  await shot('initial');
  assert.equal(row.online, row.mode === 'http');
  assert.ok(row.preview > 0);
  await click('#guideBtn');
  await page.locator('#guide').waitFor({ state: 'visible' });
  await click('#dismissHelp');
  await page.locator('#guide').waitFor({ state: 'hidden' });

  const files = await sampleFiles(page);
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), click('#pickFiles')]);
  assert.equal(picker.isMultiple(), true);
  await picker.setFiles(files);
  const picks = page.locator('#queue .pick');
  await picks.nth(1).waitFor({ state: 'visible' });
  assert.equal(await picks.count(), 2);
  await ready();
  await picks.first().click();
  await ready();
  const ext = row.channel === 'chrome' ? 'webp' : 'png';
  await click('#fmt-' + ext);
  await ready();
  await click('#rotate');
  await ready();
  await click('#crop');
  await click('#ratio1');
  assert.equal(await page.inputValue('#pixel-w'), '60');
  assert.equal(await page.inputValue('#pixel-h'), '60');
  await shot('crop');
  await click('#applyCrop');
  await ready();
  row.editedOverflow = await overflow();
  await shot('edited');

  const single = await download(page, page.locator('#saveOne'));
  assert.equal(single.name, '同名-edited.' + ext);
  row.single = await inspect(page, single.bytes, ext, true);
  const batch = await download(page, page.locator('#saveAll'));
  assert.equal(batch.name, 'Image4Agent-images.zip');
  const zip = await JSZip.loadAsync(batch.bytes, { checkCRC32: true });
  const names = Object.keys(zip.files);
  assert.deepEqual(names, [single.name, '同名-edited (2).' + ext]);
  row.zip = [];
  for (const [i, name] of names.entries()) {
    const bytes = await zip.file(name).async('nodebuffer');
    if (i === 0) assert.ok(bytes.equals(single.bytes), 'ZIP 與單張應使用相同的輸出');
    row.zip.push({ name, size: await inspect(page, bytes, ext, !i) });
  }
  await click('#see-original');
  assert.deepEqual(await page.locator('#preview').evaluate(c => [c.width, c.height]), [80, 60]);
  await click('#see-output');
  assert.deepEqual(await page.locator('#preview').evaluate(c => [c.width, c.height]), [60, 60]);
  await click('#applyAll');
  await click('#ok');
  await page.waitForFunction(() => document.querySelectorAll('#queue [data-edited=true]').length === 2);
  await picks.nth(1).click();
  await ready();
  const shared = await download(page, page.locator('#saveOne'));
  row.shared = await inspect(page, shared.bytes, ext, true, [28, 30]);
  await click('#revert');
  await ready();
  await page.locator('#queue .remove').first().click();
  await picks.nth(1).waitFor({ state: 'detached' });
  assert.equal(await picks.count(), 1);
  await ready();
  const remaining = await download(page, page.locator('#saveOne'));
  await inspect(page, remaining.bytes, ext, false);
  await click('#fmt-jpeg');
  await ready();
  const slider = page.locator('#qualityRange');
  const quality = Number(await slider.inputValue());
  await slider.press('ArrowLeft');
  await ready();
  assert.equal(await page.textContent('#qualityValue'), (quality - 1) + '%');
  await click('#mode [role=combobox]');
  await page.getByRole('option', { name: /指定寬度/ }).click();
  await page.locator('#width input').first().fill('20');
  await ready();
  const jpg = await download(page, page.locator('#saveOne'));
  assert.equal(jpg.name, '同名-edited.jpg');
  row.resized = await inspect(page, jpg.bytes, 'jpg', false, [20, 14]);
  await click('#clear');
  await click('#ok');
  await page.waitForFunction(() => document.querySelector('#kind').textContent === '範例圖片');
  await ready();
  await page.locator('input[type=file]').first().setInputFiles({ name: '損壞.png', mimeType: 'image/png', buffer: Buffer.from('bad') });
  await page.locator('#message').waitFor({ state: 'visible' });
  assert.match(await page.textContent('#details'), /損壞\.png/);
  await click('#ok');
  assert.equal(await page.textContent('#kind'), '範例圖片');
  assert.equal(row.overflow, 0);
  assert.equal(row.editedOverflow, 0);
  assert.equal(row.cls, 0);
  assert.deepEqual(row.external, []);
  assert.deepEqual(row.errors, []);
}

await mkdir(out, { recursive: true });
const temp = await mkdtemp(path.join(tmpdir(), 'image4agent-ui-'));
const rows = [];
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const modes = [['http', origin + '/']];
  if (!quick) modes.push(await offlineIndex(temp));
  for (const channel of ['chrome', 'msedge']) {
    const browser = await chromium.launch({ channel });
    try {
      for (const [engine, width, height] of viewports) {
        if (channel !== engine || (quick && ![390, 1440].includes(width))) continue;
        for (const [mode, url] of modes) {
          const row = { id: mode + '-' + width, channel, mode, width, height, requests: [], external: [], errors: [] };
          rows.push(row);
          const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width <= 1024,
            isMobile: width <= 1024, offline: mode !== 'http', acceptDownloads: true, serviceWorkers: 'block' });
          await ctx.route(/^https?:/, route => {
            const target = new URL(route.request().url());
            if (mode === 'http' && target.origin === origin) return route.continue();
            row.external.push(target.origin);
            return route.abort();
          });
          const page = await ctx.newPage();
          page.on('request', req => row.requests.push(new URL(req.url()).pathname.split('/').pop() || '/'));
          page.on('pageerror', err => row.errors.push(err.message));
          page.on('console', msg => { if (msg.type() === 'error') row.errors.push(msg.text()); });
          page.on('response', res => { if (res.status() >= 400) row.errors.push(res.status() + ' ' + res.url()); });
          try {
            await exercise(page, row, url);
            await rm(path.join(out, row.id + '-failure.png'), { force: true });
            console.log(row.id, 'PASS', 'CLS', row.cls, 'LCP', row.lcp, 'ready', row.ready);
          } catch (err) {
            row.failure = err.stack;
            console.error(row.id, row.errors, err.message);
            await page.screenshot({ path: path.join(out, row.id + '-failure.png'), fullPage: true }).catch(() => {});
          } finally {
            await ctx.close();
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
  await rm(temp, { recursive: true, force: true });
  await writeFile(path.join(out, quick ? 'quick.json' : 'report.json'), JSON.stringify(rows, null, 2) + '\n');
}
assert.equal(rows.filter(r => !r.failure).length, quick ? 2 : 8);
