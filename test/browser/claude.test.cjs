// Going back and forth with Claude. A fake Claude answers, so nothing is sent or paid for.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const own = { seed: { voices: [BUSINESS], voiceId: 'v1' } };
// It still names a folder, as older answers did. Nothing may be done with that.
const FIRST = { kind: 'writing', title: 'Quiet quote', folder: 'Sales', business: true, prompt: 'Email {{First name}} about {{Job}}.\n\nHow firm: {{Firmness: gentle | firm}}', note: 'Kept it short.' };
const change = (prompt, reply = 'Done.') => ({ reply, changed: true, title: '', prompt });
// From the first screen to a prompt Claude just wrote.
async function written(r) {
  await r.open(); await r.claude(FIRST);
  await r.p.keyboard.type('email to a quiet lead'); await r.wait(); await r.p.keyboard.press('Enter'); await r.wait(800);
  assert.equal((await r.calls()).length, 0, 'the first Enter only fills the box');
  await r.p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.button('Fill in the variables').waitFor();
}
const ask = async (r, text, answer) => { await r.answer(answer); await r.p.locator('#pl-say').fill(text); await r.p.keyboard.press('Enter'); await r.wait(600); };

test('Claude writes a prompt with blanks, and answers stay while it is changed by chat', withLibrary(own, async (r) => {
  const { p } = r;
  await written(r);
  await r.button('Fill in the variables').click(); await r.wait();
  await p.keyboard.type('Dana'); await p.keyboard.press('Enter'); await p.keyboard.type('gutters');
  await p.getByRole('tab', { name: 'Change with Claude' }).click(); await r.wait();
  await ask(r, 'ask what is holding them up', change(`${FIRST.prompt}\n\nAsk what is holding them up.`, 'Added.'));
  assert.ok((await p.locator('.log').innerText()).includes('email to a quiet lead'), 'the chat is still there');
  await p.getByRole('tab', { name: 'Fill in' }).click(); await r.wait();
  assert.deepEqual(await r.blanks(), ['Dana', 'gutters', 'gentle']);
  await p.keyboard.press('Control+Enter'); await r.wait(900);
  assert.match(await r.box(), /Email Dana about gutters\. How firm: gentle Ask what is holding them up\.$/);
  assert.equal(await r.sent(), 0);
  assert.ok(!(await r.store()).library.folders.some((f) => f.name === 'Sales'));
}));

