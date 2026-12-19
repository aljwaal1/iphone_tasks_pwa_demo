#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('./assets.json');
const source = fs.realpathSync(path.join(__dirname, '..'));
const mount = new URL('https://preview.example.invalid/web-trial/app/');
const stamp = '.nojekyll';

// The staging tool only copies assets. It neither publishes nor modifies
// browser storage. Host only on a dedicated trial origin, never production.
function relativeAsset(reference) {
  const resolved = new URL(reference, mount);
  if (!resolved.href.startsWith(mount.href)) throw Error('Non-local PWA URL: ' + reference);
  const name = decodeURIComponent(resolved.pathname.slice(mount.pathname.length));
  return name || 'index.html';
}
function verify() {
  const files = new Set(config.files);
  if (files.size !== config.files.length) throw Error('Duplicate allowlist entries');
  for (const name of files) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9][A-Za-z0-9_.-]*)*$/.test(name) ||
        /(^|\/)(android|ios|flutter|node_modules|tests?|ios-preview)(\/|$)/i.test(name))
      throw Error('Unsafe preview asset: ' + name);
    const file = path.join(source, name);
    if (fs.realpathSync(file) !== file || !fs.lstatSync(file).isFile() || fs.statSync(file).size === 0)
      throw Error('Preview asset must be a nonempty regular file: ' + name);
  }
  const asset = (value) => {
    if (typeof value !== 'string' || !files.has(relativeAsset(value))) throw Error('Missing local preview asset: ' + value);
  };
  for (const key of ['index.html', config.manifest, config.worker]) asset(key);
  const read = (file) => fs.readFileSync(path.join(source,file), 'utf8');
  const manifest = JSON.parse(read(config.manifest));
  if (new URL(manifest.scope, mount).href !== mount.href) throw Error('Manifest scope must be app-relative');
  asset(manifest.start_url);
  if (manifest.id) relativeAsset(manifest.id);
  for (const item of manifest.icons ?? []) asset(item.src);
  for (const shortcut of manifest.shortcuts ?? []) {
    asset(shortcut.url);
    for (const item of shortcut.icons ?? []) asset(item.src);
  }
  const html = read('index.html');
  for (const tag of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const ref = /\b(?:src|href)=['"]([^'"]+)['"]/i.exec(tag[0]);
    if (ref) asset(ref[1]);
  }
  const worker = read(config.worker);
  const shell = /\b(?:APP_SHELL|SHELL|ASSETS)\s*=\s*\[([^\]]+)\]/s.exec(worker);
  if (!shell) throw Error('Could not verify service-worker offline shell');
  for (const entry of shell[1].matchAll(/['"]([^'"]+)['"]/g)) asset(entry[1]);
  if (files.has('table-offline.js')) {
    for (const entry of read('table-offline.js').matchAll(/^\s*['"]((?:ocr|core|lang|excel|word|pdf)\/[^'"]+)['"],?\s*$/gm))
      asset('vendor/v1/' + entry[1]);
  }
}
function main() {
  if (process.argv.length !== 3) throw Error('Usage: node ios-preview/stage-ios-pages.cjs NEW_OUTPUT_DIRECTORY');
  const requested = path.resolve(process.argv[2]);
  const output = path.join(fs.realpathSync(path.dirname(requested)), path.basename(requested));
  const relative = path.relative(source, output);
  if (!relative || (relative !== '..' && !relative.startsWith('..' + path.sep)))
    throw Error('Use an output directory outside the source checkout');
  verify();
  // No overwrite; mkdir reserves the directory before any file is copied.
  fs.mkdirSync(output);
  try {
    for (const item of config.files) {
      const target = path.join(output, item);
      fs.mkdirSync(path.dirname(target), {recursive:true});
      fs.copyFileSync(path.join(source,item), target, fs.constants.COPYFILE_EXCL);
    }
    fs.writeFileSync(path.join(output, stamp), '', {flag:'wx'});
  } catch(error) {
    fs.rmSync(output, {recursive:true, force:true});
    throw error;
  }
  console.log(config.name + ': ' + config.files.length + ' assets staged; open index.html via HTTPS/localhost.');
}
try { main(); } catch(error) { console.error(error.message); process.exitCode=1; }
