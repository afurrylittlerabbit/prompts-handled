// The small bar above Claude's message box, on stand-in pages. The real claude.ai can differ, see docs/next.md.
const { test, before } = require('node:test'), assert = require('assert/strict'), path = require('path'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const folders = [{ id: 'f1', name: 'Sales', prompts: [{ id: 'p1', title: 'Spring offer', body: 'Write a spring offer.\n\nKeep it short.', key: null }] }, { id: 'f2', name: 'Jobs', prompts: [] }];
const seed = { voices: [{ ...BUSINESS, samples: 'Hi there, Ana here.' }], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders } }, own = { seed };
const BETTER = { kind: 'writing', business: false, title: 'Quote follow-up', prompt: 'Write a short email to Dana about the $1,450 quote.\n\nAsk what is holding it up.', note: 'I said what it should do.' };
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
const panel = (r) => r.p.locator('dialog[open]:not(.ask)'), sayBox = (r) => r.p.locator('#pl-say');
// Opens the message with a button of the bar, and waits until a second press counts again.
const press = async (r, name) => { await button(r, name).click(); await panel(r).waitFor(); await r.wait(700); };
const write = async (r) => { await button(r, 'Write it for me').click(); await agree(r); };
const inView = async (r, x) => { const b = await x.boundingBox(), { width, height } = r.p.viewportSize(); return b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height; };

test('it sits just above the message box, is only our mark until something is typed, and moves nothing on the page', withLibrary(own, async (r) => {
  await bar(r).waitFor();
  const box = await r.p.locator('.box').boundingBox(), b = await at(r);
  assert.ok(near(b.x + b.width, box.x + box.width) && near(box.y - b.y - b.height, 8), JSON.stringify([b, box]));
  assert.equal(await bar(r).getByRole('button').count(), 1); assert.ok(b.width < 45);
  await type(r, 'hi');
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
  await press(r, 'Add to library'); assert.equal(await p.locator('#pl-body').inputValue(), 'fix the login page');
}));
test('a message box without a telling name gets the bar once it is used', withLibrary({ seed, page: CODE('<textarea class=box rows=1 placeholder="Describe a task"></textarea>') }, async (r) => {
  await r.claude(BETTER); await r.wait(400); assert.equal(await bar(r).isVisible(), false);
  await type(r, 'fix it\nnow'); await press(r, 'Optimize'); await write(r); await button(r, 'Save and replace my message').click(); await r.wait(500);
  assert.equal(await message(r), BETTER.prompt); await button(r, 'Undo').click(); await r.wait(400);
  assert.equal(await message(r), 'fix it\nnow');
}));

test('no room above: it goes below, and it is always on the screen', withLibrary({ ...own, size: [700, 420] }, async (r) => {
  await r.p.evaluate(() => { const b = document.querySelector('.box'); document.body.style.display = 'block'; document.querySelector('h1').remove(); b.style.width = '600px'; }); await r.wait(500);
  const box = await r.p.locator('.box').boundingBox(), b = await at(r); assert.ok(near(b.y, box.y + box.height + 8), JSON.stringify([b, box]));
  await r.p.locator('.box').evaluate((x) => { x.style.minHeight = '390px'; }); await r.wait(500); assert.ok(await inView(r, bar(r)));
  await type(r, 'hello'); await press(r, 'Add to library'); await button(r, 'Save and replace my message').click(); await button(r, 'Undo').waitFor(); await r.wait(); assert.ok(await inView(r, card(r)));
}));

test('our mark opens the library, like the toolbar icon, and the cursor goes back to the chat', withLibrary(own, async (r) => {
  const { p } = r; await bar(r).waitFor(); await p.locator('.box').click();
  await bar(r).getByRole('button', { name: 'Open your prompts' }).click(); await p.locator('#pl-find').waitFor(); assert.equal(await p.evaluate(() => document.getElementById('prompt-library-host').shadowRoot.activeElement.id), 'pl-find');
  await p.keyboard.press('Escape'); await bar(r).waitFor(); assert.equal(await p.evaluate(() => document.activeElement.className), 'box');
  // With the keyboard, pressed twice and held: nothing in the library is used.
  await bar(r).getByRole('button').focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await r.wait(200); for (let i = 0; i < 5; i++) { await p.keyboard.down('Enter'); await r.wait(40); } await p.keyboard.up('Enter');
  await r.wait(300); assert.ok(await p.locator('#pl-find').isVisible()); assert.equal(await r.box(), '');
  await p.keyboard.press('Escape'); await r.wait(600); assert.equal(await p.evaluate(() => document.activeElement.className), 'box', 'not on the bar, which was hidden'); assert.equal(await r.sent(), 0);
}));

