// Smoke test: load the game, fly around for ~10 s, open/close the map, jump to landmarks,
// and fail on any console error or uncaught exception. Phases 2+ extend this
// (walk, enter a car, drone view) as those features land.
import { expect, test, type Page } from '@playwright/test';

type G = { world: { stats: { queue: number; chunks: number }; landmarks: { id: string; source: string }[] }; camera: { position: { x: number; y: number; z: number } }; map: { open: boolean } };
const game = (page: Page) => page.evaluate(() => {
  const g = (window as unknown as { __game: G }).__game;
  return { stats: g.world.stats, pos: { ...g.camera.position }, mapOpen: g.map.open, landmarks: g.world.landmarks.length, osm: g.world.landmarks.filter((l) => l.source === 'osm').length };
});

test('loads, flies, opens the map, with no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __game?: unknown }).__game, null, { timeout: 180_000 });
  await expect(page.locator('#loading')).toHaveCount(0, { timeout: 10_000 });

  const start = await game(page);
  expect(start.landmarks).toBeGreaterThan(20);
  expect(start.osm).toBeGreaterThan(15);
  expect(start.stats.chunks).toBeGreaterThan(0);

  // Fly forward and climb for ~10 s.
  await page.locator('canvas').first().hover();
  await page.keyboard.down('KeyW');
  await page.keyboard.down('Space');
  await page.waitForTimeout(5_000);
  await page.keyboard.up('Space');
  await page.keyboard.down('ShiftLeft');
  await page.waitForTimeout(5_000);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  const moved = await game(page);
  const dist = Math.hypot(moved.pos.x - start.pos.x, moved.pos.z - start.pos.z);
  expect(dist).toBeGreaterThan(50);

  // Map opens and closes.
  await page.keyboard.press('KeyM');
  await expect(page.locator('.map-full')).toBeVisible();
  await page.keyboard.press('KeyM');
  await expect(page.locator('.map-full')).toBeHidden();

  // Jump to Alipiri (key 4) and the temple (key 1).
  await page.keyboard.press('Digit4');
  await page.waitForTimeout(1_500);
  await page.keyboard.press('Digit1');
  await page.waitForTimeout(1_500);
  await expect(page.locator('.hud-loc')).toContainText('Venkatadri');

  expect(errors).toEqual([]);
});
