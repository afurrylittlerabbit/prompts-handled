// Using and making prompts, the way a busy owner does. No Claude features here.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const own = { seed: { voices: [BUSINESS], voiceId: 'v1' } };

test('first use: agree, add the business, use a starter prompt', withLibrary({}, async (r) => {
  const { p } = r;
  await r.open();
  await r.button('Add a profile').last().click();
  for (const [k, v] of Object.entries({ name: 'Rivera Plumbing', signer: 'Ana Rivera, owner', why: 'We finish in one day' })) await p.locator(`#pl-voice-${k}`).fill(v);
  await p.keyboard.press('Control+s'); await r.wait(400);
  await p.keyboard.press('Enter'); await r.wait();
  await p.keyboard.type('Dana'); await p.keyboard.press('Control+Enter'); await r.wait(700);
  assert.match(await p.locator('.warn').innerText(), /^Still empty: Job/);
  assert.equal(await r.box(), '', 'nothing goes in while a blank is empty');
  await p.keyboard.type('a new water heater'); await p.keyboard.press('Control+Enter'); await r.wait(700);
  const box = await r.box();
  for (const x of ['Business and brand voice: Rivera Plumbing', 'We finish in one day', 'email to Dana', 'quote for a new water heater', 'Sign it from Ana Rivera, owner']) assert.ok(box.includes(x), x);
  assert.equal(await r.sent(), 0);
}));

test('typing looks for a prompt and never runs one', withLibrary(own, async (r) => {
  await r.open();
  await r.p.keyboard.type('review'); await r.wait();
  assert.equal(await r.p.locator('#pl-find').inputValue(), 'review');
  assert.equal(await r.box(), '');
  assert.equal(await r.p.locator('.row.sel .title').innerText(), 'Answer a review');
}));

test('Enter twice never sends the message', withLibrary({ seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: [{ id: 'a', title: 'No blanks', body: 'Say hello.', key: null }] }] } } }, async (r) => {
  await r.open();
  await r.p.keyboard.press('Enter'); await r.wait(140); await r.p.keyboard.press('Enter'); await r.wait(700);
  assert.match(await r.box(), /Say hello\.$/);
  assert.equal(await r.sent(), 0);
}));

test('a second prompt replaces the first, but never words the person typed', withLibrary(own, async (r) => {
  const { p } = r, put = async (name) => { await r.open(); await p.locator('#pl-find').fill('follow up'); await p.keyboard.press('Enter'); await r.wait(); await p.keyboard.type(name); await p.keyboard.press('Enter'); await p.keyboard.type('roof'); await p.keyboard.press('Control+Enter'); await r.wait(800); };
  await put('Dana'); await put('Bo');
  assert.ok(!(await r.box()).includes('Dana') && (await r.box()).includes('Bo'));
  await p.keyboard.type(' My own words.'); await put('Cy');
  for (const x of ['Bo', 'My own words.', 'Cy']) assert.ok((await r.box()).includes(x), x);
}));

test('words become a variable by selecting them, and the next customer starts empty', withLibrary(own, async (r) => {
  const { p } = r;
  await r.open(); await r.button('New prompt').first().click(); await r.wait();
  await p.locator('#pl-body').fill('Email Dana about Dana and the roof in Dayton.');
  await p.locator('#pl-body').evaluate((e) => { const i = e.value.indexOf('Dana'); e.focus(); e.setSelectionRange(i, i + 4); });
  await r.button('Create a variable').click(); await r.wait(); await p.keyboard.type('Customer'); await p.keyboard.press('Enter'); await r.wait();
  assert.equal(await p.locator('#pl-body').inputValue(), 'Email {{Customer}} about {{Customer}} and the roof in Dayton.');
  assert.deepEqual(await r.blanks(), ['Dana']);
  await p.keyboard.press('Control+Enter'); await r.wait(900);
  assert.match(await r.box(), /Email Dana about Dana and the roof in Dayton\.$/);
  await r.open(); await p.keyboard.type('dayton'); await r.wait(); await p.keyboard.press('Enter'); await r.wait();
  assert.deepEqual(await r.blanks(), [''], "Dana must not go to the next customer");
}));

