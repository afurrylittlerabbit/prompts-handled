// Using and making prompts, the way a busy owner does. No Claude features here.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const own = { seed: { voices: [BUSINESS], voiceId: 'v1' } };

test('first use: agree, add the business, use a starter prompt', withLibrary({}, async (r) => {
  const { p } = r;
  await r.open();
  await r.button('Add your business').last().click();
  for (const [k, v] of Object.entries({ name: 'Rivera Plumbing', signer: 'Ana Rivera, owner', why: 'We finish in one day' })) await p.locator(`#pl-voice-${k}`).fill(v);
  await p.keyboard.press('Control+s'); await r.wait(400);
  await p.keyboard.press('Enter'); await r.wait();
  await p.keyboard.type('Dana'); await p.keyboard.press('Control+Enter'); await r.wait(700);
  assert.match(await p.locator('.warn').innerText(), /^Still empty: Job/);
  assert.equal(await r.box(), '', 'nothing goes in while a blank is empty');
  await p.keyboard.type('a new water heater'); await p.keyboard.press('Control+Enter'); await r.wait(700);
  const box = await r.box();
  for (const x of ['Business name: Rivera Plumbing', 'We finish in one day', 'email to Dana', 'quote for a new water heater', 'Sign it from Ana Rivera, owner']) assert.ok(box.includes(x), x);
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

test('words become a blank by selecting them, and the next customer starts empty', withLibrary(own, async (r) => {
  const { p } = r;
  await r.open(); await r.button('New prompt').first().click(); await r.wait();
  await p.locator('#pl-body').fill('Email Dana about Dana and the roof in Dayton.');
  await p.locator('#pl-body').evaluate((e) => { const i = e.value.indexOf('Dana'); e.focus(); e.setSelectionRange(i, i + 4); });
  await r.button('Make a blank').click(); await r.wait(); await p.keyboard.type('Customer'); await p.keyboard.press('Enter'); await r.wait();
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
