// Tirumala 2026 — entry point. You arrive at Alipiri as a pilgrim: climb the Alipiri steps on
// foot, or drive the ghat road to Tirumala. Real terrain + OSM map, statues, wildlife,
// barriers, a drone camera, map and touch controls.

import * as THREE from 'three';
import './style.css';
import { Input } from './core/input';
import { PRESETS, CYCLE, loadPresetName, savePresetName, type PresetName } from './core/settings';
import { loadAssets, ASSETS } from './core/assets';
import { World } from './world/world';
import { SkySystem } from './world/sky';
import { timeUniform } from './world/materials';
import { Collision } from './world/collision';
import { Footpath } from './world/footpath';
import { Shrines, buildChains, along, type PathChain } from './world/shrines';
import { Barriers } from './world/barriers';
import { Ghat } from './world/ghat';
import { TempleSurroundings } from './world/temple';
import { templeZone } from './world/terrain';
import { Scenery } from './world/scenery';
import { Wildlife } from './npc/animals';
import { Pilgrims } from './npc/pilgrims';
import { Player } from './player/player';
import { Car } from './vehicles/car';
import { buildRoute, routeDistance, routePoint, Driver } from './vehicles/autopilot';
import { FollowCamera } from './camera/follow';
import { FreeFlyCamera } from './camera/freefly';
import { Hud } from './ui/hud';
import { Labels } from './ui/labels';
import { MapView } from './ui/mapview';
import { TouchControls, isTouchDevice } from './ui/touch';
import { Post } from './core/post';
import { Director } from './camera/director';
import { Credits } from './ui/credits';
import { VIDEOS, type VideoCtx } from './camera/shots';

declare global { interface Window { __game?: Record<string, unknown>; __fixedStep?: boolean } }

const loading = document.getElementById('loading')!;
const loadMsg = document.getElementById('loading-msg')!;
const ui = document.getElementById('ui')!;
const setMsg = (m: string) => { loadMsg.textContent = m; };

const params = new URLSearchParams(location.search);

// Installable app (PWA): offline cache when served from our own site (not inside the claude.ai viewer).
const hosted = /claude\.ai|claudeusercontent|frame\.localhost/.test(location.hostname) || location.pathname.includes('/_f/');
if (import.meta.env.PROD && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !hosted && !params.has('capture')) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('[pwa] service worker not registered', e)));
}
{
  // iPhone/iPad Safari: explain how to install (Safari has no install prompt).
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as unknown as { standalone?: boolean }).standalone;
  const hint = document.getElementById('install-hint');
  if (hint && ios && !standalone && !hosted) { hint.hidden = false; hint.textContent = 'Install as an app: tap Share, then “Add to Home Screen”.'; }
  if (standalone) document.documentElement.classList.add('is-app');
}
const touch = isTouchDevice();
if (touch) document.documentElement.classList.add('is-touch');
const maxDpr = touch ? 1.25 : 2;
let presetName: PresetName = (params.get('preset') as PresetName) || loadPresetName();
let preset = PRESETS[presetName] ?? PRESETS.Medium;

const renderer = new THREE.WebGLRenderer({ antialias: preset.antialias, logarithmicDepthBuffer: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('capture') });
renderer.setPixelRatio(Math.min(devicePixelRatio, maxDpr) * preset.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = params.get('preset') === 'Video' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
document.getElementById('app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 60000);
const sky = new SkySystem(renderer, scene);
sky.hours = +(params.get('time') ?? 7.6);
sky.setShadows(preset.shadowMap, preset.shadowExtent);
const input = new Input(renderer.domElement);
const world = new World(preset);
scene.add(world.group);
const post = new Post(renderer, scene, camera, preset);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.setSize(innerWidth, innerHeight);
});

type Mode = 'foot' | 'car' | 'drone';

