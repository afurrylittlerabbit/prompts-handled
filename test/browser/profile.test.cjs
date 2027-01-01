// Making, trying and keeping profiles: by hand, with Quick start and in an interview. A fake Claude answers.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, PROFILE } = require('./helpers.cjs');
const own = { seed: { voices: [PROFILE], voiceId: 'v1' } };
const page = (r) => r.p.locator('#pl-page'), saved = async (r) => (await r.store()).voices ?? [];
const last = async (r) => JSON.parse((await r.calls()).at(-1).messages[0].content);
const QUESTIONS = { questions: ['What do you check first?', 'When is it different?'], name: '', page: '', reply: '', learned: '' };
const MADE = { name: 'Slow Bench videos', page: '## The opening\n\nOpen with the mistake, because people stay to see it fixed.\n\n> I glued this table together upside down.', reply: 'Nothing yet on how you end.', learned: '' };
const change = (text, reply = 'Done.') => ({ reply, changed: true, name: '', page: text, learned: '' });
// From the first screen to "What do you want Claude to do your way?", with a key.
async function begin(r, answer, given = 'My woodworking videos') { await r.open(); await r.claude(answer); await r.button('New profile').last().click(); await r.wait(); await r.p.locator('#pl-given').fill(given); }
async function edit(r, answer = {}) { await r.open(); if (answer) await r.claude(answer); await r.p.keyboard.press('Alt+KeyV'); await r.button('Edit Rivera Plumbing').click(); await r.wait(); }
const agree = (r) => r.button('I agree, send it').click();
async function tell(r, text, first = false) { await r.p.locator('#pl-say').fill(text); await r.p.keyboard.press('Enter'); if (first) await agree(r); await r.wait(600); }