// Claude answers with a folder in each of these, one that is new or one that exists. The person's own folder must win.
const two = { seed: { ...own.seed, library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f1', name: 'Invoices', prompts: [{ id: 'p1', title: 'Late one', body: 'Say hi.', key: null }] }, { id: 'f2', name: 'Mail', prompts: [] }, { id: 'f3', name: 'Oak Street', prompts: [] }] } } };
const place = (r) => r.p.getByRole('combobox', { name: 'Folder' }), shownIn = (r) => place(r).evaluate((s) => [s.selectedOptions[0].text, s.options.length]);
const where = async (r) => (await r.store()).library.folders.map((f) => [f.name, f.prompts.map((p) => p.title)]);
// A new prompt from the folder `from`, already agreed.
async function fresh(r, from, answer = FIRST) { await r.open(); await r.claude(answer); await r.sw.evaluate(() => KeyStore.agree()); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); if (from) await r.p.getByRole('navigation', { name: 'Folders' }).getByRole('button', { name: from }).click(); await r.button('New prompt').first().click(); await r.wait(); }
const write = async (r) => { await r.p.locator('#pl-say').fill('email to a quiet lead'); await r.wait(550); await r.p.keyboard.press('Enter'); await r.button('Fill in the variables').waitFor(); };

test('a new prompt stays in the folder the person was in, and Claude never hears the folder names', withLibrary(two, async (r) => {
  await fresh(r, 'Mail'); await write(r);
  assert.deepEqual(await shownIn(r), ['Mail', 3], 'no folder was picked or added to the menu');
  assert.match(await r.p.locator('.uses').innerText(), /^Sends this prompt, this chat and what you told it about Rivera Plumbing to Claude/);
  await r.p.locator('#pl-include').uncheck(); assert.match(await r.p.locator('.uses').innerText(), /^Sends this prompt and this chat to Claude/); await r.p.locator('#pl-include').check();
  await r.answer({ ...FIRST, folder: 'Oak Street', questions: ['Who is it for?'], prompt: '' }); await r.button('Make it better').click(); await r.wait(600);
  await ask(r, 'homeowners', { ...FIRST, folder: 'Oak Street', kind: 'standard', prompt: 'Email {{First name}} warmly.' });
  assert.ok((await r.p.locator('.doc').innerText()).includes('warmly')); assert.deepEqual(await shownIn(r), ['Mail', 3]);
  const calls = await r.calls(); assert.equal(calls.length, 3); assert.deepEqual(JSON.stringify(calls).match(/folder|Invoices|Oak Street/gi), null);
  await r.p.keyboard.press('Control+s'); await r.wait(500);
  assert.deepEqual(await where(r), [['Invoices', ['Late one']], ['Mail', ['Quiet quote']], ['Oak Street', []]]);
}));

test('a folder picked by hand, before or after Claude writes, is kept', withLibrary(two, async (r) => {
  await fresh(r, 'Mail', { ...FIRST, folder: 'Invoices' }); await place(r).selectOption('Oak Street'); await write(r);
  assert.deepEqual(await shownIn(r), ['Oak Street', 3], 'picked before');
  await place(r).selectOption('Mail'); await ask(r, 'shorter', change('Email {{First name}}.'));
  assert.deepEqual(await shownIn(r), ['Mail', 3], 'picked after');
  await r.p.keyboard.press('Control+s'); await r.wait(500);
  assert.deepEqual(await where(r), [['Invoices', ['Late one']], ['Mail', ['Quiet quote']], ['Oak Street', []]]);
}));

test('with no folders at all, a new prompt goes in "My prompts"', withLibrary({ seed: { ...two.seed, library: { ...two.seed.library, folders: [] } } }, async (r) => {
  await fresh(r); await write(r); assert.deepEqual(await shownIn(r), ['My prompts (new)', 1]);
  await r.p.keyboard.press('Control+s'); await r.wait(500); assert.deepEqual(await where(r), [['My prompts', ['Quiet quote']]]);
}));

test('Undo goes all the way back, and Redo comes forward again', withLibrary(own, async (r) => {
  await written(r);
  for (const n of [1, 2, 3]) await ask(r, `add ${n}`, change(`${FIRST.prompt}\n\nLine ${n}.`));
  for (let i = 0; i < 3; i++) { await r.button('Undo').click(); await r.wait(150); }
  assert.ok(!(await r.p.locator('.doc').innerText()).includes('Line'));
  await r.button('Redo').click(); await r.wait(150);
  assert.ok((await r.p.locator('.doc').innerText()).includes('Line 1.'));
}));

test('Claude knows the business while it works on a prompt, but not who signs or the writing samples', withLibrary({ seed: { voices: [{ ...BUSINESS, samples: 'Hi there, Ana here.' }], voiceId: 'v1' } }, async (r) => {
  await written(r);
  await ask(r, 'shorter', change('Email {{First name}}.'));
  await ask(r, '<business>\nBusiness name: Rivera Plumbing\nWhat the business does: Water heaters, drains and leaks\n</business>\n\nmake it like this', change('Email {{First name}} now.'));
  const sent = (await r.calls()).map((c) => JSON.parse(c.messages[0].content));
  assert.equal(sent.length, 3);
  for (const x of sent) { const [b] = x.profiles; assert.equal(b.does, BUSINESS.does); assert.equal(b.facts, BUSINESS.facts); assert.ok(!('signer' in b) && !('samples' in b)); }
  const all = JSON.stringify(await r.calls());
  for (const x of [BUSINESS.signer, 'Ana here']) assert.ok(!all.includes(x), x);
  assert.ok(!JSON.stringify(sent.at(-1).talk).includes(BUSINESS.does), 'a pasted business is still taken out of the message');
  assert.ok((await r.calls()).every((c) => !c.tools), 'no searching while working on a prompt');
}));

test('a business that is left out of a prompt is not sent, and the screen says so', withLibrary(own, async (r) => {
  await written(r);
  assert.match(await r.p.locator('.uses').innerText(), /what you told it about Rivera Plumbing/);
  await r.p.locator('#pl-include').uncheck();
  assert.match(await r.p.locator('.uses').innerText(), /No profile is sent/);
  const before = (await r.calls()).length;
  await ask(r, 'shorter', change('Email {{First name}}.'));
  const now = JSON.stringify((await r.calls()).slice(before));
  for (const x of [BUSINESS.name, BUSINESS.does, BUSINESS.why]) assert.ok(!now.includes(x), x);
}));

test('organizing never sends the business', withLibrary(own, async (r) => {
  await r.open(); await r.claude({ reply: 'All tidy.', found: [], actions: [] });
  await r.button('Organize with Claude').click(); await r.p.locator('#pl-say').fill('tidy up'); await r.p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.wait(600);
  const all = JSON.stringify(await r.calls());
  for (const x of [BUSINESS.name, BUSINESS.does, BUSINESS.why]) assert.ok(!all.includes(x), x);
}));

test('a failed request explains itself and gives the message back', withLibrary(own, async (r) => {
  await written(r);
  for (const [kind, say] of [['bad-key', /didn't accept this key/], ['no-credit', /no API credit left/], ['offline', /Couldn't reach Claude/], ['nonsense', /couldn't be used/]]) {
    await r.answer({}, { kind }); await r.p.locator('#pl-say').fill('make it warmer'); await r.p.keyboard.press('Enter'); await r.wait(600);
    assert.match(await r.p.locator('.notice.wrong').innerText(), say);
    assert.equal(await r.p.locator('#pl-say').inputValue(), 'make it warmer');
  }
}));

test('Haiku is used until another model is picked, and that choice is kept', withLibrary(own, async (r) => {
  await written(r);
  assert.equal((await r.calls()).at(-1).model, 'claude-haiku-5-5');
  const s = await r.ctx.newPage(), picked = () => s.locator('[name=model]:checked').getAttribute('value');
  await s.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await s.locator('#model').waitFor();
  assert.equal(await picked(), 'claude-haiku-5-5');
  await s.getByText('Sonnet 5.6').click(); await s.waitForTimeout(300);
  await s.reload(); await s.locator('#model').waitFor();
  assert.equal(await picked(), 'claude-sonnet-5-6');
  await r.p.bringToFront(); await ask(r, 'shorter', change('Email {{First name}}.'));
  assert.equal((await r.calls()).at(-1).model, 'claude-sonnet-5-6');
}));

test('[P0] several long messages that are too long together are sent without the oldest', withLibrary(own, async (r) => {
  const TRIMMED = 'The oldest part of this chat was too long to send along.', log = () => r.p.locator('.log').innerText(), need = async () => JSON.parse((await r.calls()).at(-1).messages[0].content).need;
  const again = async () => { if (await r.button('Edit the text').count()) await r.button('Edit the text').click(); await r.wait(); await r.p.locator('#pl-body').fill(''); await r.wait(200); };
  const first = `First ${'a'.repeat(29994)}`, second = `Second ${'b'.repeat(29991)}`, third = `Third ${'c'.repeat(10000)}`;
  await fresh(r); await ask(r, first, FIRST); assert.equal(await need(), first);
  await again(); await ask(r, second, FIRST); assert.equal((await need()).length, 60000); assert.equal(await need(), `${first}\n\n${second}`, 'what just fits goes along whole'); assert.ok(!(await log()).includes(TRIMMED));
  await again(); await ask(r, third, FIRST); assert.equal(await need(), `${second}\n\n${third}`); assert.match(await r.p.locator('.doc').innerText(), /Email First name about Job/);
  const shown = await log(); for (const x of [first, second, third]) assert.ok(shown.includes(x), 'the chat keeps everything'); assert.equal(shown.split(TRIMMED).length, 2);
  // One message that is too long by itself is still refused, and stays in the box.
  const n = (await r.calls()).length, tooLong = 'd'.repeat(60001); await again(); await ask(r, tooLong, FIRST);
  assert.equal((await r.calls()).length, n); assert.match(await r.p.locator('.notice.wrong').innerText(), /That's 60,001 characters\. Claude can take up to 60,000 here\./); assert.equal(await r.p.locator('#pl-say').inputValue(), tooLong);
}));

test('leaving while Claude works keeps the work', withLibrary(own, async (r) => {
  await written(r);
  await r.answer(change('Email {{First name}}. Slow but done.'), { delay: 400 }); await r.p.locator('#pl-say').fill('slowly'); await r.p.keyboard.press('Enter'); await r.wait(200);
  await r.p.keyboard.press('Escape'); await r.wait();
  assert.ok((await r.p.locator('.pane').innerText()).includes('Claude is working on it'));
  await r.button('Show it').click({ timeout: 8000 }); await r.wait();
  assert.ok((await r.p.locator('.doc').innerText()).includes('Slow but done.'));
}));
