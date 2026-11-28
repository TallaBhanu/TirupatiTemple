// Tirumala 2026 — entry point. Phase 1: real terrain + OSM map streamed in chunks, free-fly camera,
// Seven Hills and landmark labels, minimap and full map.

import * as THREE from 'three';
import './style.css';
import { Input } from './core/input';
import { PRESETS, loadPresetName, savePresetName, type PresetName } from './core/settings';
import { World } from './world/world';
import { SkySystem } from './world/sky';
import { timeUniform } from './world/materials';
import { FreeFlyCamera } from './camera/freefly';
import { Hud } from './ui/hud';
import { Labels } from './ui/labels';
import { MapView } from './ui/mapview';
import { TouchControls, isTouchDevice } from './ui/touch';

declare global {
  interface Window { __game?: Record<string, unknown> }
}

const loading = document.getElementById('loading')!;
const loadMsg = document.getElementById('loading-msg')!;
const ui = document.getElementById('ui')!;
const setMsg = (m: string) => { loadMsg.textContent = m; };

const touch = isTouchDevice();
if (touch) document.documentElement.classList.add('is-touch');
// Tablets and phones: cap the device pixel ratio (Retina at 2× costs 4× the pixels).
const maxDpr = touch ? 1.25 : 2;
let presetName: PresetName = loadPresetName();
let preset = PRESETS[presetName];

const renderer = new THREE.WebGLRenderer({ antialias: preset.antialias, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, maxDpr) * preset.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 60000);

const sky = new SkySystem(renderer, scene);
sky.setShadows(preset.shadowMap, preset.shadowExtent);
const input = new Input(renderer.domElement);
const world = new World(preset);
scene.add(world.group);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

async function start() {
  await world.load(setMsg);
  const temple = world.landmarks.find((l) => l.id === 'temple')!;
  // Opening view: from the east, above the plateau, looking at the temple with the hills beyond.
  camera.position.set(temple.x + 900, temple.y + 380, temple.z + 500);
  const fly = new FreeFlyCamera(camera, input, world.hf);
  fly.lookAt(new THREE.Vector3(temple.x, temple.y, temple.z));
  const hud = new Hud(ui, world);
  const labels = new Labels(ui, world.hills, world.landmarks, (x, z) => world.hf.height(x, z));
  const map = new MapView(world, ui);
  map.onTeleport = (x, z) => {
    const g = world.hf.height(x, z);
    camera.position.set(x, g + 120, z + 160);
    fly.lookAt(new THREE.Vector3(x, g, z));
    map.toggle(x, z);
  };

  // Quick-travel bookmarks (number keys).
  const bookmarks = ['temple', 'pushkarini', 'vqc1', 'alipiri', 'galigopuram', 'kapila', 'govindaraja', 'papavinasanam', 'silathoranam']
    .map((id) => world.landmarks.find((l) => l.id === id)).filter(Boolean);
  const jump = (i: number) => {
    const l = bookmarks[i]; if (!l) return;
    camera.position.set(l.x + 140, l.y + 90, l.z + 140);
    fly.lookAt(new THREE.Vector3(l.x, l.y + 5, l.z));
    hud.flash(l.name);
  };
  map.onClose = () => input.press('KeyM');
  if (touch) {
    new TouchControls(ui, renderer.domElement, input, bookmarks.map((l, i) => ({ label: l!.name, code: `Digit${i + 1}` })));
    hud.setTouchHelp();
  }

  // Prime the streaming around the start point before showing the world.
  const primeStart = performance.now();
  while (!world.idle && performance.now() - primeStart < 25000) {
    world.update(camera.position, 40);
    setMsg(`Streaming the world around you… (${world.stats.queue} jobs left)`);
    await new Promise((r) => setTimeout(r, 10));
  }
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 800);

  const clock = new THREE.Clock();
  let labelsOn = true;
  let errors = 0;
  window.__game = { world, camera, fly, hud, sky, get errors() { return errors; }, jump, map, THREE };
  addEventListener('error', () => errors++);

  const tick = () => {
    const dt = Math.min(0.1, clock.getDelta());
    timeUniform.value += dt;
    if (input.hit('KeyM')) map.toggle(camera.position.x, camera.position.z);
    if (input.hit('KeyH')) hud.toggleHelp();
    if (input.hit('KeyL')) labelsOn = !labelsOn;
    if (input.hit('F3')) hud.setDebug(!hud.showDebug);
    if (input.hit('KeyT')) { sky.hours = (sky.hours + 1.5) % 24; hud.flash(`Time ${Math.floor(sky.hours)}:${String(Math.round((sky.hours % 1) * 60)).padStart(2, '0')}`); }
    if (input.hit('KeyG')) {
      const names = Object.keys(PRESETS) as PresetName[];
      presetName = names[(names.indexOf(presetName) + 1) % names.length];
      preset = PRESETS[presetName];
      savePresetName(presetName);
      world.setPreset(preset);
      renderer.setPixelRatio(Math.min(devicePixelRatio, maxDpr) * preset.pixelRatio);
      sky.setShadows(preset.shadowMap, preset.shadowExtent);
      hud.flash(`Graphics: ${presetName}`);
    }
    for (let i = 0; i < 9; i++) if (input.hit(`Digit${i + 1}`)) jump(i);
    if (!map.open) fly.update(dt);
    world.update(camera.position);
    sky.update(camera.position);
    renderer.render(scene, camera);
    labels.visible = labelsOn && !map.open;
    labels.update(camera, innerWidth, innerHeight);
    map.update(camera.position.x, camera.position.z, fly.yaw);
    hud.update(dt, camera, fly.velocity.length(), sky.hours, presetName, renderer);
    input.endFrame();
    requestAnimationFrame(tick);
  };
  tick();
}

start().catch((e) => {
  console.error(e);
  setMsg('Could not start: ' + (e?.message ?? e) + '. Did you run `npm run data`?');
});