test('a prompt with its business switched off goes in without it', withLibrary(own, async (r) => {
  await r.open(); await r.p.keyboard.press('Enter'); await r.wait();
  await r.p.locator('#pl-include').uncheck();
  await r.p.keyboard.press('Control+s'); await r.wait(500);
  assert.equal((await r.prompts())[0].business, false);
}));

test('the wrong business is noticed', withLibrary({ seed: { voices: [BUSINESS, { ...BUSINESS, id: 'v2', name: 'Kestrel Law' }], voiceId: 'v1' } }, async (r) => {
  await r.open(); await r.p.keyboard.press('Enter'); await r.wait();
  await r.p.keyboard.type('Kestrel Law'); await r.p.keyboard.press('Enter'); await r.p.keyboard.type('roof'); await r.p.keyboard.press('Control+Enter'); await r.wait();
  assert.match(await r.p.locator('.warn').innerText(), /This is for Rivera Plumbing, but you typed "Kestrel Law"/);
}));

test('an unfinished prompt and its answers survive a refresh', withLibrary(own, async (r) => {
  const { p } = r;
  await r.open(); await p.keyboard.press('Enter'); await r.wait(); await p.keyboard.type('Dana'); await r.wait(1900);
  await p.reload(); await r.wait(600); await r.open(); await p.keyboard.press('Enter'); await r.wait();
  assert.equal((await r.blanks())[0], 'Dana');
}));

test('a deleted prompt comes back with Undo', withLibrary(own, async (r) => {
  await r.open(); await r.p.keyboard.press('Enter'); await r.wait();
  await r.button('More').click(); await r.button('Delete this prompt').click(); await r.button('Delete prompt').click(); await r.wait(500);
  assert.equal((await r.prompts()).length, 2);
  await r.button('Undo').click(); await r.wait(500);
  assert.equal((await r.prompts()).length, 3);
}));

test('a library from 1.7.1 keeps every prompt, and its old codes are changed once', withLibrary({ seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 1, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'Mine', prompts: [{ id: 'a', title: 'Old', body: 'For {{Customer name}}: {{Topic}}', key: 'Alt+Digit1' }, { id: 'b', title: 'Voice', body: '{{Voice}}\n\n{{Topic}}', key: null }] }] } } }, async (r) => {
  await r.open();
  const { library } = await r.store();
  assert.equal(library.version, 2);
  assert.deepEqual(library.folders[0].prompts.map((x) => [x.id, x.title, x.key, x.body]), [['a', 'Old', 'Alt+Digit1', 'For {{Business name}}: {{Topic}}'], ['b', 'Voice', null, '{{Voice}}\n\n{{Topic}}']]);
}));

// Twenty-five folders, each with one prompt.
const many = { seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders: Array.from({ length: 25 }, (_, i) => ({ id: `f${i}`, name: `Folder ${i + 1}`, prompts: [{ id: `p${i}`, title: `Prompt ${i + 1}`, body: 'Say hello.', key: null }] })) } } };
// The part of something a person can really see: nothing cut off by a scrolling area or by the panel.
const inView = (el) => el.evaluate((e) => { const a = e.getBoundingClientRect(), hit = (y) => { const x = e.getRootNode().elementFromPoint(a.left + 12, y); return x === e || e.contains(x); }; return hit(a.top + 3) && hit(a.bottom - 3); });
const always = ['All prompts 25', 'New folder', 'Organize with Claude', 'Back up now', 'Restore', /^Opens with/, 'Settings'];

