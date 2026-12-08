// Installed-app tests on the production build: manifest and icons, offline play through the
// service worker, the iPhone layout, every touch button, every place, and the promo videos.
import { expect, test, devices, type Page, type BrowserContext, type CDPSession } from '@playwright/test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type G = any;
const ev = <T>(page: Page, fn: (g: G) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const ready = (page: Page) => page.waitForFunction(() => (window as unknown as { __game?: unknown }).__game, null, { timeout: 300_000 });
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  return errors;
}
const pngSize = (b: Buffer) => [b.readUInt32BE(16), b.readUInt32BE(20)];
type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

async function checkLayout(page: Page) {
    const vp = page.viewportSize()!;
    const boxes: [string, Box][] = [];
    for (const sel of ['.stick', '.minimap', '.hud-loc']) boxes.push([sel, (await page.locator(sel).boundingBox())!]);
    const btns = page.locator('.tbtns .tbtn');
    for (let i = 0; i < await btns.count(); i++) boxes.push([(await btns.nth(i).textContent())!, (await btns.nth(i).boundingBox())!]);
    for (const [name, b] of boxes) {
      expect(b, name).not.toBeNull();
      expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width && b.y + b.height <= vp.height, `${name} on screen`).toBe(true);
      if (name.length < 3 || /Fly/.test(name)) continue;
      expect(Math.min(b.width, b.height), `${name} big enough to tap`).toBeGreaterThanOrEqual(30);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      expect(overlap(boxes[i][1], boxes[j][1]), `${boxes[i][0]} overlaps ${boxes[j][0]}`).toBe(false);
    }
}

