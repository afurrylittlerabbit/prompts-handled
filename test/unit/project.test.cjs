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
  for (const job of [{ mode: 'create', text: 'x' }, { mode: 'improve', text: 'x', mayAsk: true }, { mode: 'improve', text: 'x', once: true }, { mode: 'chat', text: 'x', title: 't', talk: [{ from: 'person', text: 'y' }] }, ...['interview', 'grill'].flatMap((how) => [true, false].map((fresh) => ({ mode: 'chat', how, fresh, text: 'x', talk: [{ from: 'person', text: 'y' }] }))), ...['chat', 'interview', 'grill'].map((how) => ({ mode: 'business', how, form: {}, talk: [{ from: 'person', text: 'y' }] }))]) strict(Prompter.build(Prompter.readJob(job)).schema, job.mode);
});
test('Claude neither hears about folders nor picks one when it writes or improves a prompt', () => {
  const Prompter = require(path.join(ext, 'prompter.js'));
  for (const raw of [{ mode: 'create' }, { mode: 'improve', mayAsk: true }, { mode: 'improve' }]) {
    const job = Prompter.readJob({ text: 'x', folders: ['Smith divorce'], ...raw }), sent = Prompter.build(job);
    assert.doesNotMatch(JSON.stringify(sent), /folder|Smith/i);
    assert.deepEqual(Prompter.readAnswer(JSON.stringify({ kind: 'writing', title: 'T', folder: 'Sales', business: true, prompt: 'P', note: '' }), job), { prompt: 'P', title: 'T', business: true, note: '', kind: 'writing' });
  }
  const organize = Prompter.build(Prompter.readJob({ mode: 'library', catalog: { folders: [{ ref: 'F1', name: 'Mail' }], prompts: [] }, talk: [{ from: 'person', text: 'y' }] }));
  assert.match(organize.input, /Mail/); assert.match(organize.system, /Make a folder only when the message asks for one/);
  // What people agree to, the settings page and the policy all say the same.
  for (const [file, writing, tidying] of [['extension/library.js', /The prompt you're working on\\n/, /organize with Claude, your folder names/], ['extension/settings.html', /the prompt you're working on and the profiles/, /Organize with Claude also sends your folder names/], ['index.html', /the conversation about it, and the profiles/, /Organize with Claude:<\/b> the conversation, your folder names/]]) { assert.match(read(file), writing, file); assert.match(read(file), tidying, file); }
});
test('every type of prompt on screen has its own instructions, and only a new prompt uses them', () => {
  const Prompter = require(path.join(ext, 'prompter.js')), { PROMPT_TYPES } = require(path.join(ext, 'data.js')), ids = Object.keys(Prompter.TYPES), ask = (job) => Prompter.build(Prompter.readJob({ text: 'x', ...job }));
  assert.deepEqual(PROMPT_TYPES.map(([id]) => id), ['auto', ...ids.filter((id) => id !== 'general')]);
  const used = (job) => ids.filter((id) => ask(job).system.includes(Prompter.TYPES[id]));
  for (const id of ids) assert.deepEqual(used({ mode: 'create', kind: id }), [id]);
  for (const kind of ['auto', undefined, 'planning', 'toString']) assert.deepEqual(used({ mode: 'create', kind }), ids, `${kind} lets Claude pick`);
  assert.deepEqual(ask({ mode: 'create' }).schema.properties.kind.enum, ids);
  for (const job of [{ mode: 'improve', kind: 'design' }, { mode: 'chat', kind: 'design', title: 't', talk: [{ from: 'person', text: 'y' }] }]) assert.deepEqual(used(job), []);
  assert.deepEqual(ask({ mode: 'improve' }).schema.properties.kind.enum, Object.keys(Prompter.KINDS));
  for (const words of [...Object.values(Prompter.TYPES), ...PROMPT_TYPES.flat()]) assert.doesNotMatch(words, /\u2014/);
});
test('Optimize sends the message and nothing else, and Make it better is not changed by it', () => {
  const Prompter = require(path.join(ext, 'prompter.js')), more = { text: 'x', folders: ['Sales'], wish: 'shorter', mayAsk: true, profiles: [{ kinds: ['business'], name: 'Rivera Plumbing' }], answers: [{ question: 'q', answer: 'a' }] }, ask = (job) => Prompter.build(Prompter.readJob({ ...more, ...job }));
  const once = ask({ mode: 'improve', once: true });
  assert.deepEqual(JSON.parse(once.input), { prompt: 'x' }); assert.deepEqual(Object.keys(once.schema.properties), ['kind', 'title', 'prompt', 'note']); assert.match(once.system, /Never add a variable/);
  const plain = ask({ mode: 'improve' }); assert.ok(plain.schema.properties.questions); assert.doesNotMatch(plain.system, /Never add a variable/);
  for (const job of [{ mode: 'improve', once: 'yes' }, { mode: 'improve', once: false }]) assert.deepEqual(ask(job), plain);
  assert.deepEqual(ask({ mode: 'create', once: true }), ask({ mode: 'create' }));
  const read = (prompt, text = 'x') => Prompter.readAnswer(JSON.stringify({ prompt, title: 'T', note: '', kind: 'writing' }), Prompter.readJob({ mode: 'improve', once: true, text })).prompt;
  assert.equal(read('Hi {{Name}}, {{Tone: kind | firm}}, {{Days = 5}}.'), 'Hi [Name], kind, 5.');
  assert.equal(read('Fix {{ user.name }} here.', 'why is {{ user.name }} empty'), 'Fix {{ user.name }} here.', 'code the person typed stays');
  assert.equal(Prompter.soFar('{"prompt":"Hi {{Na', 'improve', { once: true, text: 'x' }), 'Hi ');
});
test('Settings offers exactly the models the extension can use, with the same price marks, and marks the standard one', () => {
  const Claude = require(path.join(ext, 'claude.js')), page = read('extension/settings.html'), shown = [...page.matchAll(/name="model" value="([^"]+)"><span><b>([^<]+)<\/b> <span class="price" aria-hidden="true">(\$+)<\/span>( <i>Standard choice<\/i>)?/g)];
  assert.equal(shown.length, page.match(/name="model"/g).length, 'every model on the page was read');
  assert.deepEqual(shown.map((m) => [m[1], m[2], m[3]]), Object.entries(Claude.MODELS).map(([id, m]) => [id, m.name, m.price]));
  assert.deepEqual(shown.filter((m) => m[4]).map((m) => m[1]), [Claude.DEFAULT_MODEL]);
  assert.deepEqual(Object.values(Claude.MODELS).map((m) => m.price), ['$', '$$', '$$$'], 'marks that compare, never an amount');
  for (const f of scripts.filter((f) => f !== 'claude.js')) assert.doesNotMatch(read(`extension/${f}`), /(Haiku|Sonnet|Opus) \d|claude-(haiku|sonnet|opus)/, `${f}: models are named in claude.js only`);
});
test('medium is the standard thinking level and sends what was always sent, and the deeper ones get more room but never more than a model allows', () => {
  const Claude = require(path.join(ext, 'claude.js')), Prompter = require(path.join(ext, 'prompter.js')), talk = [{ from: 'person', text: 'y' }];
  assert.deepEqual(Object.entries(Claude.LEVELS).map(([id, l]) => [id, l.name]), [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['max', 'Max']]); assert.equal(Claude.DEFAULT_LEVEL, 'medium');
  for (const { hint } of Object.values(Claude.LEVELS)) assert.doesNotMatch(hint, /\d|\$|\u2014|token|effort/i);
  for (const [job, medium, high] of [[{ mode: 'create', text: 'x' }, 16001, 48001], [{ mode: 'improve', text: 'x'.repeat(60000), mayAsk: true }, 64000, 96000], [{ mode: 'improve', text: 'x', once: true }, 16001, 48001], [{ mode: 'chat', text: 'x', talk }, 16001, 48001], [{ mode: 'library', catalog: {}, talk }, 32000, 64000], [{ mode: 'business', form: {}, talk }, 32000, 64000]]) {
    const ask = (...level) => Prompter.build(Prompter.readJob(job), ...level), { effort, maxTokens, ...rest } = ask();
    assert.deepEqual([effort, maxTokens], ['medium', medium], job.mode); assert.deepEqual(ask('medium'), ask());
    for (const [level, room] of [['low', medium], ['high', high], ['max', 128000]]) assert.deepEqual(ask(level), { ...rest, effort: level, maxTokens: room }, `${job.mode}, ${level}`);
  }
});
// library.js has a list of named colors for light and one for dark. settings.css has one list, with both colors in each. Everything a person reads or aims at is measured from those.
const hex6 = (c) => (c.length === 4 ? c.replace(/\w/g, '$&$&') : c), named = (pairs) => Object.fromEntries(pairs.map(([k, c]) => [k, hex6(c)]));
const inLibrary = (re) => named([...read('extension/library.js').match(re)[1].matchAll(/--(\w+):(#\w+)/g)].map((m) => [m[1], m[2]]));
const inSettings = [...read('extension/settings.css').match(/^:root\{(--[^}]+)\}/m)[1].matchAll(/--(\w+):light-dark\((#\w+),(#\w+)\)/g)];
const palettes = [['library.js light', inLibrary(/dialog,\.toast,\.widget\{(--[^}]+)\}/)], ['library.js dark', inLibrary(/\.dark\{(--[^}]+)\}/)],
  ['settings.css light', named(inSettings.map((m) => [m[1], m[2]]))], ['settings.css dark', named(inSettings.map((m) => [m[1], m[3]]))]];
const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
test('text, focus outlines and the edges of controls are easy to see, in light and in dark', () => {
  for (const [name, c] of palettes) {
    const grounds = ['bg', 'rail', 'page', 'hover', 'tint'].filter((k) => c[k]), pairs = [
      ...['ink', 'soft'].flatMap((k) => grounds.map((g) => [k, g, 4.5])), ...['main', 'edge'].flatMap((k) => grounds.map((g) => [k, g, 3])), ...['bad', 'good'].map((k) => [k, 'bg', 4.5]),
      ['bad', 'cutbg', 4.5], ['on', 'main', 4.5], ['on', 'lift', 4.5], ['ondanger', 'danger', 4.5], ['ink', 'add', 4.5], ['ink', 'cutbg', 4.5], ['soft', 'cutbg', 4.5], ['cut', 'cutbg', 4.5], ['markink', 'mark', 4.5], ['soft', 'add', 3]];
    for (const [a, b, least] of pairs) if (c[a] && c[b]) assert.ok(contrast(c[a], c[b]) >= least, `${name}: ${a} on ${b} is ${contrast(c[a], c[b]).toFixed(2)}, and needs ${least}`);
    assert.ok(c.ink && c.edge && c.lift, `${name}: the colors could not be read`);
    assert.equal(light(c.bg) < light(c.ink), name.endsWith('dark'), `${name}: light and dark are swapped`);
  }
});
test("the accent red is only in the icon and once in the logo's mark, and Settings links to Digital Beacon", () => {
  const library = read('extension/library.js'), logo = library.match(/\n  function logo\(\) \{\n[^]*?\n  \}\n/)[0];
  assert.match(logo, /draw\('rect', \{[^}]*fill: '#ff2d3f' \}\)/); assert.equal(logo.match(/#ff2d3f/gi).length, 1, 'once in the logo');
  for (const f of fs.readdirSync(ext).filter((f) => /\.(js|css|html)$/.test(f))) assert.doesNotMatch(f === 'library.js' ? library.replace(logo, '') : read(`extension/${f}`), /#ff2d3f/i, f);
  assert.match(read('extension/settings.html'), /<p class="by"><a href="https:\/\/digitalbeacon\.one\/" target="_blank" rel="noopener noreferrer">By Digital Beacon<\/a>/);
});
test('nothing tells a person about a button or a word from before 2.0.0', () => {
  for (const f of [...scripts, 'settings.html']) assert.doesNotMatch(read(`extension/${f}`), /Chat with (Claude|a prompt|your library)|library chat|variable names/, f);
});
test('the part that changes each time is called a variable, never a blank', () => {
  for (const f of [...scripts.map((f) => `extension/${f}`), 'extension/settings.html', 'index.html']) assert.doesNotMatch(read(f), /(Make|Create|Name of|Give|Fill in|adds?|names of) (a |the |this )?blanks?\b|(into|in|for) a blank\b|[Bb]lanks (for|were) |become the blank|a "blank"/, f);
});
test("GitHub's page builder stays off, so {{ }} in the docs can't break the privacy page", () => assert.ok(fs.existsSync(path.join(root, '.nojekyll')) && fs.existsSync(path.join(root, 'index.html'))));
