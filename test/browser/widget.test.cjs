// The small bar above Claude's message box, on stand-in pages. The real claude.ai can differ, see docs/next.md.
const { test, before } = require('node:test'), assert = require('assert/strict'), path = require('path'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const folders = [{ id: 'f1', name: 'Sales', prompts: [{ id: 'p1', title: 'Spring offer', body: 'Write a spring offer.\n\nKeep it short.', key: null }] }, { id: 'f2', name: 'Jobs', prompts: [] }];
const seed = { voices: [{ ...BUSINESS, samples: 'Hi there, Ana here.' }], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders } }, own = { seed };
const BETTER = { kind: 'writing', title: 'Quote follow-up', prompt: 'Write a short email to Dana about the $1,450 quote.\n\nAsk what is holding it up.', note: 'I said what it should do.' };
const near = (a, b, by = 2) => Math.abs(a - b) <= by;

// A page like a screen of Claude Code in the browser: a sidebar, a diff with its own text areas, and the message box at the bottom in a rounded frame.
const script = "window.sent=0;window.keys=0;addEventListener('keydown',e=>{window.keys++;if(e.key==='Enter'&&!e.shiftKey&&e.target.matches('.box'))window.sent++},true)";
const CODE = (box) => `<!doctype html><meta charset=utf-8><title>Code</title><style>*{box-sizing:border-box}body{margin:0;height:100vh;display:flex;font:15px system-ui}aside{width:260px;background:#eee;transition:width .25s}main{flex:1;min-width:0;display:flex;flex-direction:column}.work{flex:1;overflow:auto;padding:20px}.composer{width:min(760px,calc(100% - 32px));margin:0 auto 20px;border:1px solid #999;border-radius:18px;padding:12px 16px;background:#fff}.box{display:block;width:100%;min-height:24px;max-height:220px;overflow:auto;border:0;outline:0;resize:none;field-sizing:content;font:inherit}.box p{margin:0}.tools{height:36px}</style>
<aside>Sessions</aside><main><div class=work><textarea id=diff aria-label="Comment on this line" rows=3></textarea><textarea id=old rows=3>an older text</textarea><p style="height:1200px">The work so far</p></div><div class=composer>${box}<div class=tools><button>Model</button></div></div></main><script>${script}</script>`;
const EDIT = '<div class=box contenteditable=true role=textbox aria-label="Prompt"><p><br></p></div>';
const code = { seed, page: CODE(EDIT) };

const real = { seed };
before(async () => {
  const { outputFiles: [js] } = await require('esbuild').build({ entryPoints: [path.join(__dirname, 'editor/main.js')], bundle: true, write: false, format: 'iife', logLevel: 'error' });
  real.page = `<!doctype html><meta charset=utf-8><title>Claude</title><style>#slot{width:600px;margin:300px auto 0}.box{min-height:60px;max-height:300px;overflow:auto;border:1px solid}.box p{margin:0}</style><div id=slot></div><script>${js.text.replace(/<\/script/g, '<\\/script')}</script>`;
});

const bar = (r) => r.p.locator('.w-bar'), at = (r) => bar(r).boundingBox(), card = (r) => r.p.locator('.w-card');
const button = (r, name) => r.p.getByRole('button', { name, exact: true });
const message = (r) => r.p.locator('.box').evaluate((b) => b.value ?? [...b.children].map((x) => x.textContent).join('\n'));
const type = async (r, text) => { await r.p.locator('.box').click(); await r.p.keyboard.type(text); await button(r, 'Optimize').waitFor(); };
const agree = (r) => r.p.getByRole('button', { name: 'I agree, send it' }).click();
// Types, presses Optimize, agrees and waits for the new version.
async function optimized(r, text = 'write a email to dana about the $1,450 quote', more) {
  await r.claude(BETTER); if (more) await r.answer(BETTER, more);
  await type(r, text); await button(r, 'Optimize').click(); await agree(r);
}
const inView = async (r, x) => { const b = await x.boundingBox(), { width, height } = r.p.viewportSize(); return b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height; };