test('add to library opens the usual screen with every line in it, and nothing is saved until Save', withLibrary(own, async (r) => {
  const { p } = r;
  await type(r, 'write a reminder'); await p.keyboard.press('Shift+Enter'); await p.keyboard.press('Shift+Enter'); await p.keyboard.type('for Saturday'); await r.wait(); const typed = await message(r);
  await press(r, 'Add to library'); assert.match(await p.locator('#pl-body').inputValue(), /^write a reminder\s+for Saturday$/); assert.equal((await r.prompts()).length, 1);
  await p.locator('#pl-title').fill('Saturday reminder'); await p.getByLabel('Folder').selectOption({ label: 'Jobs' }); await button(r, 'Save').click(); await p.getByText('Saved in Jobs').waitFor();
  const [saved] = (await r.store()).library.folders[1].prompts; assert.equal(saved.title, 'Saturday reminder'); assert.match(saved.body, /^write a reminder\s+for Saturday$/);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await bar(r).waitFor(); assert.equal(await message(r), typed); assert.equal(await p.evaluate(() => document.activeElement.className), 'box');
  // The same text again: the saved prompt, and no second one.
  await press(r, 'Add to library'); await p.getByText("You already have this prompt. It's in Jobs.").waitFor(); assert.equal(await p.locator('#pl-title').inputValue(), 'Saturday reminder');
  await p.keyboard.press('Escape'); assert.equal(await p.getByText('Not finished').count(), 0); assert.equal((await r.prompts()).length, 2);
}));
test('add to library keeps a list and very long text', withLibrary(real, async (r) => {
  const { p } = r, add = async () => { await r.wait(500); await press(r, 'Add to library'); await button(r, 'Save').click(); await p.getByText('Saved in Sales').waitFor(); const { body } = (await r.prompts()).at(-1); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await bar(r).waitFor(); return body; };
  const long = `First\n\n${'a long line. '.repeat(9000)}\nLast`; await p.evaluate((t) => window.put(t), long); assert.equal(await add(), long);
  await p.evaluate(() => window.ed.commands.setContent('<p>Do this:</p><ul><li><p>one</p></li><li><p>two</p></li></ul><ol><li><p>three</p></li></ol><p></p><p>End</p>')); assert.equal(await add(), 'Do this:\n- one\n- two\n1. three\n\nEnd');
}));
// "Use what's in Claude's message box", on a new prompt: the same box and the same text as the bar. Gives back what is in the prompt then.
const useBox = async (r) => { await r.open(); await r.button('New prompt').first().click(); await button(r, "Use what's in Claude's message box").click(); await r.wait(); return r.p.locator('#pl-body').inputValue(); };
test("use what's in the message box keeps a list and its lines, the same as the bar", withLibrary(real, async (r) => {
  const { p } = r, html = () => p.evaluate(() => window.ed.getHTML());
  await p.evaluate(() => window.ed.commands.setContent('<p>Title: mail dana</p><ul><li><p>since Tuesday</p></li><li><p>leak</p></li></ul><p></p><ol><li><p>call</p></li></ol><p>End</p>')); const was = await html(); await r.wait(500);
  const got = await useBox(r); assert.equal(got, 'Title: mail dana\n- since Tuesday\n- leak\n\n1. call\nEnd'); assert.equal(await p.locator('#pl-title').inputValue(), '');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await bar(r).waitFor(); await r.wait(600); await press(r, 'Add to library'); assert.equal(await p.locator('#pl-body').inputValue(), got);
  assert.equal(await html(), was); assert.equal(await r.sent(), 0);
  // A profile in front is taken off.
  await p.evaluate(() => window.ed.commands.setContent('<p>&lt;profile&gt;</p><p># Persona: Beth</p><p>&lt;/profile&gt;</p><p></p><p>email dana</p>')); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await bar(r).waitFor(); await r.wait(600); assert.equal(await useBox(r), 'email dana');
}));
test("use what's in the message box takes the message, not a longer text that is open beside it", withLibrary({ seed, page: CODE(EDIT).replace('<p style=', '<div id=paper contenteditable=true aria-label="Document"><p>A long document about something else, with many more words than the message.</p></div><p style=') }, async (r) => {
  const { p } = r, none = "Claude's message box is empty. Type or paste your prompt here instead.";
  await type(r, 'fix the login page'); await p.locator('#paper').click(); assert.equal(await useBox(r), 'fix the login page'); assert.equal(await message(r), 'fix the login page');
  await p.reload(); await bar(r).waitFor(); assert.equal(await useBox(r), '', 'an empty message box, not the document'); await p.getByText(none).first().waitFor(); assert.equal(await r.sent(), 0);
}));
test("use what's in the message box still works where the bar finds no box", withLibrary({ seed, page: '<!doctype html><title>x</title><textarea rows=2>short</textarea><textarea rows=2>email dana\n\nabout the quote</textarea>' }, async (r) => {
  const { p } = r; assert.equal(await bar(r).isVisible(), false); assert.equal(await useBox(r), 'email dana\n\nabout the quote');
  // And when insert.js doesn't answer at all.
  await p.reload(); await r.wait(500); await p.evaluate(() => { const [a, b] = document.querySelectorAll('textarea'); a.remove(); b.setAttribute('aria-label', 'Prompt'); addEventListener('prompt-library:find', (e) => e.stopImmediatePropagation(), true); }); assert.equal(await useBox(r), 'email dana\n\nabout the quote');
  await p.reload(); await r.wait(500); await p.evaluate(() => document.querySelectorAll('textarea').forEach((x) => x.remove())); assert.equal(await useBox(r), ''); await p.getByText("Claude's message box is empty.").first().waitFor();
}));
test('nothing is kept before someone new agreed to it', withLibrary({}, async (r) => {
  const { p } = r, kept = async () => JSON.stringify(await r.store()).includes('my very first prompt'); await type(r, 'my very first prompt');
  await button(r, 'Add to library').dblclick(); await r.button('Not now').waitFor(); assert.equal(await panel(r).count(), 0); await r.wait(1800); assert.equal(await kept(), false, 'not as an unfinished prompt either');
  await r.button('Not now').click(); await r.wait(); assert.equal(await panel(r).count(), 0); assert.equal(await message(r), 'my very first prompt');
  await button(r, 'Optimize').click(); await r.button('I agree, start').click(); await p.getByText('Tell Claude what you need').waitFor(); await r.wait(2000); assert.equal(await kept(), true); assert.equal(await r.sent(), 0);
}));
test('the toolbar button never opens the library over the first question, and works as always without it', withLibrary({}, async (r) => {
  const { p } = r, yes = r.button('I agree, start'), asks = async (why) => { await r.wait(600); assert.equal(await panel(r).count(), 0, why); assert.ok(await yes.isVisible()); };
  // What background.js sends, to this tab. A fresh install has opened one of its own. `stay`: pressed on another tab.
  await p.evaluate(() => { document.title = 'This tab'; });
  const toolbar = (more = {}) => r.sw.evaluate(async (m) => { const [tab] = await chrome.tabs.query({ url: 'https://claude.ai/*', title: 'This tab' }); await chrome.tabs.sendMessage(tab.id, { type: 'open-library', ...m }); }, more);
  await r.claude(BETTER); await type(r, 'write a reminder'); await button(r, 'Optimize').click(); await yes.waitFor();
  await toolbar(); await asks('the library opened over the question'); await toolbar(); await asks('pressed again'); await toolbar({ stay: true }); await asks('pressed on another tab');
  await p.keyboard.press('Escape'); await yes.waitFor({ state: 'hidden' }); await r.wait(); assert.equal(await panel(r).count(), 0); assert.equal(await message(r), 'write a reminder');
  // No question yet: it opens the library, which asks by itself. A second press closes both.
  await toolbar(); await yes.waitFor(); assert.equal(await panel(r).count(), 1); await toolbar(); await yes.waitFor({ state: 'hidden' }); assert.equal(await panel(r).count(), 0);
  await button(r, 'Optimize').click(); await yes.waitFor(); await toolbar(); await asks('asked a second time');
  await yes.click(); await panel(r).waitFor(); assert.equal(await sayBox(r).inputValue(), 'write a reminder'); assert.equal(await message(r), 'write a reminder'); assert.equal(await r.sent(), 0);
  await toolbar({ stay: true }); await r.wait(); assert.equal(await panel(r).count(), 1); await toolbar(); await panel(r).waitFor({ state: 'hidden' }); await toolbar(); await panel(r).waitFor(); assert.equal(await yes.count(), 0);
}));

