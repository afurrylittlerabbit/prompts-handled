// insert.js on a real Tiptap editor, the kind claude.ai uses. The live site can still differ, so try every release there too.
const { test, before } = require('node:test'), assert = require('assert/strict'), path = require('path'), { withLibrary } = require('./helpers.cjs');
const options = {};
before(async () => {
  const { outputFiles: [js] } = await require('esbuild').build({ entryPoints: [path.join(__dirname, 'editor/main.js')], bundle: true, write: false, format: 'iife', logLevel: 'error' });
  options.page = `<!doctype html><meta charset=utf-8><title>Claude</title><style>#slot{width:600px;margin:200px auto}.box{min-height:100px;max-height:300px;overflow:auto;border:1px solid}</style><div id=slot></div><script>${js.text.replace(/<\/script/g, '<\\/script')}</script>`;
});
const inEditor = (run) => withLibrary(options, async (r) => { await run(r, (t) => r.p.evaluate((x) => window.put(x), t), () => r.p.evaluate(() => window.lines())); assert.equal(await r.sent(), 0, 'nothing may be sent'); });
const LONG = 'First line\n\n- a point\n  indented <b>& "quoted"</b>\n\nLast \u{1F44D}';

test('an empty box gets every line exactly, as one undo step', inEditor(async (r, put, lines) => {
  assert.equal(await put(LONG), 'ok');
  assert.deepEqual(await lines(), LONG.split('\n'));
  await r.p.evaluate(() => window.ed.commands.undo());
  assert.deepEqual(await lines(), ['']);
}));
test('words already typed stay, and the prompt goes below them', inEditor(async (r, put, lines) => {
  await r.p.locator('.box').click(); await r.p.keyboard.type('My notes');
  await r.p.keyboard.press('Home'); await put('A\nB');
  assert.deepEqual(await lines(), ['My notes', '', 'A', 'B']);
}));
test('a list at the end is left alone', inEditor(async (r, put, lines) => {
  await r.p.evaluate(() => window.ed.commands.setContent('<ul><li><p>one</p></li><li><p>two</p></li></ul>'));
  await r.p.evaluate(() => window.ed.commands.focus('end')); await put('A');
  await r.p.keyboard.type('Z');
  assert.deepEqual((await lines()).filter(Boolean), ['one', 'two', 'AZ']);
}));
test('selected words are replaced, and only those', inEditor(async (r, put, lines) => {
  await r.p.locator('.box').click(); await r.p.keyboard.type('keep this CHANGE');
  for (let i = 0; i < 6; i++) await r.p.keyboard.press('Shift+ArrowLeft');
  await r.wait(100);
  await put('new');
  assert.deepEqual(await lines(), ['keep this new']);
}));
test('a newer prompt replaces the last one only while that is all there is', inEditor(async (r, put, lines) => {
  await put('A'); await put('B');
  assert.deepEqual(await lines(), ['B']);
  await r.p.keyboard.type(' mine'); await put('C');
  assert.deepEqual(await lines(), ['B mine', '', 'C']);
}));
test('a page without a message box says so', withLibrary({ page: '<!doctype html><title>x</title><h1>Settings</h1>' }, async (r) => {
  const got = await r.p.evaluate(() => new Promise((done) => { document.addEventListener('prompt-library:result', (e) => done(JSON.parse(e.detail).result)); document.dispatchEvent(new CustomEvent('prompt-library:insert', { detail: '{"id":"1","text":"x"}' })); }));
  assert.equal(got, 'no-box');
}));