test.describe('install files', () => {
  test('manifest, icons, iOS tags and service worker are valid', async ({ request }) => {
    const m = await (await request.get('/manifest.webmanifest')).json();
    expect(m.name).toContain('Tirumala 2026');
    expect(m.short_name).toBe('Tirumala 2026');
    expect(['fullscreen', 'standalone']).toContain(m.display);
    expect(m.start_url).toBe('./');
    const sizes = new Set<string>();
    for (const icon of m.icons) {
      const r = await request.get('/' + icon.src.replace(/^\.\//, ''));
      expect(r.ok(), icon.src).toBe(true);
      const [w, h] = pngSize(await r.body());
      expect(`${w}x${h}`).toBe(icon.sizes);
      sizes.add(`${icon.sizes} ${icon.purpose ?? 'any'}`);
    }
    for (const s of ['192x192 any', '512x512 any', '192x192 maskable', '512x512 maskable']) expect(sizes).toContain(s);

    const html = await (await request.get('/')).text();
    for (const tag of ['rel="manifest"', 'rel="apple-touch-icon"', 'apple-mobile-web-app-capable', 'viewport-fit=cover', 'theme-color']) expect(html).toContain(tag);
    const touch = await request.get('/icons/apple-touch-icon.png');
    expect(pngSize(await touch.body())).toEqual([180, 180]);

    // Every file the service worker caches must exist, or the install fails on the phone.
    const sw = await (await request.get('/sw.js')).text();
    const list = (name: string) => JSON.parse(sw.match(new RegExp(`const ${name} = (\\[.*\\]);`))![1]) as string[];
    const files = [...list('SHELL'), ...list('REST')];
    expect(files.length).toBeGreaterThan(50);
    for (const f of files) expect((await request.get('/' + f.replace(/^\.\//, ''))).status(), f).toBe(200);
  });
});

test.describe('offline', () => {
  test('after the first visit the app plays with no network', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await page.goto('/?preset=Low');
    await ready(page);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 120_000 });
    // Wait until the whole game is cached (install finishes before the worker takes control).
    const cached = await page.evaluate(async () => { const ks = await caches.keys(); const c = await caches.open(ks[0]); return (await c.keys()).length; });
    expect(cached).toBeGreaterThan(50);
    await ctx.setOffline(true);
    const errors = watchErrors(page);
    await page.reload();
    await ready(page);
    await expect(page.locator('#loading')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('.hud-loc')).toContainText('Alipiri');
    await ev(page, (g) => g.run(30));
    await page.screenshot({ path: 'test-results/app-offline.png' });
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

const { defaultBrowserType: _a, ...iphone } = devices['iPhone 13 landscape'];
const { defaultBrowserType: _b, ...iphonePortrait } = devices['iPhone 13'];
void _a; void _b;

test.describe('iPhone (landscape)', () => {
  test.describe.configure({ mode: 'serial' });
  let ctx: BrowserContext, page: Page, cdp: CDPSession, errors: string[];
  const tapBtn = async (label: string) => { await page.locator('.tbtns .tbtn', { hasText: new RegExp(`^${label}$`) }).tap(); await ev(page, (g) => g.run(3)); };
  const touch = async (x: number, y: number, dx: number, dy: number, steps: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy, id: 1 }] });
    await page.evaluate((n) => (window as unknown as { __game: G }).__game.run(n), steps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const stickCentre = async () => { const s = (await page.locator('.stick').boundingBox())!; return [s.x + s.width / 2, s.y + s.height / 2]; };

  test.beforeAll(async ({ browser }) => {
    ctx = await browser.newContext(iphone);
    page = await ctx.newPage();
    errors = watchErrors(page);
    cdp = await ctx.newCDPSession(page);
  });
  test.afterAll(async () => { await ctx.close(); });

  test('loads, shows the Add to Home Screen hint while loading', async () => {
    await page.goto('/');
    await expect(page.locator('#install-hint')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('#install-hint')).toContainText('Add to Home Screen');
    await ready(page);
    await expect(page.locator('#loading')).toHaveCount(0, { timeout: 30_000 });
    await ev(page, (g) => { window.__fixedStep = true; g.run(5); });
    await expect(page.locator('.rotate-hint')).toBeHidden();
    await page.screenshot({ path: 'test-results/app-iphone.png' });
    expect(errors).toEqual([]);
  });

  test('controls fit on screen without overlapping', async () => { await checkLayout(page); });

  test('joystick walks, Run toggles running, dragging the view turns the camera', async () => {
    const [cx, cy] = await stickCentre();
    // A half push walks; the Run button (or a full push) runs. Measure the top speed reached.
    const walk = async (push: number) => {
      const p0 = await ev(page, (g) => ({ ...g.player.pos }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy - push, id: 1 }] });
      const v = await ev(page, (g) => { g.run(45); return g.player.speed; });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await ev(page, (g) => g.run(20));
      const p1 = await ev(page, (g) => ({ ...g.player.pos }));
      return { v, d: Math.hypot(p1.x - p0.x, p1.z - p0.z) };
    };
    const half = await walk(30);
    expect(half.d).toBeGreaterThan(0.3); // a gentle walk
    const full = await walk(70);
    expect(full.v).toBeGreaterThan(half.v * 1.3);
    await tapBtn('Run');
    await expect(page.locator('.tbtns .tbtn', { hasText: /^Run$/ })).toHaveClass(/active/);
    expect(await ev(page, (g) => g.input.down('ShiftLeft'))).toBe(true);
    const ran = await walk(30);
    expect(ran.v).toBeGreaterThan(half.v * 1.3);
    await tapBtn('Run');
    expect(await ev(page, (g) => g.input.down('ShiftLeft'))).toBe(false);
    const y0 = await ev(page, (g) => g.follow.yaw);
    await touch(300, 230, 120, 0, 5); // open 3D view, left of the buttons
    expect(Math.abs((await ev(page, (g) => g.follow.yaw)) - y0)).toBeGreaterThan(0.05);
  });

  test('Drone button and the fly up/down buttons', async () => {
    await tapBtn('Drone');
    expect(await ev(page, (g) => g.mode)).toBe('drone');
    const up = page.locator('.tlift .tbtn').first();
    const b = (await up.boundingBox())!;
    const h0 = await ev(page, (g) => g.camera.position.y);
    await touch(b.x + b.width / 2, b.y + b.height / 2, 0, 0, 60);
    expect((await ev(page, (g) => g.camera.position.y)) - h0).toBeGreaterThan(3);
    await tapBtn('Drone');
    expect(await ev(page, (g) => g.mode)).toBe('foot');
  });

  test('Map, Time, Quality and Credits buttons', async () => {
    await tapBtn('Map');
    await expect(page.locator('.map-full')).toBeVisible();
    await page.locator('.map-btns .tbtn', { hasText: 'Close' }).tap();
    await ev(page, (g) => g.run(2));
    await expect(page.locator('.map-full')).toBeHidden();

    const h0 = await ev(page, (g) => g.sky.hours);
    await tapBtn('Time');
    expect(((await ev(page, (g) => g.sky.hours)) - h0 + 24) % 24).toBeCloseTo(1.5, 1);

    const q0 = await page.evaluate(() => localStorage.getItem('tirumala2026.preset'));
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      await tapBtn('Quality');
      seen.add((await page.evaluate(() => localStorage.getItem('tirumala2026.preset')))!);
    }
    expect(seen.size).toBe(4); // Low, Medium, High, Ultra
    expect(await page.evaluate(() => localStorage.getItem('tirumala2026.preset'))).toBe(q0 ?? [...seen][3]);

    await tapBtn('Credits');
    await expect(page.locator('.credits')).toBeVisible();
    await expect(page.locator('.credits')).toContainText('CC');
    await page.locator('.credits .tbtn', { hasText: 'Close' }).tap();
    await ev(page, (g) => g.run(2));
    await expect(page.locator('.credits')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('Places: every place opens from the list', async () => {
    const n = await ev(page, (g) => g.PLACES.length);
    for (let i = 0; i < n; i++) {
      await tapBtn('Places');
      await expect(page.locator('.tplaces')).toBeVisible();
      const btn = page.locator('.tplaces .tbtn').nth(i);
      await btn.scrollIntoViewIfNeeded();
      await btn.tap();
      await ev(page, (g) => g.run(1));
      await expect(page.locator('.jump-fade')).toHaveClass(/on/); // hides the ground while it streams in
      await page.waitForFunction(() => { (window as unknown as { __game: G }).__game.run(2); return !document.querySelector('.jump-fade')!.classList.contains('on'); }, null, { timeout: 30_000, polling: 200 });
      // The fade gives up after 10 s (software rendering here is far slower than a phone); the ground must still finish.
      await page.waitForFunction(() => { const g = (window as unknown as { __game: G }).__game; g.run(1); return g.world.nearReady; }, null, { timeout: 120_000, polling: 300 });
      await ev(page, (g) => g.run(30));
      await expect(page.locator('.tplaces')).toBeHidden();
      await page.screenshot({ path: `test-results/app-iphone-place-${i + 1}.png` });
      if (await ev(page, (g) => g.mode) === 'car') await tapBtn('Car');
    }
    expect(errors).toEqual([]);
  });

  test('Car button: drive with the joystick, get out and back in', async () => {
    await tapBtn('Places');
    await page.locator('.tplaces .tbtn', { hasText: /Drive/ }).first().tap();
    await ev(page, (g) => g.run(10));
    expect(await ev(page, (g) => g.mode)).toBe('car');
    const [cx, cy] = await stickCentre();
    const c0 = await ev(page, (g) => ({ ...g.car.pos }));
    await touch(cx, cy, 0, -60, 90);
    const c1 = await ev(page, (g) => ({ ...g.car.pos }));
    expect(Math.hypot(c1.x - c0.x, c1.z - c0.z)).toBeGreaterThan(5);
    await page.screenshot({ path: 'test-results/app-iphone-driving.png' });
    await ev(page, (g) => g.run(90)); // coast to a stop
    await tapBtn('Car');
    expect(await ev(page, (g) => g.mode)).toBe('foot');
    await tapBtn('Car');
    expect(await ev(page, (g) => g.mode)).toBe('car');
    expect(errors).toEqual([]);
  });
});

test('iPhone (portrait): asks to turn the phone sideways', async ({ browser }) => {
  const ctx = await browser.newContext(iphonePortrait);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?preset=Low');
  await ready(page);
  await expect(page.locator('.rotate-hint')).toBeVisible();
  await checkLayout(page);
  await page.screenshot({ path: 'test-results/app-iphone-portrait.png' });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('.rotate-hint')).toBeHidden();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('desktop: no install hint, and all four promo videos play to the end', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = watchErrors(page);
  await page.goto('/?preset=Low');
  await ready(page);
  await expect(page.locator('#install-hint')).toBeHidden();
  for (const name of ['steps', 'drive', 'wildlife', 'temple']) {
    const total = await page.evaluate((v) => (window as unknown as { __game: G }).__game.playVideo(v), name);
    expect(total, name).toBeGreaterThan(25);
    const chunks = Math.ceil(total * 30 / 60);
    for (let i = 0; i < chunks; i++) await ev(page, (g) => g.run(60));
    await page.screenshot({ path: `test-results/app-video-${name}.png` });
  }
  expect(errors).toEqual([]);
  await page.close();
});