test('it sits just above the message box, is only our mark until something is typed, and moves nothing on the page', withLibrary(own, async (r) => {
  await bar(r).waitFor();
  const box = await r.p.locator('.box').boundingBox(), b = await at(r);
  assert.ok(near(b.x + b.width, box.x + box.width) && near(box.y - b.y - b.height, 8), JSON.stringify([b, box]));
  assert.equal(await bar(r).getByRole('button').count(), 1); assert.ok(b.width < 45);
  await bar(r).getByRole('button').click(); await card(r).getByText('Type your prompt in the chat first').waitFor();
  await type(r, 'hi');
  assert.equal(await r.p.getByText('Type your prompt in the chat first').first().count(), 0, 'the hint goes away');
  const wide = await at(r); assert.ok(near(wide.x + wide.width, box.x + box.width));
  for (const x of await bar(r).getByRole('button').all()) { const s = await x.boundingBox(); assert.ok(s.width >= 32 && s.height >= 32); }
  assert.deepEqual(await r.p.locator('.box').boundingBox(), box, 'the page did not move');
  await r.p.keyboard.press('Backspace'); await r.p.keyboard.press('Backspace'); await r.wait(500);
  assert.equal(await bar(r).getByRole('button').count(), 1);
  assert.equal(await r.p.evaluate(() => document.activeElement.className), 'box', 'the cursor never left');
}));

test('no message box, a page dialog, an open library: no bar', withLibrary(own, async (r) => {
  const { p } = r, gone = (why) => bar(r).waitFor({ state: 'hidden', timeout: 5000 }).catch(() => assert.fail(`still there: ${why}`));
  await bar(r).waitFor();
  await p.evaluate(() => { const d = document.createElement('div'); d.id = 'over'; d.style = 'position:fixed;inset:0;z-index:50;background:#0006'; document.body.append(d); }); await gone('covered');
  await p.evaluate(() => document.getElementById('over').remove()); await bar(r).waitFor();
  await p.evaluate(() => { const d = document.createElement('dialog'); d.textContent = 'Settings'; document.body.append(d); d.showModal(); }); await gone('a dialog');
  await p.evaluate(() => document.querySelector('dialog').remove()); await bar(r).waitFor();
  await p.evaluate(() => { const b = document.querySelector('.box').getBoundingClientRect(), d = document.createElement('div'); d.id = 'over'; d.setAttribute('role', 'menu'); d.style = `position:fixed;z-index:50;left:${b.right - 200}px;top:${b.top - 160}px;width:200px;height:155px;background:#fff`; document.body.append(d); }); await gone('a menu where the bar is');
  await p.evaluate(() => document.getElementById('over').remove()); await bar(r).waitFor();
  await r.open(); await gone('the library is open'); await p.keyboard.press('Escape'); await bar(r).waitFor();
  await p.evaluate(() => { window.was = document.querySelector('.box'); window.home = window.was.parentElement; window.was.remove(); }); await gone('no box');
  await p.evaluate(() => window.home.append(window.was)); await bar(r).waitFor();
  await p.evaluate(() => document.getElementById('prompt-library-host').remove()); await bar(r).waitFor();
}));

test('it follows the message box: a growing text, a new place, a new box, a smaller window', withLibrary(code, async (r) => {
  const { p } = r, sits = async (why) => { await r.wait(600); const f = await p.locator('.composer').boundingBox(), b = await at(r); assert.ok(near(b.x + b.width, f.x + f.width) && near(f.y - b.y - b.height, 8), `${why}: ${JSON.stringify([b, f])}`); };
  await bar(r).waitFor(); await sits('above the whole frame, not the editor in it');
  await p.locator('.box').click(); for (let i = 0; i < 6; i++) { await p.keyboard.type('line'); await p.keyboard.press('Shift+Enter'); } await sits('the text grew');
  await p.evaluate(() => { document.querySelector('aside').style.width = '40px'; }); await sits('the sidebar closed');
  await p.evaluate(() => { document.querySelector('main').style.justifyContent = 'center'; document.querySelector('.work').style.flex = 'none'; document.querySelector('.work').style.height = '200px'; }); await sits('moved to the middle');
  await p.evaluate(() => { const f = document.querySelector('.composer'), n = f.cloneNode(true); f.replaceWith(n); }); await sits('a new box took its place');
  await p.setViewportSize({ width: 380, height: 700 }); await sits('a narrow window'); assert.ok(await inView(r, bar(r)));
}));