for (const [name, size] of [['a normal window', [1440, 900]], ['a small laptop', [1280, 600]], ['a narrow window', [620, 860]]]) test(`many folders never push the options away, in ${name}`, withLibrary({ ...many, size }, async (r) => {
  const { p } = r, rail = p.getByRole('navigation', { name: 'Folders' }), find = (n) => rail.getByRole('button', { name: n, exact: typeof n === 'string' });
  const places = async () => { const all = []; for (const n of always) { assert.ok(await inView(find(n)), `${n} can be seen`); all.push((await find(n).boundingBox()).y); } return all; };
  await r.open();
  const before = await places();
  await find('Folder 2 1').hover(); await p.mouse.wheel(0, 3000); await r.wait();
  assert.ok(await inView(find('Folder 25 1')), 'the wheel reaches the last folder');
  assert.deepEqual(await places(), before, 'nothing else moves');
  assert.ok(await rail.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight), 'only the folders scroll');
}));

test('the folder list stays where it was scrolled to', withLibrary(many, async (r) => {
  const { p } = r, rail = p.getByRole('navigation', { name: 'Folders' }), find = (n) => rail.getByRole('button', { name: n, exact: true });
  await r.open();
  await find('Folder 2 1').hover(); await p.mouse.wheel(0, 3000); await r.wait();
  const y = (await find('Folder 23 1').boundingBox()).y;
  await find('Folder 23 1').click(); await r.wait();
  assert.equal((await find('Folder 23 1').boundingBox()).y, y, 'after picking a folder');
  await p.keyboard.press('Enter'); await r.wait(900); await r.open();
  assert.equal((await find('Folder 23 1').boundingBox()).y, y, 'after using a prompt and coming back');
  await find('New folder').click(); await p.keyboard.type('Spring offers'); await p.keyboard.press('Enter'); await r.wait();
  assert.ok(await inView(find('Spring offers 0')), 'a new folder can be seen at once');
}));

// What the library hands to Claude's message box, exactly, and what a plain text box gets from Ctrl+V.
const handed = (p) => p.evaluate(() => { window.handed = []; document.addEventListener('prompt-library:insert', (e) => window.handed.push(JSON.parse(e.detail).text)); });
const pasted = async (r) => { const t = await r.ctx.newPage(); await t.setContent('<textarea></textarea>'); await t.locator('textarea').focus(); await t.keyboard.press('Control+v'); const text = await t.locator('textarea').inputValue(); await t.close(); await r.p.bringToFront(); return text; };
const copyIcon = (r) => r.button('Copy the prompt', { exact: true });

test('the logo is read out once, and the home footer stays on one line in the narrowest window that shows it', withLibrary({ ...own, size: [761, 860] }, async (r) => {
  await r.open();
  const foot = r.p.locator('.foot'), logo = foot.getByRole('img', { name: 'Prompts Handled', exact: true });
  assert.equal(await logo.count(), 1);
  assert.equal((await foot.ariaSnapshot()).match(/Prompts Handled/g).length, 1);
  const [f, l, hint] = await Promise.all([foot, logo, foot.locator('.hint').last()].map((x) => x.boundingBox()));
  assert.ok(f.height < 60, `the footer is ${f.height} high`); assert.ok(l.x > hint.x + hint.width, 'nothing touches the logo');
}));

test('the copy icon copies exactly what Put in chat sends, and changes nothing else', withLibrary(own, async (r) => {
  const { p } = r;
  await handed(p); await r.open(); await p.keyboard.press('Enter'); await r.wait();
  await p.keyboard.type('Dana'); await p.keyboard.press('Enter'); await p.keyboard.type('a new water heater');
  assert.equal(await copyIcon(r).getAttribute('title'), 'Copy the prompt');
  await copyIcon(r).click();
  await p.getByRole('status').filter({ hasText: /^Copied$/ }).waitFor();
  await r.wait(2300); assert.equal(await p.locator('.toast').isVisible(), false, 'the message goes away by itself');
  assert.deepEqual((await r.blanks()).slice(0, 2), ['Dana', 'a new water heater'], 'the answers stay');
  assert.equal(await r.box(), ''); assert.deepEqual(await p.evaluate(() => window.handed), []);
  const copy = await pasted(r);
  for (const x of ['<profile>', 'Business and brand voice: Rivera Plumbing', 'Dana', 'a new water heater']) assert.ok(copy.includes(x), x);
  await r.button('Put in chat').click(); await r.wait(900);
  assert.deepEqual(await p.evaluate(() => window.handed), [copy]);
  assert.match(await r.box(), /Dana/); assert.equal(await r.sent(), 0);
}));