test('Quick start: a few questions, one skipped, then a page that is saved only with Save', withLibrary({}, async (r) => {
  const { p } = r;
  await begin(r, QUESTIONS); await r.button('Quick start').click(); await agree(r);
  await p.locator('#pl-q-0').waitFor(); await p.keyboard.type('The grain');
  await r.answer(MADE); await r.button('Write my page').click(); await page(r).waitFor();
  const sent = await last(r);
  assert.deepEqual(sent.answers, [{ question: 'What do you check first?', answer: 'The grain' }, { question: 'When is it different?', answer: '' }]);
  assert.equal(await page(r).locator('h2').innerText(), 'The opening'); assert.ok(!/[#>]/.test(await page(r).innerText()), 'no Markdown signs');
  assert.match(await p.locator('.log').innerText(), /Not word for word what you gave/, 'an example the person never gave is pointed out');
  assert.equal((await saved(r)).length, 0);
  await r.button('Save', { exact: true }).click(); await r.wait(500);
  assert.deepEqual((await saved(r)).map((v) => [v.name, v.page]), [[MADE.name, MADE.page]]);
}));

test('the interview: one question at a time, skip, finish now, and the whole conversation is used', withLibrary({}, async (r) => {
  const { p } = r, next = (question, enough = false) => r.answer({ question, enough, learned: '' });
  await begin(r, { question: 'What did you do first last time?', enough: false, learned: '' }); await r.button('Interview me').click(); await agree(r); await p.locator('.turn.claude:not(.live)').waitFor();
  for (let i = 0; i < 9; i++) { await next(`Question ${i}?`); await tell(r, `Answer ${i}`); }
  await r.button('Skip this one').click(); await r.wait(500);
  const talk = (await last(r)).talk;
  assert.equal(talk.length, 20); assert.equal(talk[1].text, 'Answer 0'); assert.match(talk.at(-1).text, /skipped/);
  await next('', true); await tell(r, 'That is all'); assert.match(await p.locator('.log').innerText(), /I have what I need/);
  await next('One more?'); await r.button('Keep going').click(); await r.wait(500); assert.match(await p.locator('.log').innerText(), /One more\?/);
  await p.locator('#pl-say').fill('Typed but not sent'); await r.answer(MADE); await r.button('Finish now').click(); await page(r).waitFor();
  assert.ok((await last(r)).talk.some((t) => t.text === 'Typed but not sent'));
}));

test('an interview survives a refresh, and is waiting where it was', withLibrary({}, async (r) => {
  const { p } = r;
  await begin(r, { question: 'What did you do first?', enough: false, learned: '' }); await r.button('Interview me').click(); await agree(r); await p.locator('.turn.claude:not(.live)').waitFor();
  await tell(r, 'I cut the legs'); await p.locator('#pl-say').fill('half an ans'); await r.wait(1900);
  await p.reload(); await r.wait(600); await r.open(); await r.button('Carry on').click(); await r.wait();
  assert.match(await p.locator('.log').innerText(), /I cut the legs/); assert.equal(await p.locator('#pl-say').inputValue(), 'half an ans');
  await p.keyboard.press('Escape'); await r.wait(); assert.equal((await saved(r)).length, 0);
}));

test('a failed question keeps the answer, and trying again carries on', withLibrary({}, async (r) => {
  const { p } = r;
  await begin(r, { question: 'First?', enough: false, learned: '' }); await r.button('Interview me').click(); await agree(r); await p.locator('.turn.claude:not(.live)').waitFor();
  await r.answer({}, { kind: 'offline' }); await tell(r, 'My long answer');
  assert.match(await p.locator('.log').innerText(), /My long answer[\s\S]*Couldn't reach Claude/);
  await r.answer({ question: 'Second?', enough: false, learned: '' }); await r.button('Try again').click(); await r.wait(600);
  assert.match(await p.locator('.log').innerText(), /Second\?/); assert.equal((await last(r)).talk.at(-1).text, 'My long answer');
}));

test('the page is typed in like a document: Enter, Bold, Heading, List and paste come out right', withLibrary(own, async (r) => {
  const { p } = r;
  await r.open(); await r.button('New prompt').first().waitFor(); await p.keyboard.press('Alt+KeyV'); await r.button('New profile').click(); await r.wait(); await r.button('Write it yourself').click(); await r.wait();
  await page(r).click(); await p.keyboard.type('How I open'); await r.button('Heading').click();
  await p.keyboard.press('Enter'); await p.keyboard.type('Start with '); await p.keyboard.press('Control+b'); await p.keyboard.type('the mistake'); await p.keyboard.press('Control+b'); await p.keyboard.type('.');
  await p.keyboard.press('Enter'); await r.button('List').click(); await p.keyboard.type('one'); await p.keyboard.press('Enter'); await p.keyboard.type('two'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  const other = await r.ctx.newPage(); await other.setContent('<textarea></textarea>'); await other.locator('textarea').fill('## Pasted\n\n- a\n- b'); await other.locator('textarea').selectText(); await other.keyboard.press('Control+c'); await other.close(); await p.bringToFront();
  await p.keyboard.press('Control+v'); await p.locator('#pl-voice-name').fill('Videos'); await p.keyboard.press('Control+s'); await r.wait(500);
  assert.equal((await saved(r)).at(-1)?.page, '## How I open\n\nStart with **the mistake**.\n\n- one\n- two\n\n## Pasted\n\n- a\n- b');
  assert.equal(await r.sent(), 0); assert.equal(await r.box(), '');
}));

test('opening a page and saving it again changes nothing', withLibrary(own, async (r) => {
  await edit(r, null); await page(r).click(); await r.p.keyboard.type('x'); await r.p.keyboard.press('Backspace');
  await r.p.keyboard.press('Control+s'); await r.wait(500);
  assert.equal((await saved(r))[0].page, PROFILE.page);
}));

test('changing the page by chat: Claude gets it as it stands, and Undo takes it back', withLibrary(own, async (r) => {
  await edit(r, change(`${PROFILE.page}\n\n## Emergencies\n\nCall first.`, 'Added emergencies.')); await tell(r, 'in an emergency we call first', true);
  assert.equal((await last(r)).page, PROFILE.page);
  assert.match(await page(r).innerText(), /Emergencies/); assert.equal(await page(r).locator('.fresh').count(), 2, 'only what is new is marked');
  await r.button('Undo').click(); await r.wait(200); assert.ok(!(await page(r).innerText()).includes('Emergencies'));
  assert.equal((await saved(r))[0].page, PROFILE.page);
}));

test('typing on the page while Claude works is never overwritten', withLibrary(own, async (r) => {
  const { p } = r;
  await edit(r); await r.answer(change('Short now.'), { delay: 150 }); await p.locator('#pl-say').fill('shorter'); await p.keyboard.press('Enter'); await agree(r); await r.wait(100);
  await page(r).click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' MINE'); await p.getByText("Use Claude's page").waitFor(); await p.keyboard.type(' TOO');
  assert.match(await page(r).innerText(), /MINE TOO/, 'the cursor stays where it was');
  await r.button("Use Claude's page").click(); await r.wait(); assert.equal((await page(r).innerText()).trim(), 'Short now.');
  await r.button('Undo').click(); await r.wait(); assert.match(await page(r).innerText(), /MINE TOO/);
}));

test('trying it: the real text is used, what could be anyone is shown, and the answers fix the page', withLibrary(own, async (r) => {
  const { p } = r, generic = [{ words: 'Thank you for reaching out!', question: 'How do you open?' }, { words: 'not in the result', question: 'Hm?' }];
  await edit(r); await r.button('Try it').click(); await r.wait(); await p.locator('#pl-need').fill('A reply to Dana');
  await r.answer({ result: 'Hi Dana,\n\nThank you for reaching out! Ana' }, { answers: { check: { generic } } }); await r.button('Try it', { exact: true }).click(); await agree(r); await p.locator('#pl-g-0').waitFor();
  assert.equal(await p.locator('.form q').count(), 1, 'only words that really are in the result');
  const first = (await r.calls())[0].messages[0].content; assert.ok(first.startsWith('<profile>\n# Rivera Plumbing') && first.endsWith('\n\nA reply to Dana'));
  await p.locator('#pl-g-0').fill('We say what the noise is'); await r.answer({ page: `${PROFILE.page}\n\nOpen with the cause.`, reply: 'Added.' }); await r.button('Fix my page').click(); await p.locator('.changed').waitFor();
  assert.equal((await last(r)).answers[0].answer, 'We say what the noise is'); assert.match(await page(r).innerText(), /Open with the cause/);
  assert.equal((await saved(r))[0].page, PROFILE.page, 'nothing is saved before Save');
}));

test('without a key, Try it puts the page and the request in the message box and sends nothing', withLibrary(own, async (r) => {
  await edit(r, null); await r.button('Try it').click(); await r.wait(); await r.p.locator('#pl-need').fill('A reply to Dana'); await r.button('Try it in chat').click(); await r.wait(900);
  assert.match(await r.box(), /# Rivera Plumbing.*A reply to Dana$/); assert.equal(await r.sent(), 0);
}));

test('only a web address the person gave can be opened, and there is no searching', withLibrary({}, async (r) => {
  await begin(r, MADE, 'We are at riveraplumbing.com/about, mail ana@example.com'); await r.answer(MADE, { pages: ['https://riveraplumbing.com/about'], pause: true });
  await r.button('Quick start').click(); await agree(r); await page(r).waitFor();
  const [one, two] = await r.calls();
  assert.deepEqual(one.tools.map((t) => [t.name, t.allowed_domains]), [['web_fetch', ['riveraplumbing.com']]]);
  // A long read comes back in parts. Everything is given back as it was.
  assert.deepEqual(two.messages[0], one.messages[0]); assert.deepEqual(two.messages[1].content.map((b) => b.type), ['thinking', 'server_tool_use', 'web_fetch_tool_result']);
  assert.equal(two.messages[1].content[0].signature, 'SIGNED'); assert.deepEqual(two.messages[1].content[1].input, { url: 'https://riveraplumbing.com' });
}));

test('where reading web pages is switched off, Claude still helps', withLibrary({}, async (r) => {
  await begin(r, MADE, 'See riveraplumbing.com'); await r.answer(MADE, { kind: 'no-web' }); await r.button('Quick start').click(); await agree(r); await page(r).waitFor();
  assert.equal((await r.calls()).at(-1).tools, undefined);
}));

test('someone who agreed to the old list is asked again before anything is sent', withLibrary(own, async (r) => {
  await edit(r, change('x'));
  await r.sw.evaluate(() => new Promise((done) => { const o = indexedDB.open('prompts-handled', 1); o.onsuccess = () => { const t = o.result.transaction('secret', 'readwrite'); t.objectStore('secret').put({ terms: 2, at: 1 }, 'agreed'); t.oncomplete = () => { o.result.close(); done(); }; }; }));
  await r.p.locator('#pl-say').fill('shorter'); await r.p.keyboard.press('Enter'); await r.wait();
  assert.match(await r.p.locator('#pl-ask-more').innerText(), /whole profile you picked/);
  await r.button('Not now').click(); await r.wait(150);
  assert.equal((await r.calls()).length, 0); assert.equal(await r.p.locator('#pl-say').inputValue(), 'shorter');
}));

const MANY = { seed: { voiceId: 'v3', voiceFolders: [{ id: 'f', name: 'Roofers' }], voices: Array.from({ length: 300 }, (_, i) => ({ id: `v${i}`, name: `Client ${i}`, page: `They like ${i === 250 ? 'woodworking' : 'plain words'}.`, folder: i < 4 ? 'f' : null, key: null })) } };
test('300 profiles: found by typing in the menu and the list, kept in folders, and the last used on top', withLibrary(MANY, async (r) => {
  const { p } = r;
  await r.open(); await p.keyboard.press('Alt+KeyV'); await p.keyboard.type('woodwork'); await p.keyboard.press('Enter'); await r.wait();
  assert.match(await p.locator('#pl-chip').innerText(), /Client 250/);
  await p.keyboard.press('Alt+KeyV'); assert.match(await p.locator('.vlist .vpick').first().innerText(), /Client 250/); await r.button('All profiles').click(); await r.wait();
  await r.button('Roofers 4').click(); await r.wait(); assert.equal(await p.locator('.pane .row').count(), 4);
  await r.button('Delete folder').click(); await r.button('Delete folder').last().click(); await r.wait(400);
  assert.deepEqual([(await saved(r)).length, (await r.store()).voiceFolders.length], [300, 0]);
  await p.locator('#pl-pfind').fill('client 77'); await r.wait(); await p.keyboard.press('Enter'); await r.wait();
  assert.match(await p.locator('#pl-chip').innerText(), /Client 77/); assert.equal(await r.box(), '');
}));
