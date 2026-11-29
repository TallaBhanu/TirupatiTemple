// End-to-end feature tests. The game is stepped with a fixed timestep (window.__game.run), so
// results are deterministic and independent of how fast the test machine renders.
import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });
let page: Page;
const errors: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type G = any;
const ev = <T>(fn: (g: G) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const shot = (name: string) => page.screenshot({ path: `test-results/feature-${name}.png` });

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __game?: unknown }).__game, null, { timeout: 180_000 });
});

test('world: cropped map, landmarks, footpaths, statues, towers', async () => {
  const s = await ev((g) => ({
    bbox: g.world.hf.meta.bbox, landmarks: g.world.landmarks.length, osm: g.world.landmarks.filter((l: G) => l.source === 'osm').length,
    chains: g.chains.map((c: G) => [c.id, Math.round(c.length)]), steps: g.footpath.totalSteps,
    placed: g.shrines.placed.map((p: G) => p.id), booms: g.barriers.booms.map((b: G) => b.kind),
    statueModels: ['hanuman', 'garuda', 'ganesha', 'pilgrim', 'deer', 'monkey', 'car'].filter((n) => !g.ASSETS[n]),
  }));
  expect(s.bbox.south).toBeGreaterThan(13.6); // town south of Alipiri is not in the play area
  expect(s.osm).toBeGreaterThan(18);
  expect(s.chains.find((c: G) => c[0] === 'alipiri')[1]).toBeGreaterThan(5000);
  expect(s.steps).toBeGreaterThan(3000);
  for (const id of ['garuda-alipiri', 'hanuman-7th-mile', 'ganesha-alipiri', 'gali-gopuram', 'mahadwaram', 'ananda-nilayam', 'dhwaja', 'pushkarini-mandapam']) expect(s.placed).toContain(id);
  expect(s.booms).toContain('checkpoint');
  expect(s.booms).toContain('noVehicle');
  expect(s.statueModels).toEqual([]);
  await shot('start');
});

test('on foot: walk, run, animation, collisions', async () => {
  const r = await ev((g) => {
    const p0 = { ...g.player.pos };
    g.input.hold('KeyW', true); g.run(150); const walkClip = g.player.actor.current.getClip().name;
    const walked = Math.hypot(g.player.pos.x - p0.x, g.player.pos.z - p0.z);
    g.input.hold('ShiftLeft', true); g.run(60); const runClip = g.player.actor.current.getClip().name; const runSpeed = g.player.speed;
    g.input.hold('ShiftLeft', false); g.input.hold('KeyW', false); g.run(40);
    return { walked, walkClip, runClip, runSpeed, idleClip: g.player.actor.current.getClip().name };
  });
  expect(r.walked).toBeGreaterThan(5);
  expect(r.walkClip).toBe('walk_m');
  expect(r.runClip).toBe('run_m');
  expect(r.runSpeed).toBeGreaterThan(3.5);
  expect(r.idleClip).toBe('idle_m');
});

test('Alipiri footpath: climbing real steps under the roof', async () => {
  const r = await ev((g) => {
    g.PLACES[0].go(); g.run(10);
    const y0 = g.player.pos.y;
    g.input.hold('KeyW', true);
    for (let i = 0; i < 30; i++) { // steer along the path while climbing
      const c = g.chains.find((k: G) => k.id === 'alipiri');
      let bi = 0, bd = 1e9; for (let j = 0; j < c.x.length; j++) { const d = Math.hypot(c.x[j] - g.player.pos.x, c.z[j] - g.player.pos.z); if (d < bd) { bd = d; bi = j; } }
      const k = Math.min(c.x.length - 1, bi + 6);
      g.follow.yaw = Math.atan2(-(c.x[k] - g.player.pos.x), -(c.z[k] - g.player.pos.z));
      g.run(30);
    }
    g.input.hold('KeyW', false);
    return { climbed: g.player.stepsClimbed, rise: g.player.pos.y - y0, onSteps: g.footpath.stairHeight(g.player.pos.x, g.player.pos.z) !== null, roof: g.footpath.roofHeight(g.player.pos.x, g.player.pos.z) !== null, camUnderRoof: g.camera.position.y < (g.footpath.roofHeight(g.player.pos.x, g.player.pos.z) ?? 1e9) };
  });
  expect(r.climbed).toBeGreaterThan(20);
  expect(r.rise).toBeGreaterThan(3);
  expect(r.onSteps).toBe(true);
  expect(r.roof).toBe(true);
  expect(r.camUnderRoof).toBe(true);
  await shot('footpath');
});

test('wildlife: chital graze and bolt when approached; macaques on the walls', async () => {
  const r = await ev((g) => {
    const h = g.wildlife.herds[5];
    g.toFoot(h.cx + 30, h.cz + 30, 0); g.run(60);
    const before = h.deer.map((d: G) => d.state);
    g.toFoot(h.deer[0].x + 3, h.deer[0].z + 3, 0); g.run(45);
    const after = h.deer.map((d: G) => d.state);
    return { deer: g.wildlife.deerCount, monkeys: g.wildlife.monkeys.length, before, after, anyRun: h.deer.some((d: G) => d.a.current?.getClip().name === 'run') };
  });
  expect(r.deer).toBeGreaterThan(40);
  expect(r.monkeys).toBeGreaterThan(20);
  expect(r.before).not.toContain('flee');
  expect(r.after).toContain('flee');
  expect(r.anyRun).toBe(true);
});