test('optimize opens the create screen with the message in it, and sends nothing until asked. Pressed again, it goes back there', withLibrary(own, async (r) => {
  const { p } = r; await r.claude(BETTER); await type(r, 'email dana');
  await button(r, 'Optimize').dblclick(); await p.getByText('Tell Claude what you need').waitFor(); await r.wait(700); assert.ok(await panel(r).isVisible(), 'the second click closed nothing');
  assert.equal(await sayBox(r).inputValue(), 'email dana'); assert.equal(await p.getByRole('button', { name: 'I agree, send it' }).count(), 0);
  await sayBox(r).press('End'); await p.keyboard.type(' about the quote'); await p.keyboard.press('Escape'); await p.getByText('You started a message to Claude').waitFor(); await p.keyboard.press('Escape');
  await press(r, 'Optimize'); assert.equal(await sayBox(r).inputValue(), 'email dana about the quote', 'the one from before'); assert.equal((await r.calls()).length, 0);
  // Also after a refresh, when Claude kept the message.
  await r.wait(1700); await p.reload(); await bar(r).waitFor(); await type(r, 'email dana'); await press(r, 'Optimize'); assert.equal(await sayBox(r).inputValue(), 'email dana about the quote');
  await button(r, 'Write it for me').click(); await p.getByText('When you press Optimize or Add to library above').waitFor(); assert.equal((await r.calls()).length, 0); await agree(r); await button(r, 'Save and replace my message').waitFor();
  const [call, ...rest] = await r.calls(), sent = JSON.parse(call.messages[0].content); assert.equal(rest.length, 0); assert.match(JSON.stringify(sent), /email dana about the quote/); assert.match(JSON.stringify(sent), /Rivera Plumbing/); assert.doesNotMatch(JSON.stringify(call), /Ana/);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await press(r, 'Optimize'); assert.equal(await p.locator('#pl-title').inputValue(), BETTER.title, 'what Claude wrote is still there');
  await p.keyboard.press('Escape'); assert.equal(await p.locator('.row').filter({ hasText: 'Continue' }).count(), 1, 'no copies'); await p.keyboard.press('Escape');
  await p.locator('.box').click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' today'); await press(r, 'Optimize'); assert.equal(await sayBox(r).inputValue(), 'email dana today', 'another message is another prompt'); assert.equal(await r.sent(), 0);
}));
test('without a key the create screen says what it needs, and the message is kept', withLibrary(own, async (r) => {
  const { p } = r; await type(r, 'email dana'); await press(r, 'Optimize'); await p.getByText('This part needs your own Claude API key.').waitFor();
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await r.claude(BETTER); await press(r, 'Optimize'); assert.equal(await sayBox(r).inputValue(), 'email dana'); assert.equal(await message(r), 'email dana');
}));