async function start() {
  const assetsP = loadAssets(['pilgrim', 'man', 'woman', 'deer', 'monkey', 'car', 'hanuman', 'garuda', 'ganesha'], (f) => setMsg(`Loading people, animals and statues… ${Math.round(f * 100)}%`));
  await world.load(setMsg);
  setMsg('Loading people, animals and statues…');
  await assetsP;

  const col = new Collision();
  setMsg('Building the Alipiri steps…');
  const chains: PathChain[] = buildChains(world.roads);
  const footpath = new Footpath(world.roads, { roof: true, quality: 1, coveredWays: new Set(chains.filter((c) => c.covered).flatMap((c) => [...c.wayIds])) });
  scene.add(footpath.group);
  const shrines = new Shrines(world.hf.meta.origin, world.pois, world.hf, world.roads, col, chains, (x, z) => world.waters.bodyAt(x, z)?.level ?? null);
  scene.add(shrines.group);
  // Hand-built landmarks replace the OSM boxes drawn on the same spot (e.g. the statue's base).
  world.removeBuildingsNear(shrines.placed.filter((p) => p.kind !== 'vimana').map((p) => ({ x: p.x, z: p.z, r: p.kind === 'gopuram' ? 10 : 6 })));
  // Footprints that span a carriageway are canopies (toll plaza, arches): raise them, no collision.
  world.raiseCanopiesOverRoads();
  // Collision world: building footprints (the temple compound included: no entering the sanctum).
  for (const b of world.buildings) if (!b.canopy) col.addPolygon(b.pts, b.name ?? 'building');
  // The up ghat road as one route from the Alipiri Garuda circle to Tirumala.
  const garuda = shrines.placed.find((q) => q.id === 'garuda-alipiri');
  const upRoute = buildRoute(world.roads, /Second Ghat Road/i, garuda?.x ?? 6350, garuda?.z ?? 4000);
  // The checkpoint stands a little way up the up road (TODO-VERIFY exact spot), across both lanes.
  const barriers = new Barriers(world.hf.meta.origin, world.pois, world.hf, world.roads, col, chains, (x, z) => {
    if (!upRoute) return null;
    const p = routePoint(upRoute, Math.max(routeDistance(upRoute, x, z), 60));
    return { x: p.x, z: p.z, dirX: p.tx, dirZ: p.tz };
  });
  scene.add(barriers.group);
  const templeArea = new TempleSurroundings(world.hf, world.waters);
  scene.add(templeArea.group);
  { const zn = barriers.zones[0]; if (zn) templeZone.value.set(zn.x, zn.z, zn.r - 15); }
  const ghat = new Ghat(world.hf, world.roads, col);
  scene.add(ghat.group);
  setMsg('Planting the forest…');
  const scenery = new Scenery(world, preset);
  await scenery.load();
  scene.add(scenery.group);
  const wildlife = new Wildlife(world.hf, world.roads, world.waters, chains, { herds: 22, monkeys: 26 });
  scene.add(wildlife.group);
  const pilgrims = new Pilgrims(world.hf, chains, col, { count: preset.treeDensity > 150 ? 46 : 24 });
  scene.add(pilgrims.group);

  const player = new Player(world.hf, col, world.waters);
  player.stairs = (x, z) => footpath.stairHeight(x, z);
  player.surface = (x, z) => world.roads.surfaceHeight(x, z);
  scene.add(player.group);
  const car = new Car(world.hf, col, world.roads, (x, z) => barriers.vehicleBlocked(x, z));
  scene.add(car.group);

  const follow = new FollowCamera(camera, world.hf);
  follow.ground = (x, z) => footpath.stairHeight(x, z) ?? world.hf.height(x, z);
  follow.ceiling = (x, z) => (mode === 'foot' ? footpath.roofHeight(x, z) : null);
  const fly = new FreeFlyCamera(camera, input, world.hf);
  const hud = new Hud(ui, world);
  const labels = new Labels(ui, world.hills, [...world.landmarks], (x, z) => world.hf.height(x, z));
  const map = new MapView(world, ui);
  const director = new Director(camera, world.hf);
  const credits = new Credits(ui);
  // After a jump to a place, fade until the ground there has streamed in (no holes on slow phones).
  const jumpFade = (() => {
    const el = document.createElement('div');
    el.className = 'jump-fade'; el.textContent = 'Loading…'; ui.appendChild(el);
    let t0 = -1;
    return {
      start() { t0 = performance.now(); el.classList.add('on'); },
      update(ready: boolean) {
        if (t0 < 0) return;
        const t = performance.now() - t0;
        if ((ready && t > 350) || t > 10000) { t0 = -1; el.classList.remove('on'); }
      },
    };
  })();

  // --- Places (start points) --------------------------------------------------------------
  const alipiri = chains.find((c) => c.id === 'alipiri');
  const lm = (id: string) => world.landmarks.find((l) => l.id === id);
  const checkpoint = barriers.booms.find((b) => b.kind === 'checkpoint');
  const startOnPath = (f: number, back = 0) => {
    if (!alipiri) return { x: 0, z: 0, yaw: 0 };
    const a = along(alipiri, f);
    return { x: a.x - a.tx * back, z: a.z - a.tz * back, yaw: Math.atan2(-a.tx, -a.tz) };
  };
  const gateD = upRoute && checkpoint ? routeDistance(upRoute, checkpoint.x, checkpoint.z) : 0;
  const carAt = (d: number) => {
    if (!upRoute) return { x: 0, z: 0, yaw: 0 };
    const p = routePoint(upRoute, d);
    return { x: p.x + p.tz * 0.9, z: p.z - p.tx * 0.9, yaw: Math.atan2(-p.tx, -p.tz) }; // left lane (India)
  };
  // Parked on the up ghat road ~70 m before the Alipiri checkpoint, facing uphill.
  const carStart = () => carAt(Math.max(3, gateD - 60));
  // The up road might be digitised top-down: make sure "uphill" is the checkpoint direction.
  if (checkpoint) {
    const ahead = world.hf.height(checkpoint.x + checkpoint.dirX * 200, checkpoint.z + checkpoint.dirZ * 200);
    if (ahead < checkpoint.y) { checkpoint.dirX *= -1; checkpoint.dirZ *= -1; }
  }

  let mode: Mode = 'foot';
  const p0 = startOnPath(0.0, 11);
  player.place(p0.x, p0.z, p0.yaw);
  follow.yaw = p0.yaw; follow.snap();
  const c0 = carStart();
  car.place(c0.x, c0.z, c0.yaw);

  const PLACES: { label: string; go: () => void }[] = [
    { label: 'Alipiri footpath (start)', go: () => { const p = startOnPath(0, 11); toFoot(p.x, p.z, p.yaw); } },
    { label: 'Gali Gopuram', go: () => { const s = shrines.placed.find((q) => q.id === 'gali-gopuram'); if (s && alipiri) { let best = 0, bd = 1e9; alipiri.x.forEach((x, i) => { const d = Math.hypot(x - s.x, alipiri.z[i] - s.z); if (d < bd) { bd = d; best = i; } }); const p = startOnPath(alipiri.d[best] / alipiri.length - 0.011); toFoot(p.x, p.z, p.yaw); } } },
    { label: 'Giant Anjaneya (7th mile)', go: () => { const s = shrines.placed.find((q) => q.id === 'hanuman-7th-mile'); if (s) toFoot(s.x + 18, s.z + 10, Math.atan2(18, 10)); } },
    { label: 'Alipiri steps — forest', go: () => { const p = startOnPath(0.55); toFoot(p.x, p.z, p.yaw); } },
    { label: 'Drive: Alipiri ghat road', go: () => { const c = carStart(); car.place(c.x, c.z, c.yaw); enterCar(); } },
    { label: 'Drive: up the hairpins', go: () => { if (upRoute) { const c = carAt(upRoute.length * 0.42); car.place(c.x, c.z, c.yaw); enterCar(); } } },
    { label: 'Tirumala: Mahadwara Gopuram', go: () => { const s = shrines.placed.find((q) => q.id === 'mahadwaram'); if (s) { toFoot(s.x + 32, s.z + 3, Math.PI / 2); follow.pitch = 0.12; follow.distance = 5; } } },
    { label: 'Swami Pushkarini', go: () => { const t = templeArea.tank; if (t) { const cx = (t.x0 + t.x1) / 2, cz = (t.z0 + t.z1) / 2; const ex = t.x1 + 4, ez = cz; toFoot(ex, ez, Math.atan2(ex - cx, ez - cz)); follow.pitch = -0.12; } } },
    { label: 'Akasa Ganga', go: () => { const l = lm('akasaganga'); if (l) toFoot(l.x + 12, l.z + 12, 0); } },
  ];
  function toFoot(x: number, z: number, yaw: number) {
    if (mode === 'car') exitCar();
    mode = 'foot';
    player.place(x, z, yaw);
    player.visible = true;
    follow.yaw = yaw; follow.pitch = -0.18; follow.distance = 4.2; follow.autoBehind = false; follow.snap();
    hud.flash(world.landmarks.length ? nearestName(x, z) : '');
  }
  function enterCar() {
    mode = 'car'; car.occupied = true; player.visible = false;
    follow.autoBehind = true; follow.distance = 7.5; follow.height = 1.6; follow.yaw = car.yaw; follow.pitch = -0.16; follow.snap();
    hud.flash('Driving — Second Ghat Road (up)');
  }
  function exitCar() {
    const e = car.exitPoint();
    car.occupied = false; car.speed = 0;
    mode = 'foot';
    player.place(e.x, e.z, car.yaw);
    player.visible = true;
    follow.autoBehind = false; follow.distance = 4.2; follow.height = 1.55; follow.snap();
  }
  const nearestName = (x: number, z: number) => hud.nearestPlace(x, z)?.name ?? '';

  map.onTeleport = (x, z) => { map.toggle(x, z); toFoot(x, z, follow.yaw); };
  map.onClose = () => input.press('KeyM');
  if (touch) {
    new TouchControls(ui, renderer.domElement, input, PLACES.map((p, i) => ({ label: p.label, code: `Digit${i + 1}` })));
  }
  const helpKeys = `<b>Pilgrim controls</b><br><kbd>W A S D</kbd> walk · <kbd>Shift</kbd> run · mouse: look (click first) · wheel: zoom<br><kbd>F</kbd> get in / out of the car · in the car: <kbd>W</kbd>/<kbd>S</kbd> accelerate/brake, <kbd>A</kbd>/<kbd>D</kbd> steer, <kbd>Space</kbd> handbrake<br><kbd>V</kbd> drone camera · <kbd>M</kbd> map · <kbd>1</kbd>–<kbd>9</kbd> places · <kbd>T</kbd> time · <kbd>G</kbd> graphics · <kbd>K</kbd> credits · <kbd>H</kbd> hide`;
  hud.setHelp(touch ? `<b>Pilgrim controls</b><br>Left stick: walk (push far to run) · drag the view: look<br>Car: get in / out · Drone: free camera · Map · Places<br><span class="dismiss">Tap here to hide</span>` : helpKeys);
  if (touch) hud.setTouchHelp();

  // --- Prime streaming around the start --------------------------------------------------
  const primeStart = performance.now();
  follow.update(0.016, player.pos, player.yaw, false);
  while (!world.idle && performance.now() - primeStart < 25000) {
    world.update(camera.position, 40);
    scenery.update(camera.position, 40);
    setMsg(`Streaming the world around you… (${world.stats.queue} jobs left)`);
    await new Promise((r) => setTimeout(r, 10));
  }
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 800);

  let labelsOn = true;
  let errors = 0;
  addEventListener('error', () => errors++);
  const clock = new THREE.Clock();
  let simTime = 0;

  /** One simulation + render step (also driven directly by the video recorder). */
  function step(dt: number, render = true) {
    simTime += dt;
    timeUniform.value += dt;
    if (input.hit('KeyM')) map.toggle(mode === 'car' ? car.pos.x : player.pos.x, mode === 'car' ? car.pos.z : player.pos.z);
    if (input.hit('KeyH')) hud.toggleHelp();
    if (input.hit('KeyK')) credits.toggle();
    if (input.hit('KeyL')) labelsOn = !labelsOn;
    if (input.hit('F3')) hud.setDebug(!hud.showDebug);
    if (input.hit('KeyT')) { sky.hours = (sky.hours + 1.5) % 24; hud.flash(`Time ${Math.floor(sky.hours)}:${String(Math.round((sky.hours % 1) * 60)).padStart(2, '0')}`); }
    if (input.hit('KeyG')) {
      presetName = CYCLE[(CYCLE.indexOf(presetName) + 1) % CYCLE.length];
      preset = PRESETS[presetName];
      savePresetName(presetName);
      world.setPreset(preset); scenery.setPreset(preset); post.setPreset(preset);
      renderer.setPixelRatio(Math.min(devicePixelRatio, maxDpr) * preset.pixelRatio);
      sky.setShadows(preset.shadowMap, preset.shadowExtent);
      hud.flash(`Graphics: ${presetName}`);
    }
    for (let i = 0; i < 9; i++) if (input.hit(`Digit${i + 1}`) && PLACES[i]) { PLACES[i].go(); jumpFade.start(); }
    jumpFade.update(world.nearReady);
    if (input.hit('KeyV')) {
      if (mode === 'drone') { mode = car.occupied ? 'car' : 'foot'; follow.snap(); hud.flash(mode === 'car' ? 'Driving' : 'On foot'); }
      else { fly.lookAt(mode === 'car' ? car.pos : player.pos); mode = 'drone'; hud.flash('Drone camera'); }
    }
    let prompt: string | null = null;
    const nearCar = Math.hypot(player.pos.x - car.pos.x, player.pos.z - car.pos.z) < 3.6;
    if (input.hit('KeyF')) {
      if (mode === 'car') exitCar();
      else if (mode === 'foot' && nearCar) enterCar();
    }
    const auto = director.active ? director.inputs(simTime) : null;
    if (!map.open && !director.active) {
      if (mode === 'foot') follow.look(input.mouseDX, input.mouseDY, input.wheel);
      if (mode === 'car') follow.look(input.mouseDX, input.mouseDY, input.wheel);
    }
    // Movement input: keyboard + joystick (+ autopilot when recording).
    const kx = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0) + input.axisX;
    const ky = (input.down('KeyW') || input.down('ArrowUp') ? 1 : 0) - (input.down('KeyS') || input.down('ArrowDown') ? 1 : 0) + input.axisY;
    if (mode === 'foot') {
      const mv = auto?.move ?? { x: THREE.MathUtils.clamp(kx, -1, 1), y: THREE.MathUtils.clamp(ky, -1, 1), run: input.down('ShiftLeft') || input.down('ShiftRight') || Math.hypot(input.axisX, input.axisY) > 0.95 };
      player.update(dt, mv, auto?.cameraYaw ?? follow.yaw);
      if (!director.camera) follow.update(dt, player.pos, player.yaw, player.speed > 0.2);
      if (nearCar) prompt = touch ? 'Tap “Car” to drive' : 'Press F to drive the car';
      const onSteps = footpath.stairHeight(player.pos.x, player.pos.z) !== null;
      hud.status(onSteps ? `On the steps · climbed <b>${player.stepsClimbed}</b> steps` : `On foot · <b>${(player.speed * 3.6).toFixed(0)}</b> km/h`);
      if (player.lastHit && /Temple/i.test(player.lastHit)) prompt = 'Darshan comes in a later update — the sanctum is never shown in this game, out of respect.';
    } else if (mode === 'car') {
      const d = auto?.drive ?? { throttle: Math.max(0, Math.min(1, ky)), brake: Math.max(0, Math.min(1, -ky)), steer: THREE.MathUtils.clamp(kx, -1, 1), handbrake: input.down('Space') };
      car.update(dt, d);
      player.pos.copy(car.pos);
      if (!director.camera) follow.update(dt, car.pos, car.yaw, Math.abs(car.speed) > 1);
      hud.status(`<b>${car.kmh.toFixed(0)}</b> km/h · ${car.onRoad() ? 'Ghat road' : 'off the road'}`);
      if (car.blockedMessage) prompt = car.blockedMessage;
      else if (car.lastHit && /checkpoint/.test(car.lastHit)) prompt = 'Stop at the barrier for the security check';
      else if (car.lastHit) { const b = barriers.booms.find((q) => q.id === car.lastHit && q.kind === 'noVehicle'); if (b) prompt = b.message; }
    } else {
      if (!map.open) fly.update(dt);
      hud.status('Drone camera · <kbd>V</kbd> to return');
    }
    if (director.active) director.update(dt, simTime, { player, car });
    const bmsg = barriers.update(dt, mode === 'car' ? { x: car.pos.x, z: car.pos.z, speed: car.speed } : null);
    if (bmsg) prompt = bmsg;
    hud.prompt(auto ? null : prompt);
    const focus = camera.position;
    wildlife.threats = [{ x: player.pos.x, z: player.pos.z, r: mode === 'car' ? 30 : 14 }];
    wildlife.update(dt, focus);
    pilgrims.update(dt, focus);
    world.update(focus);
    scenery.update(focus);
    footpath.update(focus, preset.detailRadius * 0.7);
    ghat.update(focus);
    const night = sky.update(focus);
    footpath.setNight(night);
    car.setHeadlights(night > 0.5);
    if (render) {
      post.render();
      labels.visible = labelsOn && !map.open && !director.active;
      labels.update(camera, innerWidth, innerHeight);
    }
    map.update(mode === 'car' ? car.pos.x : player.pos.x, mode === 'car' ? car.pos.z : player.pos.z, mode === 'car' ? car.yaw : mode === 'drone' ? fly.yaw : player.yaw);
    hud.update(dt, camera, mode === 'car' ? Math.abs(car.speed) : player.speed, sky.hours, presetName, renderer);
    input.endFrame();
  }

  window.__game = {
    world, camera, fly, hud, sky, map, player, car, follow, templeArea, upRoute, gateD, Driver, routePoint, routeDistance, footpath, shrines, barriers, wildlife, pilgrims, chains, director, scenery, col, THREE, ASSETS, PLACES, step,
    get mode() { return mode; }, get errors() { return errors; }, get simTime() { return simTime; },
    /** Tests and the video recorder: advance n fixed steps, rendering only the last. */
    run(n: number, dt = 1 / 30) { window.__fixedStep = true; for (let i = 0; i < n; i++) step(dt, i === n - 1); },
    enterCar, exitCar, toFoot, input, playVideo, primeNow, renderFrame: () => post.render(), get shotIndex() { return (director as unknown as { idx: number }).idx; },
    setMode(m: Mode) { if (m === 'car') enterCar(); else if (m === 'foot') { if (mode === 'car') exitCar(); mode = 'foot'; } else { mode = 'drone'; } },
  };

  /** Promo videos: play a scripted video (used by tools/record-video.mjs). */
  function playVideo(name: string) {
    const v = VIDEOS[name];
    if (!v || !upRoute) return 0;
    const ctx: VideoCtx = {
      player, car, hf: world.hf, chains, placed: shrines.placed, route: upRoute, gateD,
      herds: wildlife.herds, monkeys: wildlife.monkeys,
      setTime: (h) => { sky.hours = h; }, setMode: (m) => { if (m === 'car') { if (mode !== 'car') enterCar(); } else if (m === 'foot') { if (mode === 'car') exitCar(); mode = 'foot'; player.visible = true; } else mode = 'drone'; },
      toFoot: (x, z, yaw) => { if (mode === 'car') exitCar(); mode = 'foot'; player.place(x, z, yaw); player.visible = true; follow.yaw = yaw; follow.snap(); },
      ground: (x, z) => footpath.stairHeight(x, z) ?? world.roads.surfaceHeight(x, z) ?? world.hf.height(x, z),
      tank: templeArea.tank,
    };
    director.play(v.shots(), simTime, ctx);
    return director.total;
  }
  /** Stream the world around the current camera until nothing is pending (no simulation time passes). */
  async function primeNow(maxMs = 20000) {
    const t0 = performance.now();
    do {
      world.update(camera.position, 50); scenery.update(camera.position, 50);
      footpath.update(camera.position, preset.detailRadius * 0.7); ghat.update(camera.position);
      await new Promise((r) => setTimeout(r, 15));
    } while (!world.idle && performance.now() - t0 < maxMs);
    return world.idle;
  }

  const tick = () => {
    const dt = Math.min(0.1, clock.getDelta());
    if (!window.__fixedStep) step(dt);
    requestAnimationFrame(tick);
  };
  tick();
}

start().catch((e) => {
  console.error(e);
  setMsg('Could not start: ' + (e?.message ?? e) + '. Did you run `npm run data`?');
});
