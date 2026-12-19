'use strict';
const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync, cpSync } = require('node:fs');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { dirname, join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const config = require('./assets.json');
const root = resolve(__dirname, '..');
const tool = join(__dirname, 'stage-ios-pages.cjs');
function stage(target, runner = tool) {
  return spawnSync(process.execPath, [runner, target], { encoding: 'utf8' });
}
function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'explapp-pwa-check-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
test('stages the exact web allowlist, never tests, workflows, or mobile sources', t => {
  const target = join(temp(t), 'app');
  const build = stage(target);
  assert.equal(build.status, 0, build.stderr);
  const listing = readdirSync(target, { recursive: true, withFileTypes: true })
    .filter(p => p.isFile()).map(p => join(p.parentPath, p.name).slice(target.length+1)).sort();
  assert.deepEqual(listing, ['.nojekyll', ...config.files].sort());
  for (const item of config.files) assert.deepEqual(readFileSync(join(target, item)), readFileSync(join(root, item)), item);
});
test('preserves existing outputs and rejects local worktree destinations', t => {
  const parent = temp(t);
  const repo = join(parent, 'repo');
  mkdirSync(repo);
  cpSync(__dirname, join(repo, 'ios-preview'), {recursive:true});
  const fixtureTool = join(repo, 'ios-preview', 'stage-ios-pages.cjs');
  for (const file of config.files) {
    const asset = join(repo,file);
    mkdirSync(dirname(asset), {recursive:true});
    writeFileSync(asset,'test fixture');
  }
  writeFileSync(join(repo,config.manifest),readFileSync(join(root,config.manifest)));
  writeFileSync(join(repo,'index.html'),readFileSync(join(root,'index.html')));
  writeFileSync(join(repo,config.worker),readFileSync(join(root,config.worker)));
  const kept = join(parent, 'kept');
  mkdirSync(kept);
  writeFileSync(join(kept, 'marker'), 'untouched');
  assert.notEqual(stage(kept,fixtureTool).status,0);
  assert.equal(readFileSync(join(kept, 'marker'), 'utf8'), 'untouched');
  assert.notEqual(stage(join(repo,'output'),fixtureTool).status,0);
  assert.deepEqual(readdirSync(repo).filter(x=>x==='output'),[]);
  const alias=join(parent,'alias');
  symlinkSync(repo,alias,'dir');
  assert.notEqual(stage(join(alias,'output'),fixtureTool).status,0);
});
test('loads the manifest, shell, and every packaged asset from a nested localhost path', async t => {
  const target = join(temp(t), 'app');
  const build = stage(target);
  assert.equal(build.status, 0, build.stderr);
  const mount = '/ios-rehearsal/app/';
  const server = createServer((req,res) => {
    const {pathname}=new URL(req.url,'http://localhost');
    if (!pathname.startsWith(mount)) {res.writeHead(404).end();return;}
    const path = pathname.slice(mount.length) || 'index.html';
    if (!config.files.includes(path)) {res.writeHead(404).end();return;}
    res.end(readFileSync(join(target,path)));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:'+server.address().port+mount;
  for (const path of ['', ...config.files]) {
    const r = await fetch(new URL(path,base));
    assert.equal(r.status,200,path);
    assert.ok((await r.arrayBuffer()).byteLength > 0,path);
  }
  const manifest=await (await fetch(new URL(config.manifest,base))).json();
  assert.equal(new URL(manifest.scope,base).href,base);
  assert.ok(new URL(manifest.start_url,base).href.startsWith(base));
  assert.equal((await fetch(base+'ios-preview/assets.json')).status,404);
});
