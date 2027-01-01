// Making, trying and keeping profiles: in a chat and by hand. A fake Claude answers.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, PROFILE } = require('./helpers.cjs');
const own = { seed: { voices: [PROFILE], voiceId: 'v1' } };
const page = (r) => r.p.locator('#pl-page'), saved = async (r) => (await r.store()).voices ?? [];
const last = async (r) => JSON.parse((await r.calls()).at(-1).messages[0].content);
// What Claude sends back in the chat. change() has a whole new page in it.
const turn = (reply, more = {}) => ({ reply, look: '', changed: false, name: '', page: '', learned: '', ...more });
const change = (page, reply = 'Done.', more = {}) => turn(reply, { changed: true, page, ...more });
const MADE = change('## The opening\n\nOpen with the mistake, because people stay to see it fixed.\n\n> I glued this table together upside down.', 'I put your opening on the page. When do you open differently?', { name: 'Slow Bench videos' });
const log = (r) => r.p.locator('.log').innerText();
// To the chat of a new profile, with a key.
async function begin(r, answer) { await r.open(); await r.claude(answer); await r.button('New profile').last().click(); await r.wait(); }
async function edit(r, answer = {}) { await r.open(); if (answer) await r.claude(answer); await r.p.keyboard.press('Alt+KeyV'); await r.button('Edit Rivera Plumbing').click(); await r.wait(); }
const agree = (r) => r.button('I agree, send it').click();
async function tell(r, text, first = false) { await r.p.locator('#pl-say').fill(text); await r.p.keyboard.press('Enter'); if (first) await agree(r); await r.wait(600); }

