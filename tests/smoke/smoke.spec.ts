// Smoke tests: the game loads with no console errors on a desktop and on an emulated iPad,
// and the touch controls (joystick, look, buttons) drive the game.
import { expect, test, devices } from '@playwright/test';

test('desktop: loads with no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __game?: unknown }).__game, null, { timeout: 180_000 });
  await expect(page.locator('#loading')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('.hud-loc')).toContainText('Alipiri');
  await page.keyboard.press('KeyM');
  await expect(page.locator('.map-full')).toBeVisible();
  await page.keyboard.press('KeyM');
  expect(errors).toEqual([]);
});

test.describe('iPad', () => {
  const { defaultBrowserType: _d, ...ipad } = devices['iPad Pro 11 landscape'];
  void _d;
  test.use(ipad);
  test('touch: joystick walks the pilgrim, buttons work', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto('/');
    await page.waitForFunction(() => (window as unknown as { __game?: unknown }).__game, null, { timeout: 180_000 });
    await page.evaluate(() => { (window as unknown as { __fixedStep: boolean }).__fixedStep = true; });
    const s = (await page.locator('.stick').boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const cx = s.x + s.width / 2, cy = s.y + s.height / 2;
    const p0 = await page.evaluate(() => ({ ...(window as unknown as { __game: { player: { pos: object } } }).__game.player.pos }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy - 45, id: 1 }] });
    await page.evaluate(() => (window as unknown as { __game: { run: (n: number) => void } }).__game.run(120));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const p1 = await page.evaluate(() => ({ ...(window as unknown as { __game: { player: { pos: object } } }).__game.player.pos })) as { x: number; z: number };
    expect(Math.hypot(p1.x - (p0 as { x: number }).x, p1.z - (p0 as { z: number }).z)).toBeGreaterThan(2);
    await page.locator('.tmenu .tbtn', { hasText: 'Map' }).tap();
    await page.evaluate(() => (window as unknown as { __game: { run: (n: number) => void } }).__game.run(2));
    await expect(page.locator('.map-full')).toBeVisible();
    await page.locator('.map-btns .tbtn', { hasText: 'Close' }).tap();
    await page.evaluate(() => (window as unknown as { __game: { run: (n: number) => void } }).__game.run(2));
    await expect(page.locator('.map-full')).toBeHidden();
    await page.locator('.tmenu .tbtn', { hasText: 'Places' }).tap();
    await page.locator('.tplaces .tbtn').nth(4).tap(); // "Drive: Alipiri ghat road"
    await page.evaluate(() => (window as unknown as { __game: { run: (n: number) => void } }).__game.run(5));
    expect(await page.evaluate(() => (window as unknown as { __game: { mode: string } }).__game.mode)).toBe('car');
    await page.screenshot({ path: 'test-results/ipad-car.png' });
    expect(errors).toEqual([]);
  });
});