test('Replace my message takes its place, and Undo brings it back with its list', withLibrary(real, async (r) => {
  const { p } = r, lines = () => p.evaluate(() => window.lines()), html = () => p.evaluate(() => window.ed.getHTML()); await r.claude(BETTER);
  await p.evaluate(() => window.ed.commands.setContent('<p>mail dana, $1,450</p><ul><li><p>since Tuesday</p></li></ul>')); const was = await html();
  await r.wait(500); await press(r, 'Optimize'); assert.equal(await sayBox(r).inputValue(), 'mail dana, $1,450\n- since Tuesday'); await write(r); await button(r, 'Save and replace my message').waitFor(); assert.equal(await html(), was, 'not replaced yet');
  await button(r, 'Save').click(); await p.getByText('Saved in Sales').waitFor(); await button(r, 'Replace my message').click(); await p.getByText('Your message was replaced.').first().waitFor(); assert.equal(await panel(r).count(), 0);
  assert.deepEqual(await lines(), BETTER.prompt.split('\n')); assert.equal((await r.prompts()).at(-1).body, BETTER.prompt);
  await button(r, 'Undo').click(); await p.getByText('Your own message is back.').first().waitFor(); assert.equal(await html(), was);
  // The same with the keyboard, and the editor's own undo.
  await r.wait(600); await press(r, 'Optimize'); await write(r).catch(() => {}); await button(r, 'Save and replace my message').waitFor(); await p.keyboard.press('Control+Enter'); await p.getByText('Your message was replaced.').first().waitFor();
  await p.evaluate(() => window.ed.commands.undo()); assert.equal(await html(), was); await button(r, 'Undo').click(); await p.getByText('You changed the message after that, so it was left alone.').first().waitFor(); assert.equal(await html(), was); assert.equal(await r.sent(), 0);
}));
for (const [way, page] of [['the editor', () => real.page], ['typing', () => null]]) test(`a prompt that replaced the message gives way to the next one, and the message itself never does (${way})`, withLibrary({ seed: { ...seed, voices: [], voiceId: null }, get page() { return page(); } }, async (r) => {
  const { p } = r, SPRING = folders[0].prompts[0].body, text = async () => (await message(r)).trim();
  const use = async () => { await r.wait(600); await r.open(); await p.locator('.row').filter({ hasText: 'Spring offer' }).first().click(); await r.wait(600); };
  const swap = async (name) => { await button(r, name).click(); await r.wait(500); await p.getByText('Your message was replaced.').first().waitFor(); };
  const undo = async () => { await button(r, 'Undo').click(); await r.wait(500); await p.getByText('Your own message is back.').first().waitFor(); };
  const empty = async () => { await p.locator('.box').click(); await p.keyboard.press('Control+A'); await p.keyboard.press('Backspace'); await r.wait(); };
  await r.claude(BETTER); await type(r, 'hello there'); await press(r, 'Optimize'); await write(r); await swap('Save and replace my message'); assert.equal(await text(), BETTER.prompt);
  await use(); assert.equal(await text(), SPRING, 'the next prompt takes its place');
  // That was one of our prompts. Replaced and brought back, it still is.
  await r.answer({ ...BETTER, title: 'Another', prompt: 'Another prompt.' }); await r.wait(600); await press(r, 'Optimize'); await button(r, 'Write it for me').click(); await swap('Save and replace my message'); assert.equal(await text(), 'Another prompt.');
  await undo(); assert.equal(await text(), SPRING); await use(); assert.equal(await text(), SPRING, 'not there twice');
  // The person's own words come back, and stay. Also when the prompt that took their place had the same words.
  await empty(); await type(r, 'my own words'); await press(r, 'Add to library'); await swap('Save and replace my message'); await undo();
  await use(); assert.match(await text(), /^my own words\n+Write a spring offer\./);
  await empty(); await type(r, 'hello again'); await r.answer({ ...BETTER, title: 'Third', prompt: 'A third prompt.' }); await press(r, 'Optimize'); await button(r, 'Write it for me').click(); await swap('Save and replace my message'); await undo();
  await use(); assert.match(await text(), /^hello again\n+Write a spring offer\./);
  // Changed by hand after it was replaced: left alone.
  await empty(); await type(r, 'one more'); await r.answer({ ...BETTER, title: 'Fourth', prompt: 'A fourth prompt.' }); await press(r, 'Optimize'); await button(r, 'Write it for me').click(); await swap('Save and replace my message');
  await p.keyboard.press('Control+End'); await p.keyboard.type(' Mine.'); await use(); assert.match(await text(), /^A fourth prompt\. Mine\.\n+Write a spring offer\./); assert.equal(await r.sent(), 0);
}));
test('a message that changed in the meantime is never replaced', withLibrary(own, async (r) => {
  const { p } = r, put = (text) => p.locator('.box p').first().evaluate((x, t) => { x.textContent = t; }, text); await type(r, 'email dana'); await press(r, 'Add to library');
  await button(r, 'Save and replace my message').waitFor(); await put('something newer'); await button(r, 'Save and replace my message').click(); await p.getByText('The message in the chat had changed').waitFor();
  assert.match(await r.box(), /^something newer .*email dana$/); await r.wait(600);
  // Known before the press: then the button says so, and it is an ordinary prompt.
  await p.locator('.box').evaluate((b) => { b.innerHTML = '<p>email bob</p>'; }); await r.wait(500); await press(r, 'Add to library'); await p.keyboard.press('Escape'); await put('email bob soon'); await p.keyboard.press('Enter'); await button(r, 'Save and put in chat').waitFor(); assert.equal(await p.getByText('replace my message').count(), 0);
  // And the other way around: a button that said "put in chat" doesn't replace.
  await put('email bob'); await button(r, 'Save and put in chat').click(); await r.wait(500); assert.match(await r.box(), /^email bob .*email bob$/); assert.equal(await r.sent(), 0);
}));
test('variables that are still empty stop it once, and a double press replaces nothing', withLibrary(own, async (r) => {
  const { p } = r; await type(r, 'email dana'); await r.claude({ ...BETTER, prompt: 'Email {{Name}}.' }); await press(r, 'Optimize'); await write(r); await button(r, 'Fill in the variables').click();
  await button(r, 'Save and replace my message').dblclick(); await p.getByText('Still empty: Name').waitFor(); await r.wait(300); assert.equal(await message(r), 'email dana'); await r.wait(500);
  await button(r, 'Replace it anyway').waitFor(); await p.locator('.field').fill('Dana'); await button(r, 'Save and replace my message').click(); await r.wait(500); assert.equal(await r.box(), 'Email Dana.');
}));
test('a profile in the message is not sent, and the one that goes with the prompt takes its place', withLibrary(real, async (r) => {
  const { p } = r; await r.claude({ ...BETTER, business: true });
  await p.evaluate((t) => window.put(t), `<profile>\n# Business and brand voice: Old Name Plumbing\n\n## Who signs\nAna Rivera, owner\n</profile>\n\nDo this for the business described above. Use its facts, and when you write for it, sound like it.\n\nemail dana`); await r.wait(500);
  await press(r, 'Optimize'); assert.equal(await sayBox(r).inputValue(), 'email dana'); await write(r); await button(r, 'Save and replace my message').click(); await r.wait(500);
  const [call] = await r.calls(); assert.doesNotMatch(JSON.stringify(call), /Old Name|Ana Rivera/); const now = (await p.evaluate(() => window.lines())).join('\n'); assert.doesNotMatch(now, /Old Name/); assert.match(now, /Rivera Plumbing/); assert.equal(now.match(/<profile>/g).length, 1); assert.ok(now.endsWith(BETTER.prompt));
  await p.evaluate(() => window.put('<profile>\n# Persona: Beth\n</profile>')); await r.wait(500); await button(r, 'Optimize').click(); await p.getByText('Type your prompt in the chat first.').first().waitFor(); assert.equal(await panel(r).count(), 0);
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
  await drag(40, 40); assert.equal(await panel(r).count(), 0);
  await grip.dblclick(); await r.wait(500); now = await at(r); const box = await p.locator('.box').boundingBox(); assert.ok(near(now.x + now.width, box.x + box.width) && near(box.y - now.y - now.height, 8)); assert.ok(!('widget' in await r.store()));
  await grip.focus(); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowUp'); await r.wait(500); assert.ok(near((await at(r)).x, now.x - 16)); assert.deepEqual((await r.store()).widget, { x: -16, y: -16, below: false });
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await r.wait(500); assert.ok(near((await at(r)).x, now.x)); assert.equal(await r.sent(), 0);
}));
test('a remembered place that is off the screen or broken is put right, and never goes in a backup', withLibrary({ seed: { ...seed, widget: { x: 9000, y: -9000, below: false } } }, async (r) => {
  await bar(r).waitFor(); assert.ok(await inView(r, bar(r)));
  const data = await r.sw.evaluate(async () => JSON.stringify(PLData.backupOf(await chrome.storage.local.get(null), 1))); assert.doesNotMatch(data, /widget/);
  await r.sw.evaluate(() => chrome.storage.local.set({ widget: { x: 'no', y: null } })); await r.wait(500); const b = await at(r), box = await r.p.locator('.box').boundingBox(); assert.ok(near(b.x + b.width, box.x + box.width));
}));