test('the copy icon works with the keyboard, with changes not saved yet and an empty blank', withLibrary(own, async (r) => {
  const { p } = r;
  await handed(p); await r.open(); await r.button('New prompt').first().click(); await r.wait();
  await p.locator('#pl-body').fill('Call {{Customer}} back.\n\nToday.');
  await p.getByRole('button', { name: 'Save', exact: true }).focus(); await p.keyboard.press('Tab');
  assert.equal(await copyIcon(r).evaluate((e) => e.getRootNode().activeElement === e), true, 'Tab reaches it');
  const before = (await r.prompts()).length;
  await p.keyboard.press('Enter'); await p.getByText('Copied', { exact: true }).waitFor();
  assert.equal((await r.prompts()).length, before, 'copying saves nothing');
  const copy = await pasted(r);
  assert.match(copy, /Call \[Customer\] back\.\n\nToday\.$/);
  await r.button('Save and put in chat').click(); await r.wait(700); assert.match(await p.locator('.warn').innerText(), /^Still empty: Customer/);
  await copyIcon(r).waitFor(); await r.button('Put it in anyway').click(); await r.wait(900);
  assert.deepEqual(await p.evaluate(() => window.handed), [copy]); assert.equal(await r.sent(), 0);
}));

test('when the clipboard is blocked, the copy icon says so and what to do', withLibrary(own, async (r) => {
  const { p } = r, page = await r.ctx.newCDPSession(p), worlds = [];
  page.on('Runtime.executionContextCreated', ({ context }) => worlds.push(context)); await page.send('Runtime.enable');
  const ours = worlds.find((w) => w.name === 'Prompts Handled');      // the extension has its own copy of the page's tools
  await page.send('Runtime.evaluate', { contextId: ours.id, expression: 'navigator.clipboard.writeText = () => Promise.reject(new Error("blocked")); 0' });
  await r.open(); await p.keyboard.press('Enter'); await r.wait(); await copyIcon(r).click();
  await p.getByRole('status').filter({ hasText: "The prompt couldn't be copied. Select the text by hand and copy it." }).waitFor();
  assert.equal(await p.getByText('Copied', { exact: true }).count(), 0);
  await p.keyboard.type('Dana'); await p.keyboard.press('Escape');
}));

