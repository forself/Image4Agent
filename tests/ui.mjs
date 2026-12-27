import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import JSZip from 'jszip';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, process.env.CHROMIUM_SHELL ? 'output/playwright/independent' : 'output/playwright');
// --url tests only the specified HTTPS release. No files are uploaded.
// --sri-local rehearses the deployment-only markup and CSP on loopback.
const { values: { quick, url: requested, 'sri-local': rehearsal } } = parseArgs({
  options: { quick: { type: 'boolean' }, url: { type: 'string' }, 'sri-local': { type: 'boolean' } },
});
const live = requested === undefined ? null : new URL(requested);
if (live) {
  assert(!rehearsal, 'Choose either --url or --sri-local');
  assert.equal(live.protocol, 'https:');
  assert(!live.username && !live.password && !live.search && !live.hash);
  assert(live.pathname.endsWith('/') || live.pathname.endsWith('/index.html'), 'Use a directory ending in / or an index.html URL');
}
const digest = data => createHash('sha256').update(data).digest('hex');
const files = ['index.html', 'assets/studio.js', 'assets/studio.css'];
const expectedFiles = Object.fromEntries(await Promise.all(files.map(async file =>
  [file, await readFile(path.join(root, file))])));
// Only the deployed HTML carries SRI. file:// must also work when the browser
// gives adjacent local files distinct opaque origins.
const integrity = 'sha256-' + createHash('sha256').update(expectedFiles['assets/studio.js']).digest('base64');
const ocrIntegrity = 'sha256-' + createHash('sha256').update(await readFile(path.join(root,'vision/ocr-accelerator.js'))).digest('base64');
const acceleratorIntegrity = 'sha256-' + createHash('sha256').update(await readFile(path.join(root,'vision/accelerator.js'))).digest('base64');
if (live || rehearsal) {
  const html = expectedFiles['index.html'].toString('utf8');
  assert.equal(html.match(/<script defer/g)?.length, 1, 'Missing or ambiguous script declaration');
  expectedFiles['index.html'] = html.replace('<script defer', '<script integrity="' + integrity + '" defer');
}
const expectedHashes = Object.fromEntries(files.map(file => [file, digest(expectedFiles[file])]));