test('car: get in, security check at Alipiri, boom lifts, drive up the ghat road', async () => {
  const r = await ev((g) => {
    g.PLACES[0].go(); g.run(5);
    g.car.place(g.player.pos.x + 2, g.player.pos.z + 1, g.car.yaw); g.run(2);
    g.input.press('KeyF'); g.run(2);
    const entered = g.mode;
    g.PLACES[4].go(); g.run(5);
    const drv = new g.Driver(g.upRoute); const boom = g.barriers.booms.find((b: G) => b.kind === 'checkpoint');
    let sawCheck = false, sawDone = false, stoppedAt = 0;
    const drive = (n: number, stopAt: number | null) => { drv.stopAt = stopAt; for (let i = 0; i < n; i++) { const d = drv.inputs(g.car); g.input.axisY = d.throttle - d.brake; g.input.axisX = d.steer; g.step(1 / 30, false); const p = document.querySelector('.hud-prompt')!.textContent || ''; if (/Security check…/.test(p)) sawCheck = true; if (/complete/.test(p)) sawDone = true; } };
    drive(330, null); // no stopAt: it must stop at the closed boom by itself (collision)
    stoppedAt = Math.hypot(g.car.pos.x - boom.x, g.car.pos.z - boom.z);
    const openBefore = boom.open;
    drive(150, g.gateD - 7);
    const openAfter = boom.open;
    drive(1500, null);
    g.input.axisX = g.input.axisY = 0;
    return { entered, stoppedAt, openBefore, openAfter, sawCheck, sawDone, progress: drv.progress, kmh: g.car.kmh, onRoad: g.car.onRoad() };
  });
  expect(r.entered).toBe('car');
  expect(r.stoppedAt).toBeLessThan(6);   // the closed boom stopped the car
  expect(r.openBefore).toBeLessThan(0.1);
  expect(r.sawCheck).toBe(true);
  expect(r.sawDone).toBe(true);
  expect(r.openAfter).toBeGreaterThan(0.8);
  expect(r.progress).toBeGreaterThan(400);
  expect(r.onRoad).toBe(true);
  await shot('ghat-road');
});

test('car: stopped at the temple no-vehicle zone and kept off the footpath', async () => {
  const r = await ev((g) => {
    const z = g.barriers.zones[0];
    // On a road entering the zone, 30 m outside its boom barrier, heading in.
    const b = g.barriers.booms.find((q: G) => q.kind === 'noVehicle');
    const inward = Math.hypot(b.x + b.dirX * 10 - z.x, b.z + b.dirZ * 10 - z.z) < Math.hypot(b.x - z.x, b.z - z.z) ? 1 : -1;
    const dx = b.dirX * inward, dz = b.dirZ * inward;
    g.car.place(b.x - dx * 30, b.z - dz * 30, Math.atan2(-dx, -dz)); g.setMode('car'); g.run(2);
    g.input.hold('KeyW', true);
    let msg = '';
    for (let i = 0; i < 240; i++) { g.step(1 / 30, false); const p = document.querySelector('.hud-prompt')!.textContent || ''; if (p) msg = p; }
    g.input.hold('KeyW', false);
    const inside = Math.hypot(g.car.pos.x - z.x, g.car.pos.z - z.z) < z.r - 3;
    const c = g.chains.find((k: G) => k.id === 'alipiri');
    const i = Math.floor(c.x.length * 0.4);
    const blockedOnPath = g.barriers.vehicleBlocked(c.x[i], c.z[i]);
    g.exitCar(); g.run(2);
    return { inside, msg, blockedOnPath, mode: g.mode, boomOpen: b.open };
  });
  expect(r.inside).toBe(false);
  expect(r.boomOpen).toBeLessThan(0.1);
  expect(r.msg).toMatch(/Vehicles not allowed/);
  expect(r.blockedOnPath).toMatch(/footpath/);
  expect(r.mode).toBe('foot');
  await shot('temple-barrier');
});

test('drone camera, map, time of day, graphics presets', async () => {
  await ev((g) => { g.input.press('KeyV'); g.run(2); });
  expect(await ev((g) => g.mode)).toBe('drone');
  await ev((g) => { g.input.press('KeyV'); g.run(2); });
  expect(await ev((g) => g.mode)).not.toBe('drone');
  await ev((g) => { g.input.press('KeyM'); g.run(2); });
  await expect(page.locator('.map-full')).toBeVisible();
  await ev((g) => { g.input.press('KeyM'); g.run(2); });
  await expect(page.locator('.map-full')).toBeHidden();
  const t = await ev((g) => { const t0 = g.sky.hours; g.input.press('KeyT'); g.run(2); return g.sky.hours - t0; });
  expect(t).toBeCloseTo(1.5, 1);
});

test('every place in the Places menu loads without errors', async () => {
  const n = await ev((g) => g.PLACES.length);
  for (let i = 0; i < n; i++) {
    await ev((g) => { g.input.hold('KeyW', false); g.setMode('foot'); });
    await page.evaluate((k) => { const g = (window as unknown as { __game: G }).__game; g.PLACES[k].go(); g.run(45); }, i);
    await shot(`place-${i + 1}`);
  }
  expect(errors).toEqual([]);
});
