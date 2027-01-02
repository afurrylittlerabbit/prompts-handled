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

// Agreed already, so a message that gets out by mistake would really be sent.
const agreed = async (r) => { await r.sw.evaluate(() => KeyStore.agree()); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.wait(200); };
// Enter twice on a button that moves the cursor to the message box, or Enter held down on it. Neither sends, and `text` waits in the box.
const TWICE = ['press', 'press'], HELD = ['down', 'down', 'down', 'down', 'up'];
async function unsent(r, button, keys, text, key = 'Enter') {
  const say = r.p.locator('#pl-say'), n = (await r.calls()).length; await button.focus(); for (const k of keys) await r.p.keyboard[k](key); await r.wait(200);
  assert.equal((await r.calls()).length, n, `${keys} sent something`); assert.equal(await say.inputValue(), text); assert.ok(await say.evaluate((x) => x === x.getRootNode().activeElement), 'the cursor is in the box'); assert.equal(await r.sent(), 0); await r.wait(500);
}
const lastSaid = async (r) => JSON.parse((await last(r)).messages[0].content).talk.at(-1).text;

test('[P0] Enter pressed twice on Look up my business sends nothing until the sentence is finished', withLibrary({}, async (r) => {
  await form(r, found([], { reply: 'Which city?' })); await agreed(r); const start = 'Look up my business and fill in the boxes. We are called ', look = r.button('Look up my business');
  await unsent(r, look, TWICE, start); await r.p.locator('#pl-say').fill(''); await unsent(r, look, HELD, start); await r.p.locator('#pl-say').fill(''); await unsent(r, look, TWICE, start, 'NumpadEnter');
  await r.p.keyboard.type('Rivera Plumbing'); await r.p.keyboard.press('Enter'); await r.wait(600); assert.equal((await r.calls()).length, 1); assert.equal(await lastSaid(r), `${start}Rivera Plumbing`); assert.equal(await r.p.locator('#pl-say').inputValue(), '');
}));
test('Look up my business still sends at once, and only once, when there is a name', withLibrary({}, async (r) => {
  await form(r, found([], { reply: 'Which city?' })); await agreed(r); await field(r, 'name').fill('Rivera Plumbing'); await r.button('Look up my business').focus(); await r.p.keyboard.press('Enter'); await r.p.keyboard.press('Enter'); await r.wait(600);
  assert.equal((await r.calls()).length, 1); assert.equal(await lastSaid(r), 'Look up my business and fill in the empty boxes.'); assert.equal(await r.sent(), 0);
}));
test('[P0] Enter or a click pressed twice on Change it first sends nothing, and the suggestion waits in the box', withLibrary({}, async (r) => {
  const ask = found([], { reply: 'Who do you serve?', suggest: 'Homeowners' }); await form(r, ask); await agreed(r); await r.button(/^Quick interview/).click(); await r.button('Change it first').waitFor();
  const again = async () => { if (await r.button('Change it first').count()) return; await r.p.locator('#pl-say').fill('Hmm'); await r.button('Send', { exact: true }).click(); await r.button('Change it first').waitFor(); };
  for (const keys of [TWICE, HELD]) { await again(); await unsent(r, r.button('Change it first'), keys, 'Homeowners'); }
  await again(); const n = (await r.calls()).length; await r.button('Change it first').dblclick(); await r.wait(200); assert.equal((await r.calls()).length, n, 'a double click'); assert.equal(await r.p.locator('#pl-say').inputValue(), 'Homeowners'); await r.wait(600);
  await r.button('Send', { exact: true }).click(); await r.wait(600); assert.equal((await r.calls()).length, n + 1); assert.equal(await lastSaid(r), 'Homeowners'); assert.equal(await r.sent(), 0);
  for (const name of ['Use this answer', 'Skip this question']) { const m = (await r.calls()).length; await r.button(name).focus(); await r.p.keyboard.press('Enter'); await r.p.keyboard.press('Enter'); await r.wait(600); assert.equal((await r.calls()).length, m + 1, `${name} sends at once, and once`); }
}));
test('[P0] Enter pressed twice on a way to build a profile never sends what is half written in the box', withLibrary({}, async (r) => {
  const say = r.p.locator('#pl-say'), half = 'half a thou'; await form(r, found([], { reply: 'Who do you serve?' })); await agreed(r); await say.fill(half);
  for (const keys of [TWICE, HELD]) await unsent(r, r.button(/^Just chat/), keys, half);
  // A way that asks something sends its own message, once. The second press comes when the answer is already there.
  await r.button(/^Quick interview/).focus(); await r.p.keyboard.press('Enter'); await r.button('Skip this question').waitFor(); await r.p.keyboard.press('Enter'); await r.wait(300);
  assert.equal((await r.calls()).length, 1); assert.equal(await lastSaid(r), 'Interview me for this profile.'); assert.equal(await say.inputValue(), half); await r.wait(500);
  // The same way again only brings its question back, and so does Just chat.
  for (const name of ['Quick interview', 'Just chat']) for (const keys of [TWICE, HELD]) await unsent(r, r.button(name, { exact: true }), keys, half);
  await r.p.keyboard.press('Enter'); await r.wait(600); assert.equal((await r.calls()).length, 2); assert.equal(await lastSaid(r), half); assert.equal(await say.inputValue(), ''); assert.equal(await r.sent(), 0);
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

// ---------- a custom profile ----------
const pressed = async (r) => { const on = []; for (const k of ['Business', 'Persona', 'Brand voice', 'Custom']) if (await r.button(k, { exact: true }).getAttribute('aria-pressed') === 'true') on.push(k); return on; };
const sections = (r) => r.p.locator('.own').evaluateAll((all) => all.map((x) => [x.querySelector('input').value, x.querySelector('textarea').value]));
const own = (title, text, more = {}) => box('other', text, { title, ...more });
const made = (boxes, more = {}) => found(boxes, { business_name: '', business_site: '', kinds: ['custom'], reply: 'Done.', ...more });
const biz = { seed: { ...two.seed, voices: [BUSINESS] } };

test('a custom profile is made by hand without a key, leaves the business picked, and goes along with a prompt', withLibrary(biz, async (r) => {
  await r.open(); await openPrompt(r); await r.button('Attach a profile').click(); await r.wait();
  await r.button('Custom', { exact: true }).click(); assert.deepEqual(await pressed(r), ['Custom']);
  assert.deepEqual(await r.p.locator('.biz [id^=pl-voice-]').evaluateAll((all) => all.map((x) => x.id)), ['pl-voice-name'], 'a name and nothing else');
  await r.p.getByText('Tell Claude what this profile is for, or add sections yourself.').waitFor();
  await r.button('Custom', { exact: true }).click(); await r.p.getByText('A profile is at least one of these.').waitFor(); assert.deepEqual(await pressed(r), ['Custom']);
  await r.button('Save', { exact: true }).click(); await r.p.getByText('Give it a name before saving.').waitFor();
  await field(r, 'name').fill('Review replies'); await r.button('Add a section').click(); await r.p.keyboard.type('Website'); await r.p.keyboard.press('Tab'); await r.p.keyboard.press('Tab'); await r.p.keyboard.type('Always link to it');
  assert.equal(await r.p.getByText('Tell Claude what this profile is for').count(), 0);
  await r.button('Save', { exact: true }).click(); await r.wait();
  const s = await r.store(); assert.equal(s.voiceId, 'v1'); assert.deepEqual([s.voices[1].kinds, s.voices[1].more.map((x) => [x.title, x.text])], [['custom'], [['Website', 'Always link to it']]]);
  await r.button(/^Save and put in chat/).or(r.button(/^Put in chat/)).first().click(); await r.wait(600);
  const text = await r.box(); assert.match(text, /# Business and brand voice: Rivera Plumbing.*# Profile: Review replies ## Website Always link to it.*Say hello\./); assert.equal(await r.sent(), 0);
  // It opens again as it was, and its menu says what it is.
  await r.open(); await r.p.keyboard.press('Alt+KeyV'); await r.wait(); await r.button('Edit Review replies').click(); await r.wait();
  assert.deepEqual(await pressed(r), ['Custom']); assert.deepEqual(await sections(r), [['Website', 'Always link to it']]);
}));

test('Claude builds a custom profile from a chat, with its own sections and nothing else', withLibrary(biz, async (r) => {
  await r.open(); await r.claude(made([])); await openPrompt(r); await r.button('Attach a profile').click(); await r.wait(); await r.button('Custom', { exact: true }).click(); await r.wait(150);
  assert.match(await r.p.locator('#pl-say').getAttribute('placeholder'), /how we answer reviews/); assert.equal(await r.button('Look up my business').count(), 0); assert.doesNotMatch(await r.p.locator('.uses').innerText(), /for a business/);
  // A box it shouldn't have used becomes a section, and a business it mentions stops nothing.
  await r.answer(made([box('name', 'Review replies'), own('Rules', 'Never argue'), own('Website', 'Link to it'), box('tone', 'Short and warm')], { business_name: 'Other Plumbing', business_site: 'other.com' })); await tell(r, 'rules for answering reviews: never argue, short and warm, link to our website', true);
  const sent = await last(r), { form } = JSON.parse(sent.messages[0].content); assert.match(sent.system[0]?.text ?? sent.system, /This is a custom profile\.[^]*a plain chat/); assert.deepEqual([form.kinds, form.kinds_chosen, form.more], [['custom'], true, []]);
  assert.ok(!JSON.stringify(sent.messages).includes('Rivera'), 'the business it is made beside is not sent');
  assert.equal(await field(r, 'name').inputValue(), 'Review replies'); assert.deepEqual(await sections(r), [['Rules', 'Never argue'], ['Website', 'Link to it'], ['How it sounds', 'Short and warm']]); assert.equal(await field(r, 'site').count() + await field(r, 'tone').count(), 0); assert.deepEqual(await pressed(r), ['Custom']);
  // Change one, rename one.
  await r.answer(made([own('How it sounds', 'Short, warm and plain', { replace: true }), own('Website', '', { replace: true }), own('Links', 'Link to it')])); await tell(r, 'sound plain too, and call the website one Links');
  assert.deepEqual(await sections(r), [['Rules', 'Never argue'], ['How it sounds', 'Short, warm and plain'], ['Links', 'Link to it']]);
  await r.button('Undo').click(); await r.wait(150); assert.deepEqual(await sections(r), [['Rules', 'Never argue'], ['Website', 'Link to it'], ['How it sounds', 'Short and warm']]);
  for (const [name, how] of [['Quick interview', /This is a custom profile\.[^]*a quick interview/], ['Grill me', /This is a custom profile\.[^]*grill them/]]) { await r.answer(made([], { reply: 'Who reads these?' })); await r.button(name, { exact: true }).click(); await r.wait(600); const x = await last(r); assert.match(x.system[0]?.text ?? x.system, how); }
  await r.button('Save', { exact: true }).click(); await r.wait(); const s = await r.store(); assert.equal(s.voiceId, 'v1'); assert.deepEqual(s.voices[1].kinds, ['custom']);
  // Who works on the prompt hears the sections.
  await r.answer({ reply: 'Done.', changed: true, title: '', prompt: 'Say hi.' }); await r.p.locator('#pl-say').fill('shorter'); await r.p.keyboard.press('Enter'); await r.wait(600);
  assert.deepEqual(JSON.parse((await last(r)).messages[0].content).profiles[1], { kinds: ['custom'], name: 'Review replies', more: [{ title: 'Rules', text: 'Never argue' }, { title: 'Website', text: 'Link to it' }, { title: 'How it sounds', text: 'Short and warm' }] });
}));

test('sections can be written and renamed by hand while Claude works on the same custom profile', withLibrary({}, async (r) => {
  await form(r, made([])); await r.button('Custom', { exact: true }).click(); await r.button('Add a section').click(); await r.p.keyboard.type('Rules'); await r.p.locator('.own textarea').fill('Never argue');
  await r.answer(made([own('Rules', 'Never argue, say thanks', { replace: true }), own('Length', 'Two sentences')]), { delay: 60 }); await r.p.locator('#pl-say').fill('also say thanks, in two sentences'); await r.p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.wait(200);
  await r.p.locator('.own input').fill('House rules'); await r.button('Add a section').click(); await r.p.keyboard.type('Signed'); await r.p.locator('.own textarea').nth(1).fill('The team');
  await r.p.locator('.turn.claude:not(.live)').waitFor(); await r.wait(200);
  assert.deepEqual(await sections(r), [['House rules', 'Never argue, say thanks'], ['Signed', 'The team'], ['Length', 'Two sentences']]);
  await r.button('Undo').click(); await r.wait(150); assert.deepEqual(await sections(r), [['House rules', 'Never argue'], ['Signed', 'The team']]);
}));

test('who signs keeps its own box in a custom profile, so it stays out when Claude works on a prompt', withLibrary({}, async (r) => {
  await form(r, made([box('name', 'Review replies'), own('Who signs', 'Ana Rivera, owner')])); await r.button('Custom', { exact: true }).click(); await tell(r, 'Ana signs them', true);
  assert.equal(await field(r, 'signer').inputValue(), 'Ana Rivera, owner'); assert.deepEqual(await sections(r), []);
}));

test('going from one kind to another and back loses nothing, and Claude can make a profile custom', withLibrary({}, async (r) => {
  await form(r, made([])); await field(r, 'does').fill('Drains and leaks'); await r.button('Custom', { exact: true }).click();
  assert.equal(await field(r, 'does').inputValue(), 'Drains and leaks', 'a filled box stays in sight'); assert.equal(await field(r, 'sells').count(), 0);
  await r.button('Add a section').click(); await r.p.keyboard.type('How it sounds'); await r.p.locator('.own textarea').fill('Plain');
  await r.button('Persona', { exact: true }).click(); await r.button('Business', { exact: true }).click(); assert.deepEqual(await pressed(r), ['Business', 'Persona']);
  assert.equal(await field(r, 'does').inputValue(), 'Drains and leaks'); assert.deepEqual(await sections(r), [['How it sounds', 'Plain']]);
  await r.answer(made([own('How it sounds', 'Plain and short', { replace: true })])); await tell(r, 'no, make it a custom one, and sound short', true);
  assert.deepEqual(await pressed(r), ['Custom']); assert.deepEqual(await sections(r), [['How it sounds', 'Plain and short']]); assert.match(await r.p.locator('.log').innerText(), /This is now: Custom\./);
  await r.button('Undo').click(); await r.wait(150); assert.deepEqual(await pressed(r), ['Business', 'Persona']); assert.deepEqual(await sections(r), [['How it sounds', 'Plain']]);
}));

test('a custom profile with only a name is saved, and the message says what is missing', withLibrary({}, async (r) => {
  await r.open(); await r.button('Add a profile').first().click(); await r.wait(); await r.button('Custom', { exact: true }).click(); await field(r, 'name').fill('Review replies'); await r.button('Save', { exact: true }).click();
  await r.p.getByText('Saved. Review replies goes into your prompts from now on. It has no sections yet, so Claude only gets its name.').waitFor(); assert.deepEqual((await r.store()).voices[0].kinds, ['custom']);
}));

const reviews = { id: 'c1', kinds: ['custom'], name: 'How we answer reviews', more: [{ id: 'm1', title: 'Rules', text: 'Never argue' }] };
test('with a custom profile picked, the business name is asked for instead of taken from it', withLibrary({ seed: { voices: [reviews], voiceId: 'c1', library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: [{ id: 'a', title: 'Post', body: 'Write a post for {{Business name}}.', key: null }] }] } } }, async (r) => {
  await r.open(); await r.p.keyboard.press('Enter'); await r.wait(700);
  assert.equal(await r.box(), '', 'nothing goes in before the name is filled in'); assert.deepEqual(await r.blanks(), ['']); assert.equal(await r.p.getByText('comes from How we answer reviews').count(), 0);
  await r.p.keyboard.press('Control+Enter'); await r.wait(700); assert.match(await r.p.locator('.warn').innerText(), /^Still empty: Business name/); assert.equal(await r.box(), '');
  await r.p.keyboard.type('Rivera Plumbing'); await r.p.keyboard.press('Control+Enter'); await r.wait(700);
  assert.match(await r.box(), /# Profile: How we answer reviews ## Rules Never argue .*Write a post for Rivera Plumbing\.$/); assert.equal(await r.sent(), 0);
}));
