// Things about the whole project that are easy to break without noticing.
const { test } = require('node:test'), assert = require('assert/strict'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '../..'), ext = path.join(root, 'extension'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const manifest = JSON.parse(read('extension/manifest.json')), scripts = fs.readdirSync(ext).filter((f) => f.endsWith('.js'));

test('the version is the same in the manifest, package.json and the changelog', () => {
  assert.equal(JSON.parse(read('package.json')).version, manifest.version);
  assert.equal(read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+)/m)[1], manifest.version);
});
test('the extension asks for no new permissions', () => {
  assert.deepEqual(manifest.permissions, ['storage', 'unlimitedStorage', 'clipboardWrite']);
  assert.deepEqual(manifest.host_permissions, ['https://claude.ai/*']);
  assert.equal(manifest.optional_permissions ?? manifest.optional_host_permissions, undefined);
});
test('every file the manifest and the pages name is there, and every script can be read', () => {
  const named = [manifest.background.service_worker, manifest.options_ui.page, ...Object.values(manifest.icons), ...manifest.content_scripts.flatMap((c) => c.js)];
  for (const f of named) assert.ok(fs.existsSync(path.join(ext, f)), f);
  for (const f of scripts) execFileSync(process.execPath, ['--check', path.join(ext, f)]);
});
test('no code is loaded from anywhere else', () => {
  assert.doesNotMatch(read('extension/settings.html'), /<script[^>]+src=["'](https?:)?\/\//);
  for (const f of scripts) assert.doesNotMatch(read(`extension/${f}`), /\beval\(|new Function\(|import\(\s*["'`]https?:/, f);
});
test('Anthropic is the only place anything is sent', () => {
  const calls = scripts.flatMap((f) => [...read(`extension/${f}`).matchAll(/fetch\(([^,)]+)/g)].map((m) => m[1]));
  assert.deepEqual(calls, ["'https://api.anthropic.com/v1/messages'"]);
  for (const f of scripts) assert.doesNotMatch(read(`extension/${f}`), /XMLHttpRequest|sendBeacon|WebSocket/, f);
});
test('every answer format sent to Claude is strict: all fields required, no others allowed', () => {
  const Prompter = require(path.join(ext, 'prompter.js'));
  const strict = (s, at) => { if (s.type === 'object') { assert.deepEqual(s.required, Object.keys(s.properties), at); assert.equal(s.additionalProperties, false, at); for (const [k, v] of Object.entries(s.properties)) strict(v, `${at}.${k}`); } if (s.items) strict(s.items, `${at}[]`); };
  for (const job of [{ mode: 'create', text: 'x', folders: [] }, { mode: 'improve', text: 'x', mayAsk: true }, { mode: 'chat', text: 'x', title: 't', talk: [{ from: 'person', text: 'y' }] }, { mode: 'business', form: {}, talk: [{ from: 'person', text: 'y' }] }]) strict(Prompter.build(Prompter.readJob(job)).schema, job.mode);
});
test('Settings offers exactly the models the extension can use, and marks the standard one', () => {
  const Claude = require(path.join(ext, 'claude.js')), shown = [...read('extension/settings.html').matchAll(/name="model" value="([^"]+)"><span><b>([^<]+)<\/b>( <i>Standard choice<\/i>)?/g)];
  assert.deepEqual(Object.fromEntries(shown.map((m) => [m[1], m[2]])), Claude.MODELS);
  assert.deepEqual(shown.filter((m) => m[3]).map((m) => m[1]), [Claude.DEFAULT_MODEL]);
});
test('nothing tells a person about a button or a word from before 2.0.0', () => {
  for (const f of [...scripts, 'settings.html']) assert.doesNotMatch(read(`extension/${f}`), /Chat with (Claude|a prompt|your library)|library chat|variable names/, f);
});
test("GitHub's page builder stays off, so {{ }} in the docs can't break the privacy page", () => assert.ok(fs.existsSync(path.join(root, '.nojekyll')) && fs.existsSync(path.join(root, 'index.html'))));