// Guard navigation and the entire editing session. No extra resource (even a
// same-origin script) may be fetched. Ignore search strings in diagnostics.
async function guard(ctx, page, row, url) {
  const expected = new Map(files.map(file => [file === 'index.html' ? url : new URL(file, url).href, file]));
  const pending = [];
  const offline = url.startsWith('file:');
  row.blocked = [];
  row.sha256 = {};
  await ctx.route(/^https?:/, route => {
    const req = route.request();
    if (!offline && req.method() === 'GET' && !req.redirectedFrom() && expected.has(req.url())) {
      return route.continue();
    }
    const u = new URL(req.url());
    row.blocked.push({ method: req.method(), type: req.resourceType(), origin: u.origin,
      path: u.pathname.slice(0, 120), hasQuery: !!u.search });
    if (u.origin !== new URL(url).origin) row.external.push(u.origin);
    return route.abort();
  });
  page.on('request', req => row.requests.push(new URL(req.url()).pathname.split('/').pop() || '/'));
  page.on('response', res => {
    const file = expected.get(res.url());
    if ((live || rehearsal) && file === 'index.html') row.csp = res.headers()['content-security-policy'] || '';
    if (res.status() >= 400) row.errors.push(res.status() + ' ' + res.url());
    if (file) pending.push(res.body().then(bytes => { row.sha256[file] = digest(bytes); })
      .catch(err => row.errors.push('Cannot verify ' + file + ': ' + err.message)));
  });
  return async () => {
    await Promise.all(pending);
    if (live || rehearsal) {
      const directives = row.csp.split(';').map(d => d.trim().split(/\s+/));
      const sources = directives.filter(([key]) => key === 'script-src' || key === 'script-src-elem');
      assert(sources.some(([key]) => key === 'script-src'), 'Missing script-src response policy');
      for (const [key, ...values] of sources) assert.deepEqual(values, ["'" + integrity + "'", "'" + acceleratorIntegrity + "'", "'" + ocrIntegrity + "'", "'wasm-unsafe-eval'"], key);
      assert.deepEqual(directives.find(([key])=>key==='worker-src'),['worker-src','blob:']);
      assert.deepEqual(directives.find(([key])=>key==='connect-src'),['connect-src',"'none'"]);
      assert.equal(await page.locator('script[src="./assets/studio.js"]').getAttribute('integrity'), integrity);
    }
    assert.deepEqual(row.sha256, expectedHashes, 'Entry page, JavaScript or stylesheet differs from this build');
    assert(!row.requests.includes('accelerator.js'),'Non-AI tasks must not load the accelerator');
    assert.deepEqual(row.blocked, [], 'Unexpected requests were blocked');
    assert.deepEqual(row.external, []);
    assert.deepEqual(row.errors, []);
  };
}
const localRoot = rehearsal ? path.join(root, 'dist/web') : root;
const localPolicy = rehearsal ? JSON.parse(await readFile(path.join(root, 'dist/web.json'), 'utf8')).csp : null;
const viewports = [
  ['chrome', 1440, 900], ['msedge', 1024, 768],
  ['chrome', 768, 1024], ['msedge', 390, 844],
];
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', woff2: 'font/woff2', txt: 'text/plain' };
const server = createServer(async (req, res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1);
  try {
    if (!/^(assets\/)?[\w.-]+\.\w+$/.test(file)) throw Error();
    const body = await readFile(path.join(localRoot, file));
    if (rehearsal && file === 'index.html') res.setHeader('Content-Security-Policy', localPolicy);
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

async function inspect(page, bytes, ext, turns, dimensions = turns ? [60, 60] : [40, 28]) {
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
  // Red on the left, cyan on the right. Probe three corners after decoding
  // the actual download to distinguish all four orientations.
  const expected = [[true, false, true], [true, true, false], [false, true, false], [false, false, true]];
  assert.deepEqual(info, [...dimensions, ...expected[Number(turns)]]);
  return info.slice(0, 2);
}

async function exercise(page, row, url) {
  page.setDefaultTimeout(10000);
  const ready = () => page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  const shot = name => page.screenshot({ path: path.join(out, row.id + '-' + name + '.png'), fullPage: true });
  const click = selector => row.width <= 1024 ? page.locator(selector).tap() : page.locator(selector).click();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.addInitScript(observeStartup);
  await page.goto(url, { timeout: 45000 });
  assert.equal(page.url(), url);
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
  assert.equal(row.online, /^https?:/.test(url));
  assert(row.lcp > 0 && row.ready > 0 && row.fcp > 0);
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
  const checkExport = async (name, format, expected, turns = 0) => {
    await ready();
    const file = await download(page, page.locator('#saveOne'));
    assert.equal(file.name, '同名-edited.' + format);
    const size = await inspect(page, file.bytes, format, turns, expected);
    assert.deepEqual(await page.locator('#preview').evaluate(c => [c.width, c.height]), size);
    row.exports.push({ name, format, size, bytes: file.bytes.length });
    return file.bytes;
  };
  row.exports = [];
  await click('#fmt-' + ext);
  await ready();
  await click('#rotate');
  await ready();
  await click('#crop');
  for (const [preset, expected] of [[2, [60, 45]], [3, [60, 34]], [4, [60, 80]]]) {
    await click('#ratio' + preset);
    assert.deepEqual(await page.locator('#pixels input').evaluateAll(fields => fields.slice(2).map(f => Number(f.value))), expected);
  }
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
  const other = ext === 'png' ? 'webp' : 'png';
  await click('#fmt-' + other);
  const converted = await checkExport('convert', other, [40, 28]);
  for (let turns = 1; turns <= 4; turns++) {
    await click('#rotate');
    await checkExport('rotate' + turns * 90, other, turns % 2 ? [28, 40] : [40, 28], turns % 4);
  }
  await click('#fmt-jpeg');
  await ready();
  const slider = page.locator('#qualityRange');
  const quality = Number(await slider.inputValue());
  await slider.press('ArrowLeft');
  await ready();
  assert.equal(await page.textContent('#qualityValue'), (quality - 1) + '%');
  const medium = await checkExport('quality84', 'jpg', [40, 28]);
  await slider.press('End');
  const high = await checkExport('quality100', 'jpg', [40, 28]);
  assert(!medium.equals(high), 'JPEG quality must affect encoded data');
  const resize = async (name, w, h) => {
    await click('#mode [role=combobox]');
    await page.getByRole('option', { name }).click();
    if (w) await page.locator('#width input').fill(String(w));
    if (h) await page.locator('#height input').fill(String(h));
  };
  await resize(/指定寬度/, 20);
  const jpg = await checkExport('width', 'jpg', [20, 14]);
  row.resized = row.exports.at(-1).size;
  await resize(/指定高度/, null, 21);
  await checkExport('height', 'jpg', [30, 21]);
  await resize(/限制最大寬高/, 28, 16);
  await checkExport('fit', 'jpg', [23, 16]);
  await page.locator('#width input').fill('80');
  await page.locator('#height input').fill('80');
  await checkExport('upscaleOff', 'jpg', [40, 28]);
  await click('#upscale label');
  await checkExport('upscaleOn', 'jpg', [80, 56]);
  await resize(/指定寬高/, 28, 16);
  await checkExport('exact', 'jpg', [28, 16]);
  await click('#resetSettings');
  await checkExport('reset', 'jpg', [40, 28]);
  assert.equal(await slider.inputValue(), '85');
  assert.equal(await page.locator('#upscale input').isChecked(), false);
  // Re-import the JPEG and WebP encoded in this run.
  const webp = ext === 'webp' ? remaining.bytes : converted;
  await page.locator('input[type=file]').first().setInputFiles([
    { name: '第二張.jpg', mimeType: 'image/jpeg', buffer: jpg },
    { name: '第三張.webp', mimeType: 'image/webp', buffer: webp },
  ]);
  await picks.nth(2).waitFor({ state: 'visible' });
  await ready();
  assert.deepEqual(await page.locator('#preview').evaluate(c => [c.width, c.height]), [20, 14]);
  await picks.nth(2).click();
  await ready();
  assert.deepEqual(await page.locator('#preview').evaluate(c => [c.width, c.height]), [40, 28]);
  row.inputs = ['png', 'jpg', 'webp'];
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
const temp = (live || quick || rehearsal) ? null : await mkdtemp(path.join(tmpdir(), 'image4agent-ui-'));
const rows = [];
const modes = [];
try {
  if (live) modes.push(['online', live.href]);
  else {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    modes.push([rehearsal ? 'sri' : 'http', 'http://127.0.0.1:' + server.address().port + '/']);
    if (temp) modes.push(await offlineIndex(temp));
  }
  for (const channel of ['chrome', 'msedge']) {
    const browser = await chromium.launch(process.env.CHROMIUM_SHELL ? {executablePath: process.env.CHROMIUM_SHELL} : { channel });
    try {
      for (const [engine, width, height] of viewports) {
        if (channel !== engine || (quick && ![390, 1440].includes(width))) continue;
        for (const [mode, url] of modes) {
          const row = { id: mode + '-' + width, channel, mode, width, height, requests: [], external: [], errors: [] };
          if (live) row.url = url;
          if (process.env.CHROMIUM_SHELL) row.channel = 'Chromium Headless Shell ' + browser.version();
          rows.push(row);
          const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width <= 1024,
            isMobile: width <= 1024, offline: url.startsWith('file:'), acceptDownloads: true, serviceWorkers: 'block' });
          const page = await ctx.newPage();
          const verifySession = await guard(ctx, page, row, url);
          page.on('pageerror', err => row.errors.push(err.message));
          page.on('console', msg => { if (msg.type() === 'error') row.errors.push(msg.text()); });
          try {
            await exercise(page, row, url);
            await verifySession();
            await rm(path.join(out, row.id + '-failure.png'), { force: true });
            console.log(row.id, 'PASS', 'CLS', row.cls, 'LCP', row.lcp, 'ready', row.ready);
          } catch (err) {
            row.failure = err.stack;
            console.error(row.id, row.errors, row.blocked, err.message);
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
  if (server.listening) server.close();
  if (temp) await rm(temp, { recursive: true, force: true });
  const prefix = live ? 'online' : rehearsal ? 'sri' : '';
  const report = [prefix, quick ? 'quick' : ''].filter(Boolean).join('-') || 'report';
  await writeFile(path.join(out, report + '.json'), JSON.stringify(rows, null, 2) + '\n');
}
assert.equal(rows.filter(r => !r.failure).length, (quick ? 2 : viewports.length) * modes.length);