test('a new profile is one chat: say it, see the page appear, answer, and Save', withLibrary({}, async (r) => {
  const { p } = r;
  await begin(r, MADE);
  assert.equal(await p.locator('#pl-say').evaluate((x) => x === x.getRootNode().activeElement), true, 'ready to type');
  await tell(r, 'My woodworking videos start with the mistake, so people stay', true);
  assert.equal(await page(r).locator('h2').innerText(), 'The opening'); assert.ok(!/[#>]/.test(await page(r).innerText()), 'no Markdown signs');
  assert.equal(await p.locator('#pl-voice-name').inputValue(), MADE.name);
  assert.equal(await p.locator('#pl-say').evaluate((x) => x === x.getRootNode().activeElement), true, 'the next answer goes in the chat, not on the page');
  assert.match(await log(r), /When do you open differently\?[\s\S]*Not word for word what you gave/, 'an example the person never gave is pointed out');
  await r.answer(turn('What did you do last time?')); await r.button('Skip this question').click(); await r.wait(500);
  assert.match((await last(r)).talk.at(-1).text, /skipped/); assert.equal((await last(r)).page, MADE.page); assert.equal((await last(r)).talk[0].text, 'My woodworking videos start with the mistake, so people stay');
  assert.equal((await saved(r)).length, 0);
  await r.button('Save', { exact: true }).click(); await r.wait(500);
  assert.deepEqual((await saved(r)).map((v) => [v.name, v.page]), [[MADE.name, MADE.page]]); assert.equal(await r.sent(), 0);
}));

test('a long chat is used from beginning to end', withLibrary({}, async (r) => {
  await begin(r, turn('Question?')); await tell(r, 'My videos', true);
  for (let i = 0; i < 12; i++) await tell(r, `Answer ${i}`);
  const { talk } = await last(r);
  assert.equal(talk.length, 25); assert.equal(talk[0].text, 'My videos'); assert.equal(talk[2].text, 'Answer 0'); assert.equal(talk.at(-1).text, 'Answer 11');
}));

test('the chat survives a refresh, and is waiting where it was', withLibrary({}, async (r) => {
  const { p } = r;
  await begin(r, turn('What did you do first?')); await tell(r, 'My videos', true); await tell(r, 'I cut the legs'); await p.locator('#pl-say').fill('half an ans'); await r.wait(1900);
  await p.reload(); await r.wait(600); await r.open(); await r.button('Continue').or(r.button('Carry on')).first().click(); await r.wait();
  assert.match(await log(r), /I cut the legs/); assert.equal(await p.locator('#pl-say').inputValue(), 'half an ans');
  await p.keyboard.press('Escape'); await r.wait(); assert.equal((await saved(r)).length, 0);
}));

test('an interview left unfinished in 2.1.0 carries on as a chat', withLibrary({ seed: { 'half:old': { at: 'old', id: null, step: 'interview', from: 'home', name: '', page: '', folder: null, key: null, before: '["","",null,null]', given: 'My woodworking videos', questions: null, askedFor: '', talk: [{ from: 'claude', text: 'What did you do first?' }, { from: 'person', text: 'I cut the legs' }], enough: false, chat: [], input: 'not sent yet', undo: [], need: '', result: '', generic: null, off: '', learned: '', opened: [], left: 1 } } }, async (r) => {
  await r.open(); await r.claude(turn('And then?')); await r.button('Continue').or(r.button('Carry on')).first().click(); await r.wait();
  assert.match(await log(r), /My woodworking videos[\s\S]*What did you do first\?[\s\S]*I cut the legs/); assert.equal(await r.p.locator('#pl-say').inputValue(), 'not sent yet');
  await r.p.locator('#pl-say').press('Enter'); await agree(r); await r.wait(600);
  assert.deepEqual((await last(r)).talk.map((t) => t.text), ['My woodworking videos', 'What did you do first?', 'I cut the legs', 'not sent yet']);
}));

test('a message that was waiting for an answer when the tab closed can be sent again, once', withLibrary({ seed: { 'half:old': { at: 'old', id: null, step: 'page', from: 'home', name: '', page: '', folder: null, key: null, before: '["","",null,null]', chat: [{ from: 'person', text: `My videos. ${'Long. '.repeat(200)}END` }], input: '', undo: [], need: '', result: '', generic: null, off: '', learned: '', opened: [], left: 1 } } }, async (r) => {
  await r.open(); await r.claude(turn('What do you film first?')); await r.button('Continue').or(r.button('Carry on')).first().click(); await r.wait();
  assert.ok(!/END/.test(await log(r))); await r.button('Show all').click(); assert.match(await log(r), /END/);
  await r.answer({}, { kind: 'offline' }); await r.button('Carry on').click(); await agree(r); await r.wait(500);
  assert.match(await r.p.locator('#pl-say').inputValue(), /^My videos[\s\S]*END$/, 'not lost when it fails');
  await r.answer(turn('What do you film first?')); await r.p.locator('#pl-say').press('Enter'); await r.wait(600);
  assert.equal((await last(r)).talk.length, 1); assert.match(await log(r), /What do you film first\?/); assert.equal(await r.button('Carry on').count(), 0);
}));

test('a failed message goes back in the box, and sending it again carries on', withLibrary({}, async (r) => {
  const { p } = r;
  await begin(r, turn('First?')); await tell(r, 'My videos', true);
  await r.answer({}, { kind: 'offline' }); await tell(r, 'My long answer');
  assert.match(await log(r), /Couldn't reach Claude/); assert.equal(await p.locator('#pl-say').inputValue(), 'My long answer');
  await r.answer(turn('Second?')); await p.locator('#pl-say').press('Enter'); await r.wait(600);
  assert.match(await log(r), /Second\?/); assert.equal((await last(r)).talk.at(-1).text, 'My long answer');
}));

test('the page is typed in like a document: Enter, Bold, Heading, List and paste come out right', withLibrary(own, async (r) => {
  const { p } = r;
  await r.open(); await r.button('New prompt').first().waitFor(); await p.keyboard.press('Alt+KeyV'); await r.button('New profile').click(); await r.wait(); await r.button('Write it yourself').click(); await r.wait(); await p.keyboard.type('How I open'); await r.button('Heading').click();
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

test('sent to a website, Claude opens only that site, and says what it read', withLibrary({}, async (r) => {
  await begin(r, MADE); await r.answer(MADE, { pages: ['https://riveraplumbing.com/about'], pause: true });
  await tell(r, 'Everything is at riveraplumbing.com/about, mail ana@example.com', true); await page(r).locator('h2').waitFor();
  const [one, two] = await r.calls();
  assert.deepEqual(one.tools.map((t) => [t.name, t.allowed_domains]), [['web_fetch', ['riveraplumbing.com']]], 'no searching');
  // A long read comes back in parts. Everything is given back as it was.
  assert.deepEqual(two.messages[0], one.messages[0]); assert.deepEqual(two.messages[1].content.map((b) => b.type), ['thinking', 'server_tool_use', 'web_fetch_tool_result']);
  assert.equal(two.messages[1].content[0].signature, 'SIGNED'); assert.deepEqual(two.messages[1].content[1].input, { url: 'https://riveraplumbing.com' });
  assert.match(await log(r), /Claude read riveraplumbing\.com\/about/); assert.equal(await r.p.locator('.read a').getAttribute('href'), 'https://riveraplumbing.com/about');
}));

test('a GitHub project can be read from its link, and a page that will not open is named', withLibrary({}, async (r) => {
  await begin(r, turn('Paste it here?')); await r.answer(turn('Paste it here?'), { pages: ['x'], missing: true }); await tell(r, 'go grab https://github.com/rivera/quotes', true);
  const sent = (await r.calls())[0]; assert.deepEqual(sent.tools[0].allowed_domains, ['github.com', 'raw.githubusercontent.com']);
  assert.ok(JSON.parse(sent.messages[0].content).addresses.includes('https://raw.githubusercontent.com/rivera/quotes/HEAD/README.md'));
  assert.match(await log(r), /couldn't open riveraplumbing\.com[\s\S]*paste the text/i); assert.ok(!/Claude read/.test(await log(r)));
}));

test('where reading web pages is switched off, Claude still helps and says so', withLibrary({}, async (r) => {
  await begin(r, MADE); await r.answer(MADE, { kind: 'no-web' }); await tell(r, 'See riveraplumbing.com', true); await page(r).locator('h2').waitFor();
  assert.equal((await r.calls()).at(-1).tools, undefined); assert.match(await log(r), /switched off for your Claude organization/);
}));

const SITES = [{ url: 'https://dayton.example.com/rivera', title: 'Dayton plumbers' }, { url: 'https://reviews.example.org/rivera/', title: '' }];
const FOUND = { found: [{ fact: 'Rivera Plumbing opened in 1998.', source: 'https://dayton.example.com/rivera' }, { fact: 'They are in Denton.', source: 'https://www.reviews.example.org/rivera' }, { fact: 'Made up.', source: 'https://nowhere.example.net/' }], reply: 'I found no opening hours.' };
const LOOK = turn("I'll look that up.", { look: 'When Rivera Plumbing in Dayton opened' });
test('asked to research, Claude searches, shows each source, and only what is ticked can go on the page', withLibrary(own, async (r) => {
  const { p } = r;
  await edit(r, LOOK); await r.answer(LOOK, { answers: { research: FOUND }, search: SITES }); await tell(r, 'Go research when we opened', true); await p.locator('.offer').waitFor();
  const calls = await r.calls(); assert.equal(calls.length, 2);
  assert.equal(calls[0].tools, undefined, 'the chat itself can never search'); assert.deepEqual(calls[1].tools.map((t) => t.name), ['web_search', 'web_fetch']);
  assert.ok(!('page' in calls[1].output_config.format.schema.properties), 'a search has no way to change the page');
  assert.equal(await p.locator('#pl-say').evaluate((x) => x === x.getRootNode().activeElement), true);
  assert.equal(await p.locator('.offer input').count(), 2); assert.match(await log(r), /couldn't be confirmed/, 'a source that was not in the results is left out');
  assert.deepEqual(await p.locator('.offer a').evaluateAll((all) => all.map((a) => a.href)), SITES.map((x) => x.url));
  assert.equal(await r.button('Undo').count(), 0, 'nothing is on the page yet');
  await p.locator('.offer input').nth(1).uncheck(); await r.answer(change(`${PROFILE.page}\n\nOpen since 1998.`)); await r.button('Use the one I ticked').click(); await r.wait(600);
  const told = (await last(r)).talk.at(-1); assert.equal(told.from, 'app'); assert.match(told.text, /may go on the page:\n- Rivera Plumbing opened in 1998\.[\s\S]*never use it:\n- They are in Denton/);
  assert.match(await page(r).innerText(), /Open since 1998/); assert.equal(await p.locator('.offer').count(), 0); assert.equal((await saved(r))[0].page, PROFILE.page);
}));

test('when nobody asked for a search, it waits for a button', withLibrary(own, async (r) => {
  await edit(r, LOOK); await r.answer(LOOK, { answers: { research: FOUND }, search: SITES }); await tell(r, 'We opened a long time ago', true);
  assert.equal((await r.calls()).length, 1); assert.match(await log(r), /Search the web for this\?/);
  await r.button('Search the web', { exact: true }).click(); await r.p.locator('.offer input').first().waitFor(); assert.equal((await r.calls()).length, 2);
  await r.button('Use none').click(); await r.wait(200); assert.equal(await r.p.locator('.offer').count(), 0); assert.match(await log(r), /opened in 1998/, 'still there to read');
}));

test('a search that fails can be tried again, and says why when it is switched off', withLibrary(own, async (r) => {
  await edit(r, LOOK); await r.answer(LOOK, { kind: 'no-search' }); await tell(r, 'look up when we opened', true); await r.wait(400);
  assert.match(await log(r), /Web search is switched off/);
  await r.answer(LOOK, { answers: { research: FOUND }, search: SITES }); await r.button('Search the web', { exact: true }).click(); await r.p.locator('.offer input').first().waitFor();
}));

test('a text file dropped on a new profile waits in the message box', withLibrary({}, async (r) => {
  await begin(r, MADE);
  await r.p.evaluate(() => { const data = new DataTransfer(); data.items.add(new File(['We open with the mistake.'], 'notes.txt', { type: 'text/plain' })); document.querySelector('#prompt-library-host').shadowRoot.querySelector('#pl-page').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, composed: true, cancelable: true })); });
  await r.wait(400); assert.equal(await r.p.locator('#pl-say').inputValue(), 'From notes.txt:\nWe open with the mistake.'); assert.equal((await r.calls()).length, 0);
}));

test('someone who agreed to the old list is asked again before anything is sent', withLibrary(own, async (r) => {
  await edit(r, change('x'));
  await r.sw.evaluate(() => new Promise((done) => { const o = indexedDB.open('prompts-handled', 1); o.onsuccess = () => { const t = o.result.transaction('secret', 'readwrite'); t.objectStore('secret').put({ terms: 3, at: 1 }, 'agreed'); t.oncomplete = () => { o.result.close(); done(); }; }; }));
  await r.p.locator('#pl-say').fill('shorter'); await r.p.keyboard.press('Enter'); await r.wait();
  assert.match(await r.p.locator('#pl-ask-more').innerText(), /whole profile you picked[\s\S]*searches the web/);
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
