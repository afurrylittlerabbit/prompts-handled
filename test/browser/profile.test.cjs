// The three ways to build a profile with a fake Claude, sections of its own, and attaching profiles to a prompt.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const box = (name, text, more = {}) => ({ box: name, title: '', text, replace: false, from: '', ...more });
const found = (boxes, more = {}) => ({ business_name: 'Rivera Plumbing', business_site: 'riveraplumbing.com', kinds: ['business', 'voice'], boxes, best: [], reply: 'Found you.', suggest: '', finished: false, ...more });
const field = (r, k) => r.p.locator(`#pl-voice-${k}`);
async function form(r, answer, more) {
  await r.open(); await r.claude(answer); await r.answer(answer, more);
  await r.button('Add a profile').first().click(); await r.wait();
}
async function tell(r, text, first = false) { await r.p.locator('#pl-say').fill(text); await r.p.keyboard.press('Enter'); if (first) await r.button('I agree, send it').click(); await r.wait(600); }
// A prompt without blanks goes straight into the chat, so this opens it instead.
async function openPrompt(r) { if (!await r.p.locator('#pl-title').isVisible()) await r.button('Change Hello').click(); await r.wait(); }
const last = async (r) => (await r.calls()).at(-1);

// ---------- the three ways to build a profile ----------
test('Just chat sends nothing by itself, and can change everything about a profile', withLibrary({}, async (r) => {
  await form(r, found([]));
  await r.button(/^Just chat/).click(); await r.wait(200);
  assert.equal((await r.calls()).length, 0); assert.equal(await r.p.evaluate(() => document.querySelector('#prompt-library-host').shadowRoot.activeElement.id), 'pl-say');
  await r.answer(found([box('name', 'Busy Beth'), box('who', 'A homeowner'), box('other', 'Under $500', { title: 'Budget' })], { business_name: '', business_site: '', kinds: ['persona'] })); await tell(r, 'a persona called Busy Beth, a homeowner, under $500', true);
  assert.equal(await field(r, 'who').inputValue(), 'A homeowner'); assert.equal(await r.p.getByLabel('Budget', { exact: true }).inputValue(), 'Under $500');
  assert.equal(await field(r, 'site').count(), 0, 'the boxes of a business are gone'); assert.equal(await r.button('Persona', { exact: true }).getAttribute('aria-pressed'), 'true');
  const sent = await last(r); assert.match(sent.system[0]?.text ?? sent.system, /a plain chat/);
  // Rename it, change a section and take one out.
  await r.answer(found([box('name', 'Careful Beth', { replace: true }), box('other', '', { title: 'budget', replace: true })], { business_name: '', business_site: '', kinds: ['persona'] })); await tell(r, 'call her Careful Beth and drop the budget');
  assert.equal(await field(r, 'name').inputValue(), 'Careful Beth'); assert.equal(await r.p.locator('.own').count(), 0);
  await r.button('Undo').click(); await r.wait(150);
  assert.equal(await field(r, 'name').inputValue(), 'Busy Beth'); assert.equal(await r.p.getByLabel('Budget', { exact: true }).inputValue(), 'Under $500');
  await r.button('See the Markdown').click(); await r.wait(150);
  assert.equal(await r.p.locator('.md').innerText(), '# Persona: Busy Beth\n\n## Who they are\nA homeowner\n\n## Budget\nUnder $500');
  await r.button('Save', { exact: true }).click(); await r.wait();
  const [v] = (await r.store()).voices; assert.deepEqual([v.kinds, v.more.map((x) => [x.title, x.text])], [['persona'], [['Budget', 'Under $500']]]);
}));

test('the interview and Grill me start by themselves, suggest answers, and can be switched halfway', withLibrary({}, async (r) => {
  await form(r, found([], { reply: 'What is this profile for?', suggest: 'My plumbing business' }));
  await r.button(/^Quick interview/).click(); await r.button('I agree, send it').click(); await r.wait(600);
  const how = async () => { const s = await last(r), t = s.system[0]?.text ?? s.system; return /a quick interview\./.test(t) ? 'interview' : /grill them/.test(t) ? 'grill' : 'chat'; };
  assert.equal(await how(), 'interview'); assert.match(await r.p.locator('.suggest').innerText(), /My plumbing business/);
  await r.answer(found([box('does', 'Plumbing')], { reply: 'Who do you serve?' })); await r.button('Use this answer').click(); await r.wait(600);
  assert.equal(JSON.parse((await last(r)).messages[0].content).talk.at(-1).text, 'My plumbing business');
  assert.equal(await field(r, 'does').inputValue(), 'Plumbing'); assert.equal(await r.p.locator('.suggest').count(), 0);
  await r.button('Skip this question').click(); await r.wait(600); assert.equal(await how(), 'interview');
  await r.answer(found([], { reply: 'That could be anyone. What did you last turn down?', suggest: 'Jobs we cannot finish in a day' })); await r.button('Grill me', { exact: true }).click(); await r.wait(600);
  assert.equal(await how(), 'grill'); assert.ok(JSON.parse((await last(r)).messages[0].content).talk.length > 5, 'it knows what was said before');
  await r.button('Change it first').click(); await r.p.keyboard.type(', ever'); await r.answer(found([], { reply: 'All set. Check it and save.', finished: true })); await r.p.keyboard.press('Enter'); await r.wait(600);
  assert.equal(JSON.parse((await last(r)).messages[0].content).talk.at(-1).text, 'Jobs we cannot finish in a day, ever');
  assert.equal(await r.button('Skip this question').count(), 0, 'nothing left to skip');
}));