test('nothing runs while the page is still', withLibrary(own, async (r) => {
  const { p } = r; await bar(r).waitFor(); await r.wait(900);
  const asked = await p.evaluate(() => new Promise((done) => { let n = 0; document.addEventListener('prompt-library:find', () => n++); setTimeout(() => done(n), 1200); }));
  assert.equal(asked, 0);
}));

test('with several text areas it stays with the message box, also while another one is used', withLibrary(code, async (r) => {
  const { p } = r, f = await p.locator('.composer').boundingBox();
  await type(r, 'fix the login page'); await p.locator('#diff').click(); await p.keyboard.type('this line is odd'); await r.wait(500);
  const b = await at(r); assert.ok(near(b.x + b.width, f.x + f.width));
  await button(r, 'Add to library').click(); assert.equal(await p.locator('#w-name').inputValue(), 'fix the login page');
}));
test('a message box without a telling name gets the bar once it is used', withLibrary({ seed, page: CODE('<textarea class=box rows=1 placeholder="Describe a task"></textarea>') }, async (r) => {
  await r.claude(BETTER); await r.wait(400); assert.equal(await bar(r).isVisible(), false);
  await type(r, 'fix it\nnow'); await button(r, 'Optimize').click(); await agree(r); await button(r, 'Replace my message').click(); await r.wait(500);
  assert.equal(await message(r), BETTER.prompt); await button(r, 'Undo').click(); await r.wait(400);
  assert.equal(await message(r), 'fix it\nnow');
}));

test('no room above: it goes below, and it is always on the screen', withLibrary({ ...own, size: [700, 420] }, async (r) => {
  await r.p.evaluate(() => { const b = document.querySelector('.box'); document.body.style.display = 'block'; document.querySelector('h1').remove(); b.style.width = '600px'; }); await r.wait(500);
  const box = await r.p.locator('.box').boundingBox(), b = await at(r); assert.ok(near(b.y, box.y + box.height + 8), JSON.stringify([b, box]));
  await r.p.locator('.box').evaluate((x) => { x.style.minHeight = '390px'; }); await r.wait(500); assert.ok(await inView(r, bar(r)));
  await type(r, 'hello'); await button(r, 'Add to library').click(); await r.wait(); assert.ok(await inView(r, card(r)));
}));

