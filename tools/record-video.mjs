#!/usr/bin/env node
// Renders a promo video's frames offline: loads the game in headless Chromium, plays a scripted
// video (src/camera/shots.ts) with a fixed timestep and saves every frame as a JPEG.
// usage: node tools/record-video.mjs <video> <outDir> [--fps 24] [--size 720x1280] [--from N] [--to M] [--url http://localhost:5173/]
// Frames are deterministic, so several recorders can split one video with --from/--to.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('@playwright/test')); }

const [name, outDir, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
const fps = +opt('fps', 24);
const [W, H] = opt('size', '720x1280').split('x').map(Number);
const url = opt('url', 'http://localhost:5173/');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`${url}?capture&preset=Video`);
await page.waitForFunction(() => window.__game, null, { timeout: 300000 });
await page.evaluate(() => { document.getElementById('ui').style.display = 'none'; window.__fixedStep = true; });
const total = await page.evaluate((n) => window.__game.playVideo(n), name);
const frames = Math.round(total * fps);
const from = +opt('from', 0), to = Math.min(frames, +opt('to', frames));
const every = +opt('every', 1); // preview: render only every Nth frame
console.log(`${name}: ${total.toFixed(1)} s, ${frames} frames; rendering ${from}..${to - 1}`);
// Fast-forward the simulation to the first frame (no rendering).
await page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) window.__game.step(dt, false); }, [from, 1 / fps]);
await page.evaluate(() => window.__game.primeNow());
const t0 = Date.now();
for (let i = from; i < to; i++) {
  const changed = await page.evaluate((dt) => { const g = window.__game; const s0 = g.shotIndex; g.step(dt, false); return g.shotIndex !== s0; }, 1 / fps);
  if (changed) await page.evaluate(() => window.__game.primeNow());
  if ((i - from) % every) continue;
  const data = await page.evaluate(() => { window.__game.renderFrame(); return document.querySelector('#app canvas').toDataURL('image/jpeg', 0.93); });
  fs.writeFileSync(path.join(outDir, `f${String(i).padStart(5, '0')}.jpg`), Buffer.from(data.split(',')[1], 'base64'));
  if ((i - from) % 24 === 0) {
    const per = (Date.now() - t0) / (i - from + 1);
    console.log(`${name} frame ${i}/${to} · ${(per / 1000).toFixed(1)} s/frame · ETA ${(((to - i) * per) / 60000).toFixed(0)} min`);
  }
}
await browser.close();
console.log('done', name, from, to);