test('Enter never sends, held or pressed twice, and keys in the library stay out of the page', withLibrary(code, async (r) => {
  const { p } = r, keys = () => p.evaluate(() => window.keys), hold = async () => { for (let i = 0; i < 6; i++) { await p.keyboard.down('Enter'); await r.wait(40); } await p.keyboard.up('Enter'); };
  await r.claude(BETTER); await type(r, 'email dana'); const was = await keys();
  // Add: the same Enter, or a second one, doesn't end up in the text.
  await button(r, 'Add to library').focus(); await hold(); await r.wait(100); await p.keyboard.press('Enter'); await r.wait(700); assert.equal(await p.locator('#pl-body').inputValue(), 'email dana'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await bar(r).waitFor(); await r.wait(600);
  await button(r, 'Optimize').focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await r.wait(700); assert.equal(await p.getByRole('button', { name: 'I agree, send it' }).count(), 0, 'nothing was asked of Claude'); assert.equal(await sayBox(r).inputValue(), 'email dana');
  await p.keyboard.press('Enter'); await p.getByRole('button', { name: 'I agree, send it' }).focus(); await p.keyboard.press('Enter');
  const go = button(r, 'Save and replace my message'); await go.waitFor(); await go.focus(); await hold(); await p.keyboard.press('Enter'); await r.wait(300); assert.equal(await r.box(), BETTER.prompt.replace(/\s+/g, ' ')); assert.equal(await r.sent(), 0);
  await button(r, 'Undo').focus(); await hold(); await p.keyboard.press('Enter'); await r.wait(300); assert.equal(await r.box(), 'email dana'); assert.equal(await r.sent(), 0); assert.equal(await keys(), was, 'not one key reached the page');
  await r.wait(600); await p.keyboard.press('Enter'); assert.equal(await r.sent(), 1, 'later, Enter is the person\'s own again');
}));

test('it wears light or dark like everything else, also when Claude changes', withLibrary(own, async (r) => {
  const dark = () => r.p.locator('.widget').evaluate((x) => x.classList.contains('dark'));
  await bar(r).waitFor(); assert.equal(await dark(), false);
  await r.p.evaluate(() => { document.body.style.background = '#222'; }); await r.wait(500); assert.equal(await dark(), true);
  await r.sw.evaluate(() => chrome.storage.local.set({ theme: 'light' })); await r.wait(500); assert.equal(await dark(), false);
}));

test('from the chat and back with everything at once: Optimize, a thinking level, Grill me, Replace, Undo', withLibrary(own, async (r) => {
  const { p } = r, asks = (reply, prompt, folder) => r.answer({ reply, suggest: '', finished: false, changed: !!prompt, title: prompt ? 'Quote follow-up' : '', business: true, prompt, folder });
  await type(r, 'email dana about the quote'); await r.claude(BETTER); await r.sw.evaluate(() => KeyStore.agree()); await asks('What should Dana do after reading it?', '', 'Clutter'); await press(r, 'Optimize');
  await p.locator('#pl-level').click(); await p.getByRole('button', { name: /^High/ }).click(); await r.wait(600); assert.equal(await sayBox(r).inputValue(), 'email dana about the quote'); assert.equal((await r.calls()).length, 0);
  await button(r, 'Grill me').click(); await p.getByText('What should Dana do after reading it?').waitFor(); await r.wait(600);
  let sent = (await r.calls()).at(-1); assert.equal(sent.output_config.effort, 'high'); assert.match(sent.system, /grill them/); assert.doesNotMatch(JSON.stringify(sent), /Sales|Jobs/, 'no folder names'); assert.equal(JSON.parse(sent.messages[0].content).talk[0].text, 'email dana about the quote');
  await asks('Done. Anything it should never promise?', 'Write to Dana and ask her to call.', 'Clutter'); await sayBox(r).fill('call me'); await p.keyboard.press('Enter'); await p.getByText('Anything it should never promise?').waitFor(); assert.equal(await message(r), 'email dana about the quote');
  await r.wait(600); await button(r, 'Save and replace my message').click(); await p.getByText('Your message was replaced.').first().waitFor(); assert.match(await message(r), /Write to Dana and ask her to call\.$/); assert.doesNotMatch(await message(r), /about the quote/);
  const { library } = await r.store(); assert.deepEqual(library.folders.map((f) => [f.name, f.prompts.length]), [['Sales', 2], ['Jobs', 0]], 'no folder was made');
  await button(r, 'Undo').click(); await r.wait(400); assert.equal(await message(r), 'email dana about the quote'); assert.equal(await r.sent(), 0);
}));