// Two folders and two profiles, and a backup that holds the same with a third prompt.
const P = (id, title, more = {}) => ({ id, title, body: `${title} text.`, key: null, ...more });
const shop = { voices: [{ ...BUSINESS, kinds: ['business', 'voice'], more: [{ id: 's1', title: 'Hours', text: 'Mon to Fri' }, { id: 's2', title: 'Area', text: 'Dayton' }] }, { ...BUSINESS, id: 'v2', name: 'Kestrel Law' }], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f1', name: 'Sales', prompts: [P('a', 'Quote', { business: false }), P('b', 'Review', { attach: ['v2'] })] }, { id: 'f2', name: 'Jobs', prompts: [] }] } };
const copy = { version: 3, folders: [{ ...shop.library.folders[0], prompts: [...shop.library.folders[0].prompts, P('c', 'Extra')] }, shop.library.folders[1]], voices: shop.voices, versions: {} };
const restoreCopy = async ({ p, button }) => { await p.locator('#pl-file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)) }); await button('Replace mine').click(); await button('Replace without a backup').click(); await p.getByText('Backup restored').waitFor(); await p.waitForTimeout(200); };
const moveQuote = async ({ p }) => { await p.locator('.row').filter({ hasText: 'Quote' }).dragTo(p.locator('.folders button').filter({ hasText: 'Jobs' })); await p.getByText('Moved "Quote" to Jobs').waitFor(); };
const places = async (r) => (await r.store()).library.folders.map((f) => f.prompts.map((p) => p.id));
// To another tab and back. Without a window every tab counts as visible, so Chrome doesn't say that this one came back. The page gets that event from here.
async function away({ p, newTab }, there = async () => {}) {
  const tab = await newTab(); await tab.bringToFront(); await there(tab); await p.bringToFront();
  assert.equal(await p.evaluate(() => { let heard = 0; document.addEventListener('visibilitychange', () => heard++, { once: true }); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); return `${document.visibilityState} ${heard}`; }), 'visible 1');
  await p.waitForTimeout(300); await tab.close();
}

test('[P0] Undo still takes back a restore after switching tabs', withLibrary({ seed: shop }, async (r) => {
  await r.open(); await restoreCopy(r); assert.deepEqual(await places(r), [['a', 'b', 'c'], []]);
  await away(r); await r.button('Undo').click(); await r.wait(500);
  assert.equal(await r.p.getByText("Can't undo").count(), 0, 'nothing was saved after it');
  const { library, voices, voiceId } = await r.store(); assert.deepEqual({ library, voices, voiceId }, { library: shop.library, voices: shop.voices, voiceId: 'v1' });
}));

test('Undo still takes back a moved prompt after switching tabs', withLibrary({ seed: shop }, async (r) => {
  await r.open(); await restoreCopy(r); await moveQuote(r); assert.deepEqual(await places(r), [['b', 'c'], ['a']]);
  await away(r); await r.button('Undo').click(); await r.wait(500);
  assert.equal(await r.p.getByText("Can't undo").count(), 0, 'nothing was saved after it'); assert.deepEqual(await places(r), [['a', 'b', 'c'], []]);
}));

test('[P0] Undo never overwrites what another tab saved', withLibrary({ seed: shop }, async (r) => {
  await r.open(); await restoreCopy(r);
  await away(r, async (tab) => { await tab.keyboard.press('Alt+KeyQ'); await tab.locator('#pl-find').waitFor(); await moveQuote({ p: tab }); });
  await r.button('Undo').click(); await r.p.getByText("Can't undo the restore now, because something was saved after it.").waitFor();
  await r.wait(); assert.deepEqual(await places(r), [['b', 'c'], ['a']]);
}));

// A tab that was asleep hears nothing when another tab saves, and only finds out when it comes back. Saved under this tab's own name, a change isn't heard here either.
test('[P0] a tab that comes back sees every real change it missed, and Undo leaves it alone', withLibrary({ seed: shop }, async (r) => {
  const quote = (x) => x.library.folders[0].prompts[0], profile = (x) => x.voices[0];
  const missed = {
    'folders in another order': (x) => x.library.folders.reverse(), 'prompts in another order': (x) => x.library.folders[0].prompts.reverse(), 'profiles in another order': (x) => x.voices.reverse(),
    'sections in another order': (x) => profile(x).more.reverse(), 'kinds in another order': (x) => profile(x).kinds.reverse(),
    'another text': (x) => { quote(x).body = 'Newer.'; }, 'a field gone': (x) => { delete quote(x).business; }, 'a field added': (x) => { quote(x).attach = []; }, 'an empty field instead of none': (x) => { profile(x).key = ''; },
  };
  await r.open();
  for (const [what, edit] of Object.entries(missed)) {
    await restoreCopy(r);
    const now = await r.store(); edit(now); const { library, voices } = now;
    await r.sw.evaluate((x) => chrome.storage.local.set(x), { library, voices, savedBy: `${now.savedBy.split(':')[0]}:0` });
    await away(r); await r.button('Undo').click(); await r.wait();
    assert.equal(await r.p.getByText("Can't undo the restore now, because something was saved after it.").count(), 1, what);
    const after = await r.store(); assert.deepEqual([after.library, after.voices], [library, voices], what);
  }
}));