test('add to library: a name, a folder and Save, without the big panel', withLibrary(own, async (r) => {
  const { p } = r;
  await type(r, 'write a reminder'); await p.keyboard.press('Shift+Enter'); await p.keyboard.press('Shift+Enter'); await p.keyboard.type('for Saturday'); await r.wait();
  await button(r, 'Add to library').click();
  assert.equal(await p.locator('#w-name').inputValue(), 'write a reminder'); assert.equal(await p.locator('dialog[open]').count(), 0);
  await p.keyboard.type('Saturday reminder'); await p.locator('#w-folder').selectOption({ label: 'Jobs' }); await button(r, 'Save').click();
  await p.getByText('Added to Jobs', { exact: true }).first().waitFor();
  const lib = (await r.store()).library, [saved] = lib.folders[1].prompts;
  assert.equal(saved.title, 'Saturday reminder'); assert.match(saved.body, /^write a reminder\s+for Saturday$/); assert.equal(lib.version, 2);
  await r.open(); await p.locator('.row').filter({ hasText: 'Saturday reminder' }).waitFor(); await p.keyboard.press('Escape');
  // The same text again.
  await bar(r).waitFor(); await button(r, 'Add to library').click(); await p.getByText('It\'s saved as "Saturday reminder" in Jobs.').waitFor();
  await p.keyboard.press('Escape'); assert.equal(await card(r).isVisible(), false); assert.equal((await r.prompts()).length, 2);
}));
test('add to library keeps every line, and very long text', withLibrary(real, async (r) => {
  const long = `First\n\n${'a long line. '.repeat(9000)}\nLast`;
  await r.p.evaluate((t) => window.put(t), long); await r.wait(500); await button(r, 'Add to library').click(); await r.p.keyboard.press('Enter'); await r.p.getByText('Added to Sales', { exact: true }).first().waitFor();
  assert.equal((await r.prompts()).at(-1).body, long);
  await r.p.evaluate(() => window.ed.commands.setContent('<p>Do this:</p><ul><li><p>one</p></li><li><p>two</p></li></ul><ol><li><p>three</p></li></ol><p></p><p>End</p>')); await r.wait(500);
  await button(r, 'Add to library').click(); await r.p.keyboard.press('Enter'); await r.wait(400);
  assert.equal((await r.prompts()).at(-1).body, 'Do this:\n- one\n- two\n1. three\n\nEnd');
}));
test('add to library without folders, after a folder was deleted elsewhere, and when saving fails', withLibrary({ seed: { ...seed, library: { ...seed.library, folders: [] } } }, async (r) => {
  const { p, sw } = r;
  await type(r, 'first one'); await button(r, 'Add to library').click(); await p.getByText('It goes in a new folder called "My prompts".').waitFor(); await p.keyboard.press('Enter');
  await p.getByText('Added to My prompts', { exact: true }).first().waitFor();
  await p.locator('.box').click(); await p.keyboard.type(' and more'); await button(r, 'Add to library').click();
  await sw.evaluate((f) => chrome.storage.local.set({ library: { version: 2, openKey: 'Alt+KeyQ', folders: f } }), folders); await r.wait();
  await p.keyboard.press('Enter'); await p.getByText('The folder you chose was deleted.').waitFor(); assert.equal(await p.locator('#w-folder').inputValue(), 'f1');
  // The browser can't store it.
  const page = await r.ctx.newCDPSession(p), worlds = []; page.on('Runtime.executionContextCreated', ({ context }) => worlds.push(context)); await page.send('Runtime.enable');
  const run = (expression) => page.send('Runtime.evaluate', { contextId: worlds.find((w) => w.name === 'Prompts Handled').id, expression });
  await run('console.warn = () => {}; window.setWas = chrome.storage.local.set; chrome.storage.local.set = () => Promise.reject(new Error("full")); 0');
  await p.locator('#w-name').fill('Kept name'); await button(r, 'Save').click(); await p.getByText('Not saved. Copy anything you typed').waitFor();
  assert.equal(await p.locator('#w-name').inputValue(), 'Kept name'); assert.equal((await r.prompts()).length, 1);
  await run('delete chrome.storage.local.set; chrome.storage.local.set = window.setWas; 0'); await button(r, 'Save').click(); await p.getByText('Added to Sales', { exact: true }).first().waitFor();
}));
test('nothing is kept before someone new agreed to it', withLibrary({}, async (r) => {
  const { p } = r; await type(r, 'my very first prompt'); await button(r, 'Add to library').click(); await p.keyboard.press('Enter');
  await r.button('Not now').click(); await r.wait(); assert.ok(!(await r.prompts()).some((x) => x.body === 'my very first prompt'));
  await button(r, 'Save').click(); await r.button('I agree, start').click(); await p.getByText('Added to Getting started', { exact: true }).first().waitFor();
  assert.ok((await r.prompts()).some((x) => x.body === 'my very first prompt')); assert.equal(await r.sent(), 0);
}));