test('a failed start of an interview leaves the choice on screen', withLibrary({}, async (r) => {
  await form(r, {}, { kind: 'offline' });
  await r.button(/^Grill me/).click(); await r.button('I agree, send it').click(); await r.wait(600);
  assert.match(await r.p.locator('.notice.wrong').innerText(), /Couldn't reach Claude/); assert.equal(await r.p.locator('.how').count(), 3); assert.equal(await r.p.locator('#pl-say').inputValue(), '');
}));

test('a section can be added and removed by hand, without a key', withLibrary({}, async (r) => {
  await r.open(); await r.button('Add a profile').first().click(); await r.wait(); await field(r, 'name').fill('Rivera Plumbing');
  await r.button('Add a section').click(); await r.p.keyboard.type('Service area'); await r.p.keyboard.press('Tab'); await r.p.keyboard.press('Tab'); await r.p.keyboard.type('Dayton');
  await r.button('Remove Service area').or(r.button('Remove this section')).click(); await r.wait(150); assert.equal(await r.p.locator('.own').count(), 0);
  await r.button('Undo').click(); await r.wait(150); await r.button('Save', { exact: true }).click(); await r.wait();
  assert.deepEqual((await r.store()).voices[0].more.map((x) => [x.title, x.text]), [['Service area', 'Dayton']]);
}));

// ---------- attaching ----------
const BETH = { id: 'v2', kinds: ['persona'], name: 'Busy Beth', who: 'A homeowner', role: 'Write to her', more: [], key: null };
const two = { seed: { voices: [BUSINESS, BETH], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: [{ id: 'a', title: 'Hello', body: 'Say hello.', key: null }] }] } } };
test('a profile is attached to a prompt in two presses, stays with it, and comes off again', withLibrary(two, async (r) => {
  await r.open(); await r.claude({ reply: 'Done.', changed: true, title: '', prompt: 'Say hi.' });
  await openPrompt(r);
  await r.button('Attach a profile').click(); await r.button(/^Busy Beth/).click(); await r.wait(150);
  assert.match(await r.p.locator('.right .doc').innerText(), /What Claude is told about Rivera Plumbing[\s\S]*What Claude is told about Busy Beth/);
  await r.button('Save', { exact: true }).click(); await r.wait(); assert.deepEqual((await r.prompts())[0].attach, ['v2']);
  await r.p.locator('#pl-say').fill('shorter'); assert.match(await r.p.locator('.uses').innerText(), /Rivera Plumbing and Busy Beth/);
  await r.p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.wait(600);
  assert.deepEqual(JSON.parse((await last(r)).messages[0].content).profiles.map((x) => x.name), ['Rivera Plumbing', 'Busy Beth']);
  await r.button(/^Save and put in chat/).click(); await r.wait(600);
  const text = await r.box(); for (const x of ['# Business and brand voice: Rivera Plumbing', '# Persona: Busy Beth', 'Say hi.']) assert.ok(text.includes(x), x); assert.equal(await r.sent(), 0);
  await r.open(); await openPrompt(r); await r.button('Take off Busy Beth').click(); await r.wait(150); await r.button('Save', { exact: true }).click(); await r.wait(); assert.equal((await r.prompts())[0].attach, undefined);
}));
test('a profile made from a prompt is attached to that prompt, and the business stays picked', withLibrary({ seed: { ...two.seed, voices: [BUSINESS] } }, async (r) => {
  await r.open(); await openPrompt(r); await r.button('Attach a profile').click(); await r.wait();
  await field(r, 'name').fill('Our blog voice'); await r.button('Business', { exact: true }).click(); await r.button('Save', { exact: true }).click(); await r.wait();
  assert.match(await r.p.locator('.att').innerText(), /Our blog voice/); const s = await r.store(); assert.equal(s.voiceId, 'v1'); assert.deepEqual(s.voices[1].kinds, ['voice']);
}));
