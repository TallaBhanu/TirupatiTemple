#!/usr/bin/env node
// Packages the production build (dist/) for hosting as a claude.ai artifact:
//   dist/artifact.html  page body (the host adds <!doctype>, <head> and <body>)
//   dist/artifact-files.json  { "published/path": "local/path" } for every other file
// Run `npm run build` first (npm run build:artifact does both).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
const links = [...head.matchAll(/<(script|link)\b[^>]*>(<\/script>)?/g)].map((m) => m[0]).filter((t) => /assets\//.test(t));
const page = `<title>Tirumala 2026</title>
<style>html, body { height: 100%; background: #1b1d20; color: #f6efe2; }</style>
<script>window.__heightFile = 'height.wasm'; window.__modelExt = 'wasm';</script>
${links.join('\n')}
${body.trim()}
`;
fs.writeFileSync(path.join(DIST, 'artifact.html'), page);

const files = {};
const walk = (dir) => {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else {
      const rel = path.relative(DIST, p).split(path.sep).join('/');
      if (rel === 'index.html' || rel.startsWith('artifact')) continue;
      // Artifacts don't serve .bin; publish binary data under .wasm (served as raw bytes).
      files[rel.replace(/\.(bin|glb)$/, '.wasm')] = path.relative(ROOT, p);
    }
  }
};
walk(DIST);
fs.writeFileSync(path.join(DIST, 'artifact-files.json'), JSON.stringify(files, null, 2));
console.log(`artifact.html + ${Object.keys(files).length} files`);