test('optimize: asks first, sends only the message, and replaces it when told to. Undo brings it back', withLibrary(real, async (r) => {
  const { p } = r, lines = () => p.evaluate(() => window.lines());
  await r.claude(BETTER);
  await p.evaluate(() => window.ed.commands.setContent('<p>mail dana, $1,450</p><ul><li><p>since Tuesday</p></li></ul>')); const html = await p.evaluate(() => window.ed.getHTML());
  await button(r, 'Optimize').click(); await p.getByText("When you press Optimize above Claude's message box").waitFor(); assert.equal((await r.calls()).length, 0);
  await r.button('Not now').click(); await r.wait(); assert.equal((await r.calls()).length, 0); assert.equal(await card(r).isVisible(), false);
  await button(r, 'Optimize').click(); await agree(r); await button(r, 'Replace my message').waitFor();
  const [call, ...rest] = await r.calls(); assert.equal(rest.length, 0);
  assert.deepEqual(JSON.parse(call.messages[0].content), { prompt: 'mail dana, $1,450\n- since Tuesday' }); assert.equal(call.messages.length, 1); assert.equal(call.model, 'claude-haiku-5-5'); assert.ok(!call.tools);
  for (const x of ['Rivera', 'Ana', 'Sales', 'Spring offer']) assert.ok(!JSON.stringify(call).includes(x), x);
  assert.ok(!('questions' in call.output_config.format.schema.properties));
  assert.deepEqual((await lines())[0], 'mail dana, $1,450', 'not replaced yet');
  assert.equal(await p.locator('.w-text').innerText(), BETTER.prompt);
  await button(r, 'Replace my message').click(); await r.wait(400);
  assert.deepEqual(await lines(), BETTER.prompt.split('\n'));
  await button(r, 'Undo').click(); await r.wait(400); assert.equal(await p.evaluate(() => window.ed.getHTML()), html, 'with its list');
  // The editor's own undo works too.
  await button(r, 'Optimize').click(); await button(r, 'Replace my message').click(); await r.wait(500); await p.evaluate(() => window.ed.commands.undo()); assert.equal(await p.evaluate(() => window.ed.getHTML()), html);
  assert.equal(await r.sent(), 0);
}));

test('a profile in the message is not sent, and stays in front', withLibrary(real, async (r) => {
  const { p } = r; await r.claude(BETTER);
  const front = `<profile>\n# Business and brand voice: Rivera Plumbing\n\n## Who signs\nAna Rivera, owner\n</profile>\n\nDo this for the business described above. Use its facts, and when you write for it, sound like it.\n\n`;
  await p.evaluate((t) => window.put(t), `${front}email dana`); await button(r, 'Optimize').click(); await agree(r); await button(r, 'Replace my message').waitFor();
  assert.deepEqual(JSON.parse((await r.calls())[0].messages[0].content), { prompt: 'email dana' });
  await p.getByText('The profile that is in your message stays in front of it.').waitFor(); await button(r, 'Replace my message').click(); await r.wait(400);
  assert.equal((await p.evaluate(() => window.lines())).join('\n'), front + BETTER.prompt);
}));

test('what was typed while Claude worked is never replaced without saying so', withLibrary(own, async (r) => {
  const { p } = r; await optimized(r, 'email dana', { delay: 60 }); await button(r, 'Stop').waitFor();
  await p.locator('.box').click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' today');
  assert.match(await message(r), /email dana today/);
  await button(r, 'Replace it anyway').waitFor(); await p.getByText('You changed your message after you pressed Optimize.').waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.className), 'box', 'the answer does not take the cursor');
  await p.keyboard.type(' please'); await r.wait(700); await button(r, 'Replace it anyway').click(); await r.wait(300); assert.match(await message(r), /email dana today please/, 'changed again, so it asks again');
  await r.wait(500); await button(r, 'Replace it anyway').click(); await r.wait(500); assert.equal(await r.box(), BETTER.prompt.replace(/\s+/g, ' '));
  await p.keyboard.type(' Thanks'); await button(r, 'Undo').click(); await p.getByText('You changed the message after that, so it was left alone.').first().waitFor(); assert.match(await r.box(), /Thanks$/);
}));

test('Stop, Keep mine and Escape leave the message as it was', withLibrary(own, async (r) => {
  const { p } = r; await optimized(r, 'email dana', { delay: 150 }); await button(r, 'Stop').click(); await p.getByText('Stopped. Your message is as it was.').first().waitFor();
  await button(r, 'Optimize').click(); await button(r, 'Stop').waitFor(); await p.keyboard.press('Escape'); await r.wait(); assert.equal(await button(r, 'Stop').count(), 0);
  await r.answer(BETTER); await button(r, 'Optimize').click(); await button(r, 'Keep mine').click(); assert.equal(await card(r).isVisible(), false);
  assert.equal(await p.evaluate(() => document.activeElement.className), 'box'); assert.equal(await message(r), 'email dana');
}));

