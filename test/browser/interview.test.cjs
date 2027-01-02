// The three ways to chat about a prompt: Just chat, Quick interview and Grill me, with a fake Claude. The same ways for a profile are in profile.test.cjs.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs'), { TYPES } = require('../../extension/prompter.js');
const own = { seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f1', name: 'Mail', prompts: [{ id: 'p1', title: 'Hello', body: 'Say hi to {{First name}}.', key: null }] }] } } };
const asks = (reply, more = {}) => ({ reply, suggest: '', finished: false, changed: false, title: '', business: true, prompt: '', ...more });
const writes = (reply, prompt, more = {}) => asks(reply, { changed: true, prompt, ...more });
const way = (r, name) => r.button(name, { exact: true }), say = (r) => r.p.locator('#pl-say'), log = (r) => r.p.locator('.log').innerText(), doc = (r) => r.p.locator('.right .doc').innerText();
const on = (r) => r.p.evaluate(() => document.querySelector('#prompt-library-host').shadowRoot.activeElement?.id);
const picked = (r) => r.p.locator('.modes [aria-pressed=true]').innerText(), started = (r) => r.calls().then((c) => c.length);
// What was sent last: the JSON, and which way the instructions describe.
async function sent(r) { const c = (await r.calls()).at(-1), rules = typeof c.system === 'string' ? c.system : c.system.map((s) => s.text).join('\n'); return { ...JSON.parse(c.messages[0].content), rules, tools: c.tools, how: /a quick interview\./.test(rules) ? 'interview' : /grill them/.test(rules) ? 'grill' : 'chat', fields: Object.keys(c.output_config.format.schema.properties) }; }
// Agreed already, so a message that gets out by mistake would really be sent.
async function begin(r, answer) { await r.open(); await r.claude(answer); await r.sw.evaluate(() => KeyStore.agree()); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.wait(200); }
async function fresh(r, answer) { await begin(r, answer); await r.button('New prompt').first().click(); await r.wait(); }
async function saved(r, answer) { await begin(r, answer); await r.button('Change Hello').click(); await r.wait(); }
const press = async (r, name) => { await way(r, name).click(); await r.wait(600); };
const tell = async (r, text, answer) => { if (answer) await r.answer(answer); await say(r).fill(text); await r.p.keyboard.press('Enter'); await r.wait(600); };

test('a new prompt starts on Just chat, and that asks for a prompt exactly as before', withLibrary(own, async (r) => {
  await fresh(r, { kind: 'writing', title: 'Quiet quote', folder: 'Mail', business: true, prompt: 'Email {{First name}}.', note: 'Short.' });
  assert.equal(await picked(r), 'Just chat'); assert.equal(await on(r), 'pl-say'); assert.equal(await r.button('Write it for me').count(), 1);
  await press(r, 'Just chat'); assert.equal(await started(r), 0, 'it waits for the person');
  await tell(r, 'email to a quiet lead'); const x = await sent(r);
  assert.equal(x.need, 'email to a quiet lead'); assert.ok(!('talk' in x) && !('prompt' in x)); assert.match(x.rules, /Write a new prompt that does what the person describes/); assert.equal(x.how, 'chat');
  assert.match(await log(r), /Here it is, with variables for First name\. Short\./); assert.equal(await r.button('Make it better').count(), 1);
  await tell(r, 'shorter', { reply: 'Done.', changed: true, title: '', prompt: 'Hi {{First name}}.' }); const y = await sent(r);
  assert.deepEqual(y.fields, ['reply', 'changed', 'title', 'prompt']); assert.ok(!/interview/i.test(y.rules));
  assert.equal(await r.button('Skip this question').count(), 0);
}));

test('Grill me starts at once with what was typed, and every answer goes into the prompt', withLibrary(own, async (r) => {
  await fresh(r, asks('What should happen after they read it?', { suggest: 'They call us.' }));
  await r.p.locator('#pl-type').click(); await r.p.locator('.type .menu').getByRole('button', { name: /^Writing/ }).click(); await r.wait(600);
  await say(r).fill('replies to bad reviews'); await press(r, 'Grill me');
  let x = await sent(r); assert.equal(x.how, 'grill'); assert.deepEqual(x.talk, [{ from: 'person', text: 'replies to bad reviews' }]); assert.equal(x.prompt, ''); assert.equal(x.tools, undefined, 'no searching'); assert.ok(!('folders' in x));
  assert.deepEqual(Object.keys(TYPES).filter((k) => x.rules.includes(TYPES[k])), ['writing'], 'the rules of the picked type'); assert.ok(x.profiles[0].does && !('signer' in x.profiles[0]));
  // There is no prompt yet, so nothing to fill in or use.
  assert.equal(await r.p.locator('.tabs').count(), 0); assert.equal(await r.p.locator('.foot .main').count(), 0); assert.equal(await r.p.locator('.modes button').count(), 3); assert.match(await r.p.locator('.uses').innerText(), /^Sends what you type, this chat and what you told it about Rivera Plumbing/);
  // The suggestion, then the first version.
  await r.answer(writes('"Polite" could be anyone. How did the last good one begin?', 'Reply to {{Review}}.', { title: 'Review reply', business: false })); await r.button('Use this answer').click(); await r.wait(600);
  assert.equal((await sent(r)).talk.at(-1).text, 'They call us.'); assert.match(await doc(r), /Reply to Review\./); assert.equal(await r.p.locator('#pl-title').inputValue(), 'Review reply'); assert.equal(await r.p.locator('#pl-include').isChecked(), false);
  assert.match(await log(r), /This is the first version[\s\S]*How did the last good one begin\?/, 'the question comes last'); assert.equal(await r.button('Fill in the variables').count(), 1); assert.match(await r.p.locator('.uses').innerText(), /No profile is sent/);
  await tell(r, 'With an apology', writes('Anything it must never promise?', 'Reply to {{Review}}.\n\nStart with an apology.')); x = await sent(r);
  assert.equal(x.prompt, 'Reply to {{Review}}.'); assert.equal(x.title, 'Review reply'); assert.deepEqual(Object.keys(TYPES).filter((k) => x.rules.includes(TYPES[k])), ['writing']);
  assert.match(await r.p.locator('.changed').innerText(), /Claude changed the highlighted lines/); assert.equal(await r.p.locator('.doc ins').innerText(), 'Start with an apology.');
  // A turn that only asks changes nothing, and Undo takes back a whole answer.
  await r.answer(asks('What do they usually complain about?')); await r.button('Skip this question').click(); await r.wait(600); assert.match(await doc(r), /Start with an apology/);
  await r.button('Undo').click(); await r.wait(150); assert.ok(!(await doc(r)).includes('apology')); assert.equal(await r.button('Skip this question').count(), 1, 'the question still stands');
  await r.button('Redo').click(); await r.wait(150); assert.match(await doc(r), /apology/);
  await tell(r, 'Being late', writes('All set. It is ready to fill in and use.', 'Reply to {{Review}}.\n\nStart with an apology for being late.', { finished: true }));
  assert.equal(await r.button('Skip this question').count(), 0); assert.equal(await r.p.locator('.suggest').count(), 0);
  const n = await started(r); await press(r, 'Grill me'); assert.equal(await started(r), n, 'it is finished, so pressing it again costs nothing');
  await r.button('Save', { exact: true }).click(); await r.wait(); const p = (await r.prompts()).find((x) => x.title === 'Review reply'); assert.equal(p.body, 'Reply to {{Review}}.\n\nStart with an apology for being late.'); assert.equal(p.business, false); assert.equal(await r.sent(), 0);
}));

test('Quick interview starts without a word typed, and a suggestion can be changed first', withLibrary(own, async (r) => {
  await fresh(r, asks('What is it for?', { suggest: 'Emails to leads' })); await press(r, 'Quick interview');
  const x = await sent(r); assert.equal(x.how, 'interview'); assert.equal(x.talk[0].text, 'Interview me for this prompt.'); assert.match(x.rules, /hasn't picked a type/); assert.equal(await on(r), 'pl-say'); assert.equal(await say(r).getAttribute('placeholder'), 'Your answer');
  // What was half typed stays, and a second Enter on the button doesn't send the suggestion.
  await say(r).fill('Hmm.'); await r.button('Change it first').focus(); await r.p.keyboard.press('Enter'); await r.p.keyboard.press('Enter'); await r.wait(200);
  assert.equal(await say(r).inputValue(), 'Hmm.\nEmails to leads'); assert.equal(await started(r), 1); assert.equal(await r.p.locator('.suggest').count(), 0);
  await r.wait(600); await r.p.keyboard.type(' who went quiet'); await r.answer(writes('Who reads it?', 'Email {{First name}}.', { title: 'Quiet lead' })); await r.p.keyboard.press('Enter'); await r.wait(600);
  assert.equal((await sent(r)).talk.at(-1).text, 'Hmm.\nEmails to leads who went quiet'); assert.match(await doc(r), /Email First name\./);
}));

test('a saved prompt is interviewed about what should be better, and switching ways halfway works', withLibrary(own, async (r) => {
  await saved(r, asks('What goes wrong with it now?'));
  assert.equal(await picked(r), 'Just chat'); await press(r, 'Quick interview'); let x = await sent(r);
  assert.equal(x.talk[0].text, 'Interview me about this prompt.'); assert.equal(x.prompt, 'Say hi to {{First name}}.'); assert.equal(x.title, 'Hello'); assert.match(x.rules, /make one of their saved prompts better/); assert.ok(!x.fields.includes('business')); for (const how of Object.values(TYPES)) assert.ok(!x.rules.includes(how));
  // The title stays, and a lost variable is pointed out.
  await tell(r, 'Too stiff', writes('How would you say it out loud?', 'Say a warm hi.')); assert.match(await log(r), /These variables were removed or changed: First name\s+How would you say it out loud\?/); assert.equal(await r.p.locator('#pl-title').inputValue(), 'Hello');
  await r.answer(asks('"Warm" could be anyone. Show me one.')); await press(r, 'Grill me'); x = await sent(r); assert.equal(x.how, 'grill'); assert.equal(x.talk.at(-1).text, 'Grill me about this prompt.'); assert.ok(x.talk.length > 4, 'it knows what was said before');
  // Just chat leaves the question alone. Going back to it costs nothing.
  const n = await started(r); await press(r, 'Just chat'); assert.equal(await r.button('Skip this question').count(), 0); assert.equal(await r.button('Make it better').count(), 1); await press(r, 'Grill me'); assert.equal(await started(r), n); assert.equal(await r.button('Skip this question').count(), 1);
  await press(r, 'Just chat'); await tell(r, 'shorter', { reply: 'Done.', changed: true, title: '', prompt: 'Hi.' }); assert.equal((await sent(r)).how, 'chat'); assert.match(await doc(r), /Hi\.$/);
  await r.answer(asks('What else?')); await press(r, 'Grill me'); assert.equal((await sent(r)).talk.at(-1).text, 'Grill me about this prompt.', 'after a change by chat it starts again');
  await r.button('Undo').click(); await r.wait(150); await r.button('Undo').click(); await r.wait(150); assert.match(await doc(r), /Say hi to First name\./);
}));

test('[P0] Stop and a failure give the message back, and the way stays picked', withLibrary(own, async (r) => {
  await fresh(r, {}); await r.answer({}, { kind: 'offline' }); await say(r).fill('replies to reviews'); await press(r, 'Grill me');
  assert.match(await r.p.locator('.notice.wrong').innerText(), /Couldn't reach Claude/); assert.equal(await say(r).inputValue(), 'replies to reviews'); assert.equal(await picked(r), 'Grill me'); assert.equal(await r.p.locator('#pl-type').count(), 1);
  await r.answer(asks('What for?', { suggest: 'For Google.' }), { delay: 300 }); await r.button('Start').click(); await r.wait(); assert.ok(await way(r, 'Just chat').isDisabled(), 'no switching while Claude works');
  await r.button('Stop').click(); await r.wait(); assert.equal(await say(r).inputValue(), 'replies to reviews'); assert.match(await r.p.locator('.toast').innerText(), /Your message is back in the box/);
  await r.answer(asks('What for?', { suggest: 'For Google.' })); await say(r).focus(); await r.p.keyboard.press('Enter'); await r.wait(600); assert.equal((await sent(r)).how, 'grill'); assert.deepEqual((await sent(r)).talk.map((t) => t.text), ['replies to reviews']);
  // A button's message isn't put in the box, and the question and its suggestion come back.
  await r.answer({}, { kind: 'offline' }); await say(r).fill('half an ans'); await r.button('Use this answer').click(); await r.wait(600); assert.equal(await say(r).inputValue(), 'half an ans'); assert.match(await r.p.locator('.suggest').innerText(), /For Google\./); assert.equal(await r.button('Skip this question').count(), 1); assert.ok(!(await log(r)).includes('You'));
  await r.answer({}, { kind: 'nonsense' }); await r.button('Skip this question').click(); await r.wait(600); assert.match(await r.p.locator('.notice.wrong').innerText(), /couldn't be used/); assert.equal(await say(r).inputValue(), 'half an ans');
  // An empty start that fails can be pressed again.
  await r.p.keyboard.press('Escape'); await r.wait(); await r.button('New prompt').first().click(); await r.wait(); await r.answer({}, { kind: 'offline' }); await press(r, 'Quick interview'); assert.equal(await say(r).inputValue(), ''); await r.answer(asks('What is it for?')); await press(r, 'Quick interview'); assert.match(await log(r), /What is it for\?/);
}));

test('[P0] before there is a prompt, nothing said is lost by leaving, closing or a refresh', withLibrary(own, async (r) => {
  await fresh(r, asks('What should they do next?')); await say(r).fill('replies to bad reviews'); await press(r, 'Quick interview'); await tell(r, 'Call us', asks('Who writes them?')); await say(r).fill('half an ans');
  await r.p.keyboard.press('Escape'); await r.wait(1800);      // long enough for the draft to be saved
  const row = r.p.locator('.pane .row').first(); assert.match(await row.innerText(), /replies to bad reviews\s+Claude asked you something\s+Continue/);
  await r.button('Continue').or(row.locator('.use')).first().click(); await r.wait(); assert.equal(await say(r).inputValue(), 'half an ans', 'only what was being typed'); assert.match(await log(r), /Call us[\s\S]*Who writes them\?/); assert.equal(await r.button('Skip this question').count(), 1);
  await r.p.keyboard.press('Alt+KeyQ'); await r.wait(); await r.p.keyboard.press('Alt+KeyQ'); await r.wait(); assert.match(await log(r), /Who writes them\?/); assert.equal(await say(r).inputValue(), 'half an ans');
  // The chat isn't kept, so what was said waits in the box.
  await r.wait(1700); await r.p.reload(); await r.wait(500); await r.open(); await r.p.locator('.pane .row .use').first().click(); await r.wait();
  assert.equal(await say(r).inputValue(), 'replies to bad reviews\nCall us\nhalf an ans'); assert.equal(await picked(r), 'Just chat'); assert.equal(await r.p.locator('#pl-type').count(), 1);
  // And it can go straight into the other way.
  await r.answer(writes('Anything to avoid?', 'Reply to {{Review}}.')); await press(r, 'Grill me'); assert.match(await doc(r), /Reply to Review/);
  await r.wait(1700); await r.p.reload(); await r.wait(500); await r.open(); await r.p.locator('.pane .row .use').first().click(); await r.wait(); assert.equal(await r.p.locator('#pl-body').inputValue(), 'Reply to {{Review}}.');
}));

test('leaving while Claude thinks of its question, and a refresh then, keep what was typed', withLibrary(own, async (r) => {
  await fresh(r, {}); await r.answer(asks('What should they do next?'), { delay: 300 }); await say(r).fill('replies to bad reviews'); await way(r, 'Grill me').click(); await r.wait(200); await r.p.keyboard.press('Escape'); await r.wait(); assert.match(await r.p.locator('.pane').innerText(), /Claude is working on it/);
  await r.button('Show it').click({ timeout: 9000 }); await r.wait(); assert.match(await log(r), /What should they do next\?/);
  await r.answer(asks('And then?'), { delay: 600 }); await say(r).fill('Call us'); await r.p.keyboard.press('Enter'); await r.wait(1800);
  r.p.on('dialog', (d) => d.accept()); await r.p.reload(); await r.wait(500); await r.open(); await r.p.locator('.pane .row .use').first().click(); await r.wait(); assert.equal(await say(r).inputValue(), 'replies to bad reviews\nCall us');
}));

test('Just chat writes the prompt from what was said so far, with the questions', withLibrary(own, async (r) => {
  await fresh(r, asks('Is it for Google?')); await say(r).fill('replies to bad reviews'); await press(r, 'Quick interview'); await tell(r, 'Yes', asks('Who writes them?')); await press(r, 'Just chat');
  await r.answer({ kind: 'writing', title: 'Review reply', folder: 'Mail', business: true, prompt: 'Reply to {{Review}}.', note: 'Short.' }); await press(r, 'Write it from what I said so far');
  const x = await sent(r); assert.equal(x.need, 'replies to bad reviews\n\nClaude asked: Is it for Google?\n\nYes\n\nClaude asked: Who writes them?'); assert.match(await doc(r), /Reply to Review/); assert.equal(await r.p.locator('.tabs').count(), 1);
}));

// Each answer may be 20,000 characters, and a request 60,000.
const TRIMMED = 'The oldest part of this chat was too long to send along.', REVIEW = { kind: 'writing', title: 'Review reply', folder: 'Mail', business: true, prompt: 'Reply to {{Review}}.', note: 'Short.' };
test('[P0] after a long interview, the prompt is still written, from the newest part that fits', withLibrary(own, async (r) => {
  const said = ['a', 'b', 'c', 'd'].map((x) => `${x.toUpperCase()} starts ${x.repeat(19000)} ${x.toUpperCase()} ends`);
  await fresh(r, asks('Question 1?')); await say(r).fill(said[0]); await press(r, 'Quick interview'); for (const i of [1, 2, 3]) await tell(r, said[i], asks(`Question ${i + 1}?`)); await press(r, 'Just chat');
  // When it fails, nothing is gone and nothing is said about it.
  await r.answer({}, { kind: 'offline' }); await press(r, 'Write it from what I said so far'); assert.match(await r.p.locator('.notice.wrong').innerText(), /Couldn't reach Claude/); assert.ok(!(await log(r)).includes(TRIMMED)); await r.wait(1700);
  const draft = JSON.stringify(Object.entries(await r.store()).filter(([k]) => k.startsWith('draft:'))); for (const x of said) assert.ok(draft.includes(x), 'the draft keeps everything');
  await r.answer(REVIEW); await press(r, 'Write it from what I said so far');
  const x = await sent(r); assert.equal(x.need, ['Claude asked: Question 1?', said[1], 'Claude asked: Question 2?', said[2], 'Claude asked: Question 3?', said[3], 'Claude asked: Question 4?'].join('\n\n'), 'whole messages, without the oldest'); assert.match(await doc(r), /Reply to Review/);
  const shown = await log(r); for (const x of said) assert.ok(shown.includes(x), 'the chat keeps everything'); assert.equal(shown.split(TRIMMED).length, 2, 'it says so once'); assert.ok(shown.indexOf(TRIMMED) < shown.indexOf('Here it is'));
}));

test('[P0] a question from Claude never pushes out the last thing the person said', withLibrary(own, async (r) => {
  const long = `Start ${'a'.repeat(59980)} end`;
  await fresh(r, REVIEW); await tell(r, long); await r.button('Edit the text').click(); await r.wait(); await r.p.locator('#pl-body').fill(''); await r.wait(200);
  await r.answer(asks('Question 1?')); await press(r, 'Quick interview'); await press(r, 'Just chat'); await r.answer(REVIEW); await press(r, 'Write it from what I said so far');
  assert.equal((await sent(r)).need, long); assert.match(await doc(r), /Reply to Review/); assert.ok((await log(r)).includes(TRIMMED));
}));

test('what the person sets or writes themselves stays', withLibrary(own, async (r) => {
  await fresh(r, {}); await r.p.locator('#pl-title').fill('My own title'); await r.answer(writes('Who reads it?', 'Email {{First name}}.', { title: 'Another' })); await say(r).fill('an email'); await press(r, 'Quick interview'); assert.equal(await r.p.locator('#pl-title').inputValue(), 'My own title');
  await r.p.locator('#pl-include').uncheck(); await tell(r, 'Leads', writes('How long?', 'Email {{First name}}, a lead.')); assert.equal(await r.p.locator('#pl-include').isChecked(), false);
  // Text changed by hand while Claude works can be brought back.
  await r.button('Edit the text').click(); await r.wait(); await r.answer(writes('What else?', 'Email {{First name}}, a lead, in 50 words.'), { delay: 60 }); await say(r).fill('50 words'); await r.p.keyboard.press('Enter'); await r.wait(250); await r.p.locator('#pl-body').fill('Mine.'); await r.button('Skip this question').waitFor(); await r.wait();
  assert.match(await log(r), /You edited the text while Claude was working/); assert.match(await doc(r), /in 50 words/); await r.button('Undo').click(); await r.wait(150); assert.match(await doc(r), /Mine\./);
  // A prompt pasted before Claude wrote one is what the next answer is about.
  await r.p.keyboard.press('Escape'); await r.wait(); await r.button('New prompt').first().click(); await r.wait(); await r.answer(asks('What is it for?')); await press(r, 'Grill me'); await r.p.locator('#pl-body').fill('Pasted {{Thing}}.'); await r.wait(200); assert.equal(await r.p.locator('.tabs').count(), 1); await tell(r, 'Invoices', asks('Who pays?')); assert.equal((await sent(r)).prompt, 'Pasted {{Thing}}.');
}));

test('[P0] a second press never sends twice, and never sends what is half written', withLibrary(own, async (r) => {
  await fresh(r, asks('What is it for?', { suggest: 'Emails' })); await say(r).fill('half a thou'); await way(r, 'Just chat').focus(); await r.p.keyboard.press('Enter'); await r.p.keyboard.press('Enter'); await r.wait(200); assert.equal(await started(r), 0); assert.equal(await say(r).inputValue(), 'half a thou');
  await r.wait(500); await way(r, 'Grill me').dblclick(); await r.wait(700); assert.equal(await started(r), 1); assert.match(await log(r), /What is it for\?/, 'the second click pressed nothing else, such as Stop');
  await r.button('Use this answer').dblclick(); await r.wait(700); assert.equal(await started(r), 2); await r.button('Skip this question').focus(); await r.p.keyboard.press('Enter'); await r.p.keyboard.press('Enter'); await r.wait(700); assert.equal(await started(r), 3); assert.equal(await r.sent(), 0);
  // From the first screen, where the first Enter only fills the box.
  await r.p.keyboard.press('Escape'); await r.wait(); await r.p.keyboard.type('thank a customer'); await r.wait(); await r.p.keyboard.press('Enter'); await r.wait(900); assert.equal(await started(r), 3); await press(r, 'Grill me'); assert.equal((await sent(r)).talk[0].text, 'thank a customer');
}));

test('the first time, what gets sent is shown before an interview begins', withLibrary(own, async (r) => {
  await r.open(); await r.claude(asks('What is it for?')); await r.button('New prompt').first().click(); await r.wait(); await way(r, 'Grill me').click(); await r.button('Not now').click(); await r.wait(); assert.equal(await started(r), 0); assert.equal(await picked(r), 'Grill me');
  await r.wait(400); await way(r, 'Grill me').click(); await r.button('I agree, send it').click(); await r.wait(600); assert.equal(await started(r), 1); assert.match(await log(r), /What is it for\?/);
}));

test('without a key there is nothing to pick, and the keyboard reaches all three ways', withLibrary(own, async (r) => {
  await r.open(); await r.button('New prompt').first().click(); await r.wait(); assert.equal(await r.p.locator('.modes').count(), 0);
  // The ways come as soon as there is a key.
  await r.claude(asks('What is it for?')); await r.sw.evaluate(() => KeyStore.agree()); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.wait(); assert.equal(await r.p.locator('.modes button').count(), 3); await say(r).focus();
  for (let i = 0; i < 2; i++) await r.p.keyboard.press('Shift+Tab'); assert.equal(await on(r), 'pl-way-grill'); await r.p.keyboard.press('Shift+Tab'); assert.equal(await on(r), 'pl-way-interview'); await r.p.keyboard.press('Enter'); await r.wait(600); assert.equal((await sent(r)).how, 'interview'); assert.equal(await on(r), 'pl-say');
}));

for (const size of [[620, 860], [500, 760], [1100, 540], [360, 640]]) test(`the ways, the box and Send are all in sight in a window of ${size.join(' by ')}`, withLibrary({ ...own, size }, async (r) => {
  const inside = async (...all) => { const box = await r.p.locator('.left').boundingBox(); for (const el of all) { const b = await el.boundingBox(); assert.ok(b && b.x >= box.x && b.y >= box.y - 1 && b.x + b.width <= box.x + box.width + 1 && b.y + b.height <= box.y + box.height + 1, `${await el.innerText()} ${JSON.stringify([b, box])}`); } };
  const ways = ['Just chat', 'Quick interview', 'Grill me'].map((n) => way(r, n));
  await fresh(r, asks('What is it for?')); await inside(...ways); if (size[0] > 400) await inside(r.button('Write it for me'));
  await press(r, 'Grill me'); await inside(...ways, r.button('Send', { exact: true })); await tell(r, 'Emails', writes('Who reads it?', 'Email {{First name}}.')); await inside(...ways, r.p.getByRole('tab', { name: 'Fill in' }), r.button('Send', { exact: true }));
  await press(r, 'Quick interview'); assert.equal((await sent(r)).how, 'interview', 'it can be pressed'); await r.p.getByRole('tab', { name: 'Fill in' }).click(); await r.wait(); assert.deepEqual(await r.blanks(), ['']);
}));