test("Claude's version can go in the library too, and no code ever reaches the chat", withLibrary(own, async (r) => {
  const { p } = r; await optimized(r, 'email dana'); await button(r, 'Replace my message').waitFor(); await button(r, 'Add to library').click();
  assert.equal(await p.locator('#w-name').inputValue(), 'Quote follow-up'); await p.keyboard.press('Enter'); await button(r, 'Replace my message').waitFor(); await p.getByText('Added to Sales').first().waitFor();
  assert.equal((await r.prompts()).find((x) => x.title === 'Quote follow-up').body, BETTER.prompt);
  await button(r, 'Keep mine').click(); await r.answer({ ...BETTER, prompt: 'Email {{Name}} in {{City = Dayton}}, {{Tone: friendly | formal}}.' }); await button(r, 'Optimize').click(); await button(r, 'Replace my message').click(); await r.wait(500);
  assert.equal(await r.box(), 'Email [Name] in Dayton, friendly.');
}));

test('no key, errors, too much text and three at once are said in plain words, and the message stays', withLibrary(own, async (r) => {
  const { p } = r; await type(r, 'email dana'); await button(r, 'Optimize').click(); await p.getByText('This part needs your own Claude API key.').waitFor();
  const [settings] = await Promise.all([r.ctx.waitForEvent('page'), button(r, 'Open Settings').click()]); await settings.close(); await button(r, 'Close').click();
  await r.claude(BETTER); await r.answer({}, { kind: 'no-credit' }); await button(r, 'Optimize').click(); await agree(r); await p.getByText("there's no API credit left").waitFor(); await button(r, 'Open Settings').waitFor();
  for (const [kind, say] of [['offline', "Couldn't reach Claude"], ['nonsense', "Claude's answer couldn't be used"], ['no-model', "can't use Haiku"]]) { await r.answer({}, { kind }); await button(r, 'Try again').click(); await p.getByText(say).waitFor(); }
  await button(r, 'Close').click(); assert.equal(await message(r), 'email dana');
  const calls = (await r.calls()).length;
  await p.locator('.box p').evaluate((x) => { x.textContent = 'word '.repeat(13000); }); await r.wait(400); await button(r, 'Optimize').click(); await p.getByText('Claude can take up to 60,000 here. Shorten your message').waitFor();
  assert.equal((await r.calls()).length, calls); await button(r, 'Close').click();
  // Three other requests are running in this tab.
  const page = await r.ctx.newCDPSession(p), worlds = []; page.on('Runtime.executionContextCreated', ({ context }) => worlds.push(context)); await page.send('Runtime.enable'); await r.answer(BETTER, { delay: 900 });
  await page.send('Runtime.evaluate', { contextId: worlds.find((w) => w.name === 'Prompts Handled').id, expression: "window.busy = [1, 2, 3].map(() => { const c = chrome.runtime.connect({ name: 'ai' }); c.postMessage({ mode: 'improve', text: 'x' }); return c; }); 0" });
  await p.locator('.box p').evaluate((x) => { x.textContent = 'email dana'; }); await r.wait(500); await button(r, 'Optimize').click(); await p.getByText('Claude is already working on three things in this tab.').waitFor(); assert.equal(await r.sent(), 0);
}));

test('dragging moves it, is not a click, is remembered from the message box, and two presses put it back', withLibrary(own, async (r) => {
  const { p } = r; await type(r, 'hello there'); const first = await at(r), grip = p.locator('.w-grip'), g = await grip.boundingBox(), x = g.x + 16, y = g.y + 16;
  const drag = async (dx, dy) => { const b = await grip.boundingBox(); await p.mouse.move(b.x + 16, b.y + 16); await p.mouse.down(); await p.mouse.move(b.x + 16 + dx / 2, b.y + 16 + dy / 2); await p.mouse.move(b.x + 16 + dx, b.y + 16 + dy); await p.mouse.up(); await r.wait(400); };
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 2, y + 2); await p.mouse.up(); await r.wait(600); assert.deepEqual(await at(r), first, 'a shaky press');
  await drag(-300, -60); let now = await at(r); assert.ok(near(now.x, first.x - 300) && near(now.y, first.y - 60), JSON.stringify([first, now]));
  assert.equal(await p.evaluate(() => document.activeElement.className), 'box'); assert.deepEqual((await r.store()).widget, { x: -300, y: -60, below: false });
  await p.evaluate(() => { document.querySelector('.box').parentElement.style.marginTop = '200px'; }); await r.wait(500); assert.ok(near((await at(r)).y, now.y + 100), 'it goes along with the box');
  const tab = await r.newTab(); await tab.locator('.w-bar').waitFor(); const b2 = await tab.locator('.box').boundingBox(), o = await tab.locator('.w-bar').boundingBox(); assert.ok(near(o.x + o.width, b2.x + b2.width - 300), 'another tab'); await p.bringToFront();
  await drag(-3000, -3000); assert.ok(await inView(r, bar(r)), 'never off the screen');
  await drag(40, 40); assert.equal(await card(r).isVisible(), false);
  await grip.dblclick(); await r.wait(500); now = await at(r); const box = await p.locator('.box').boundingBox(); assert.ok(near(now.x + now.width, box.x + box.width) && near(box.y - now.y - now.height, 8)); assert.ok(!('widget' in await r.store()));
  await grip.focus(); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowUp'); await r.wait(500); assert.ok(near((await at(r)).x, now.x - 16)); assert.deepEqual((await r.store()).widget, { x: -16, y: -16, below: false });
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await r.wait(500); assert.ok(near((await at(r)).x, now.x)); assert.equal(await r.sent(), 0);
}));
test('a remembered place that is off the screen or broken is put right, and never goes in a backup', withLibrary({ seed: { ...seed, widget: { x: 9000, y: -9000, below: false } } }, async (r) => {
  await bar(r).waitFor(); assert.ok(await inView(r, bar(r)));
  const data = await r.sw.evaluate(async () => JSON.stringify(PLData.backupOf(await chrome.storage.local.get(null), 1))); assert.doesNotMatch(data, /widget/);
  await r.sw.evaluate(() => chrome.storage.local.set({ widget: { x: 'no', y: null } })); await r.wait(500); const b = await at(r), box = await r.p.locator('.box').boundingBox(); assert.ok(near(b.x + b.width, box.x + box.width));
}));

test('Enter never sends, held or pressed twice, and keys in the card stay out of the page', withLibrary(code, async (r) => {
  const { p } = r, keys = () => p.evaluate(() => window.keys), hold = async () => { for (let i = 0; i < 6; i++) { await p.keyboard.down('Enter'); await r.wait(40); } await p.keyboard.up('Enter'); };
  await r.claude(BETTER); await type(r, 'email dana'); let was = await keys();
  await button(r, 'Add to library').click(); await p.keyboard.type('k/ name?'); await hold(); await r.wait(300); await p.getByText('Added to Sales', { exact: true }).first().waitFor();
  assert.equal(await keys(), was, 'not one key reached the page'); assert.equal((await r.prompts()).at(-1).title, 'k/ name?');
  await button(r, 'Optimize').focus(); await p.keyboard.press('Enter'); await p.getByRole('button', { name: 'I agree, send it' }).focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  const go = button(r, 'Replace my message'); await go.waitFor(); await go.focus(); await hold(); await p.keyboard.press('Enter'); await r.wait(300); assert.equal(await r.box(), BETTER.prompt.replace(/\s+/g, ' ')); assert.equal(await r.sent(), 0);
  await button(r, 'Undo').focus(); await hold(); await p.keyboard.press('Enter'); await r.wait(300); assert.equal(await r.box(), 'email dana'); assert.equal(await r.sent(), 0); assert.equal(await keys(), was);
  await r.wait(600); await p.keyboard.press('Enter'); assert.equal(await r.sent(), 1, 'later, Enter is the person\'s own again');
}));

test('it wears light or dark like everything else, also when Claude changes', withLibrary(own, async (r) => {
  const dark = () => r.p.locator('.widget').evaluate((x) => x.classList.contains('dark'));
  await bar(r).waitFor(); assert.equal(await dark(), false);
  await r.p.evaluate(() => { document.body.style.background = '#222'; }); await r.wait(500); assert.equal(await dark(), true);
  await r.sw.evaluate(() => chrome.storage.local.set({ theme: 'light' })); await r.wait(500); assert.equal(await dark(), false);
}));
