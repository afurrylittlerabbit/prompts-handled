// Filling in a business both ways: typing in the form, and chatting with a fake Claude beside it.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const SITE = 'https://riveraplumbing.com/about';
const box = (name, text, more = {}) => ({ box: name, title: '', text, replace: false, from: '', ...more });
const found = (boxes, more = {}) => ({ business_name: 'Rivera Plumbing', business_site: 'riveraplumbing.com', kinds: ['business', 'voice'], boxes, best: [], reply: 'Found you.', suggest: '', finished: false, ...more });
const field = (r, k) => r.p.locator(`#pl-voice-${k}`);
async function form(r, answer, more) {
  await r.open(); await r.claude(answer); await r.answer(answer, more);
  await r.button('Add a profile').first().click(); await r.wait();
}
async function tell(r, text, first = false) { await r.p.locator('#pl-say').fill(text); await r.p.keyboard.press('Enter'); if (first) await r.button('I agree, send it').click(); await r.wait(600); }
const last = async (r) => (await r.calls()).at(-1);

test('the form works alone, without a key', withLibrary({}, async (r) => {
  await r.open(); await r.button('Add a profile').first().click(); await r.wait();
  await field(r, 'name').fill('Rivera Plumbing'); await field(r, 'does').fill('Leaks'); await r.button('Save').click(); await r.wait();
  assert.equal((await r.store()).voices[0].does, 'Leaks');
}));

test('Claude looks the business up, fills in the empty boxes, and says where it found each one', withLibrary({}, async (r) => {
  await form(r, found([box('name', 'Rivera Plumbing'), box('does', 'Water heaters and drains', { from: SITE }), box('facts', 'Open Saturdays', { from: 'https://made-up.example' })]), { pages: [SITE] });
  await field(r, 'why').fill('We answer the phone ourselves');
  await tell(r, "We're Rivera Plumbing in Dayton. Look us up.", true);
  assert.equal(await field(r, 'name').inputValue(), 'Rivera Plumbing');
  assert.equal(await field(r, 'does').inputValue(), 'Water heaters and drains');
  assert.equal(await field(r, 'why').inputValue(), 'We answer the phone ourselves');
  assert.deepEqual(await r.p.locator('.sources a').evaluateAll((all) => all.map((a) => a.href)), [SITE], 'only pages that were really found');
  const sent = await last(r);
  assert.deepEqual(sent.tools.map((t) => t.name), ['web_search', 'web_fetch']); assert.ok(sent.tools.every((t) => t.max_uses <= 4));
  assert.equal(JSON.parse(sent.messages[0].content).form.why, 'We answer the phone ourselves');
  assert.equal((await r.store()).voices ?? null, null, 'nothing is saved before Save');
  await r.button('Save').click(); await r.wait();
  assert.equal((await r.store()).voices[0].does, 'Water heaters and drains');
}));

test('typing in the form while Claude works keeps what was typed, and the cursor', withLibrary({}, async (r) => {
  await form(r, found([box('does', 'From Claude'), box('tone', 'Plain')]), { pages: [SITE], delay: 60 });
  await r.p.locator('#pl-say').fill('look us up'); await r.p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.wait(20);
  await field(r, 'does').click(); await r.p.keyboard.type('Typed by me');
  await r.p.locator('.turn.claude:not(.live)').waitFor(); await r.wait(200);
  await r.p.keyboard.type(', still');
  assert.equal(await field(r, 'does').inputValue(), 'Typed by me, still');
  assert.equal(await field(r, 'tone').inputValue(), 'Plain');
  assert.match(await r.p.locator('.log').innerText(), /Left as you wrote it: What the business does/);
}));

test('back and forth: a full box changes only when asked, and each Undo takes back one step', withLibrary({}, async (r) => {
  await form(r, found([box('name', 'Rivera Plumbing'), box('tone', 'Friendly')]));
  await tell(r, 'We are Rivera Plumbing, friendly', true);
  await r.answer(found([box('tone', 'Stiff')])); await tell(r, 'anything else?');
  assert.equal(await field(r, 'tone').inputValue(), 'Friendly');
  await r.answer(found([box('tone', 'Friendly and dry', { replace: true })])); await tell(r, 'make the tone a little dry');
  assert.equal(await field(r, 'tone').inputValue(), 'Friendly and dry');
  const talk = JSON.parse((await last(r)).messages[0].content).talk;
  assert.ok(talk.length > 4 && talk[0].text === 'We are Rivera Plumbing, friendly', 'Claude sees the chat so far');
  await r.button('Undo').click(); await r.wait(150); assert.equal(await field(r, 'tone').inputValue(), 'Friendly');
  await r.button('Undo').click(); await r.wait(150); assert.deepEqual([await field(r, 'tone').inputValue(), await field(r, 'name').inputValue()], ['', '']);
}));

test('a different business with a similar job is not filled in by itself', withLibrary({ seed: { voices: [{ ...BUSINESS, facts: '' }], voiceId: 'v1' } }, async (r) => {
  await r.open(); await r.claude(found([]));
  await r.p.keyboard.press('Alt+KeyV'); await r.button('Edit Rivera Plumbing').click(); await r.wait();
  await r.answer(found([box('facts', 'Open Sundays')], { business_name: 'Kestrel Law', business_site: 'kestrellaw.com' })); await tell(r, 'look us up', true);
  assert.equal(await field(r, 'facts').inputValue(), '');
  assert.match(await r.p.locator('.notice.wrong').innerText(), /Kestrel Law/);
  await r.button('Fill in anyway').click(); await r.wait(150);
  assert.equal(await field(r, 'facts').inputValue(), 'Open Sundays');
}));

// A price list of exactly this many characters, with its last price at the end.
const prices = (length) => `${Array.from({ length: Math.ceil(length / 16) }, (_, i) => `Part ${String(i).padStart(4, '0')}: $${100 + i}`).join('\n').slice(0, length - 16)}\nLast price: $95`;
async function openRivera(r, more = {}) { await r.open(); await r.claude(found([])); await r.p.keyboard.press('Alt+KeyV'); await r.button('Edit Rivera Plumbing').click(); await r.wait(); await r.answer(found([], more)); }
const notes = (r) => r.p.locator('.turn.note').allInnerTexts(), rivera = (more) => ({ seed: { voices: [{ ...BUSINESS, ...more }], voiceId: 'v1' } });

test('a long price list keeps its end when Claude adds to it', withLibrary(rivera({ facts: prices(5169) }), async (r) => {
  await openRivera(r);
  const more = `${prices(5169)}\nOpen Sundays, 9 to noon`;
  await r.answer(found([box('facts', more, { replace: true })])); await tell(r, 'we are open Sundays 9 to noon', true);
  assert.equal(await field(r, 'facts').inputValue(), more);
  assert.deepEqual(await notes(r), ['Filled in: Facts to get right.']);
  await r.button('Save').click(); await r.wait(); assert.equal((await r.store()).voices[0].facts, more);
}));

test('a box Claude made too long stays as it was and is named, the others go in, and Undo takes back only those', withLibrary(rivera({ facts: prices(5990), tone: '', more: [{ id: 'm1', title: 'Services', text: 'Drains' }] }), async (r) => {
  await openRivera(r);
  await r.answer(found([box('facts', `${prices(5990)}\nOpen Sundays, 9 to noon`, { replace: true }), box('tone', 'Plain'), box('other', 'x'.repeat(6001), { title: 'Services', replace: true }), box('other', 'x'.repeat(6001), { title: 'Warranty' })])); await tell(r, 'add all of this', true);
  const kept = async () => { assert.equal(await field(r, 'facts').inputValue(), prices(5990)); assert.equal(await r.p.locator('#pl-more-m1').inputValue(), 'Drains'); assert.equal(await r.p.locator('[id^="pl-more-title-"]').count(), 1, 'no empty section was made'); };
  await kept(); assert.equal(await field(r, 'tone').inputValue(), 'Plain');
  assert.deepEqual(await notes(r), ["Filled in: How it sounds. Claude's version was too long, so nothing was changed in: Facts to get right (limit 6,000 characters), Services (limit 6,000 characters), Warranty (limit 6,000 characters). Ask for a shorter one, or type it in yourself."]);
  await r.button('Undo').click(); await r.wait(150); await kept(); assert.equal(await field(r, 'tone').inputValue(), '');
  assert.equal((await notes(r)).at(-1), 'You undid: How it sounds.'); assert.equal(await r.button('Undo').count(), 0);
}));

test('when the only box is too long the note still says so, and a long text typed by hand is saved', withLibrary(rivera({ facts: '' }), async (r) => {
  await openRivera(r);
  await r.answer(found([box('facts', prices(6001))])); await tell(r, 'here are our prices', true);
  assert.equal(await field(r, 'facts').inputValue(), '');
  const note = "Claude's version was too long, so nothing was changed in: Facts to get right (limit 6,000 characters). Ask for a shorter one, or type it in yourself.";
  assert.deepEqual(await notes(r), [note]); assert.equal(await r.button('Undo').count(), 0);
  await field(r, 'facts').fill(prices(9000)); await r.answer(found([])); await tell(r, 'thanks');
  const sent = JSON.parse((await last(r)).messages[0].content); assert.equal(sent.form.facts, prices(9000)); assert.ok(sent.talk.some((t) => t.from === 'app' && t.text === note), 'Claude hears that it did not go in');
  await r.button('Save').click(); await r.wait(); assert.equal((await r.store()).voices[0].facts, prices(9000));
}));

test('Fill in anyway names what was too long as well, and Undo takes back only what went in', withLibrary(rivera({ facts: 'Open Saturdays', tone: '' }), async (r) => {
  await openRivera(r);
  await r.answer(found([box('facts', prices(6001), { replace: true }), box('tone', 'Plain')], { business_name: 'Kestrel Law', business_site: 'kestrellaw.com' })); await tell(r, 'look us up', true);
  assert.deepEqual(await notes(r), []); await r.button('Fill in anyway').click(); await r.wait(150);
  assert.deepEqual([await field(r, 'facts').inputValue(), await field(r, 'tone').inputValue()], ['Open Saturdays', 'Plain']);
  assert.match((await notes(r)).at(-1), /^Filled in: How it sounds\. Claude's version was too long, so nothing was changed in: Facts to get right \(limit 6,000 characters\)\./);
  await r.button('Undo').click(); await r.wait(150); assert.deepEqual([await field(r, 'facts').inputValue(), await field(r, 'tone').inputValue()], ['Open Saturdays', '']);
  // When nothing would go in, there is nothing to ask about either.
  await r.answer(found([box('facts', prices(6001), { replace: true })], { business_name: 'Kestrel Law', business_site: 'kestrellaw.com' })); await tell(r, 'and their prices');
  assert.equal(await r.p.locator('.notice.wrong').count(), 0); assert.match((await notes(r)).at(-1), /^Claude's version was too long/); assert.equal(await field(r, 'facts').inputValue(), 'Open Saturdays');
}));

// Sections of their own, as [heading, text], and a change Claude makes to one under the heading it was sent.
const PRICE = 'What to say when a customer complains about the price of a job', LONGER = `${PRICE}, in an email, on the phone, or at the door after the work is done`, TWIN = `${LONGER.slice(0, 100)} by text message`;
const sections = (r) => r.p.locator('.own').evaluateAll((all) => all.map((x) => [x.querySelector('input').value, x.querySelector('textarea').value]));
const having = (...list) => rivera({ more: list.map(([title, text], i) => ({ id: `m${i}`, title, text })) }), change = (title, text, more = {}) => found([box('other', text, { title, replace: true, ...more })]);
const sentHeadings = async (r) => JSON.parse((await last(r)).messages[0].content).form.more.map((x) => x.title);

for (const [what, title] of [['62 characters', PRICE], ['more than 100 characters', LONGER]]) test(`[P0] Claude changes and removes the section with a heading of ${what}, and Undo brings it back in its place`, withLibrary(having(['Hours', 'Open Saturdays'], [title, 'Explain the quote'], ['Parking', 'In the back']), async (r) => {
  await openRivera(r);
  const as = (text) => [['Hours', 'Open Saturdays'], [title, text], ['Parking', 'In the back']], heading = title.slice(0, 100);
  await r.answer(change(heading, 'Explain the quote, offer a payment plan')); await tell(r, 'add a payment plan', true);
  assert.equal((await sentHeadings(r))[1], heading); assert.deepEqual(await sections(r), as('Explain the quote, offer a payment plan')); assert.deepEqual(await notes(r), [`Filled in: ${title}.`]);
  await r.button('Undo').click(); await r.wait(150); assert.deepEqual(await sections(r), as('Explain the quote'));
  await r.answer(change(heading, '')); await tell(r, 'take that section out');
  assert.deepEqual(await sections(r), [as()[0], as()[2]]); assert.equal((await notes(r)).at(-1), `Taken out: ${title}.`);
  await r.button('Undo').click(); await r.wait(150); assert.deepEqual(await sections(r), as('Explain the quote'));
  await r.answer(change(heading, 'Offer a payment plan')); await tell(r, 'only the payment plan');
  await r.button('Save').click(); await r.wait(); assert.deepEqual((await r.store()).voices[0].more.map((x) => [x.title, x.text]), as('Offer a payment plan'));
}));

test('[P0] two sections whose long headings begin the same both stay as they are, and the note says so', withLibrary(having([LONGER, 'Explain the quote'], [TWIN, 'Call them back']), async (r) => {
  await openRivera(r);
  const both = [[LONGER, 'Explain the quote'], [TWIN, 'Call them back']], heading = LONGER.slice(0, 100);
  await r.answer(change(heading, 'Offer a payment plan')); await tell(r, 'add a payment plan', true);
  assert.deepEqual(await sentHeadings(r), [heading, heading]); assert.deepEqual(await sections(r), both); assert.deepEqual(await notes(r), [`Left as you wrote it: ${heading}.`]);
  await r.answer(change(heading, '')); await tell(r, 'take it out'); assert.deepEqual(await sections(r), both); assert.equal(await r.button('Undo').count(), 0);
  // Taking one of them out by hand while Claude works doesn't say which one Claude meant.
  await r.answer(change(heading, 'Offer a payment plan'), { delay: 60 }); await r.p.locator('#pl-say').fill('add it now'); await r.p.keyboard.press('Enter'); await r.wait(200);
  await r.p.locator('.own').first().getByRole('button').click(); await r.p.locator('.turn.live').waitFor({ state: 'detached' }); await r.wait(200);
  assert.deepEqual(await sections(r), [both[1]]);
}));

test('a section whose whole heading is the one Claude used goes before a longer one that begins the same', withLibrary(having([LONGER, 'Explain the quote'], [LONGER.slice(0, 100), 'Call them back']), async (r) => {
  await openRivera(r);
  await r.answer(change(LONGER.slice(0, 100), 'Call them back today')); await tell(r, 'call them the same day', true);
  assert.deepEqual(await sections(r), [[LONGER, 'Explain the quote'], [LONGER.slice(0, 100), 'Call them back today']]);
}));

test('a long heading still finds its section when it is renamed while Claude works, and what was typed there stays', withLibrary(having([LONGER, 'Explain the quote']), async (r) => {
  await openRivera(r);
  const during = async (text, by) => { await r.answer(change(LONGER.slice(0, 100), text), { delay: 60 }); await r.p.locator('#pl-say').fill('add a payment plan'); await r.p.keyboard.press('Enter'); if (await r.button('I agree, send it').count()) await r.button('I agree, send it').click(); await r.wait(200); await by(); await r.p.locator('.turn.live').waitFor({ state: 'detached' }); await r.wait(200); };
  await during('Offer a payment plan', () => r.p.locator('.own textarea').fill('Say sorry first')); assert.deepEqual(await sections(r), [[LONGER, 'Say sorry first']]); assert.equal((await notes(r)).at(-1), `Left as you wrote it: ${LONGER}.`);
  await during('Offer a payment plan', () => r.p.locator('.own input').fill('Price complaints')); assert.deepEqual(await sections(r), [['Price complaints', 'Offer a payment plan']]);
}));

test('a long search that comes back in parts is carried on, with everything given back as it was', withLibrary({}, async (r) => {
  await form(r, found([box('does', 'Drains', { from: SITE })]), { pages: [SITE], pause: true });
  await tell(r, 'look us up', true);
  assert.equal(await field(r, 'does').inputValue(), 'Drains'); assert.equal(await r.p.locator('.sources a').count(), 1);
  const [one, two] = await r.calls();
  assert.equal(two.messages.length, 2); assert.deepEqual(two.messages[0], one.messages[0]); assert.deepEqual(two.tools, one.tools);
  const back = two.messages[1].content;
  assert.deepEqual(back.map((b) => b.type), ['thinking', 'server_tool_use', 'web_search_tool_result']);
  assert.equal(back[0].signature, 'SIGNED'); assert.deepEqual(back[1].input, { query: 'rivera plumbing' }); assert.equal(back[2].content[0].encrypted_content, 'SEALED');
}));

test('where searching is switched off, Claude still helps', withLibrary({}, async (r) => {
  await form(r, found([box('does', 'Drains')]), { kind: 'no-web' });
  await tell(r, 'we fix drains', true);
  assert.equal(await field(r, 'does').inputValue(), 'Drains'); assert.equal((await last(r)).tools, undefined);
}));

test('a failed request gives the message back, and the form stays', withLibrary({}, async (r) => {
  await form(r, {}, { kind: 'offline' });
  await field(r, 'why').fill('We show up'); await tell(r, 'look us up', true);
  assert.match(await r.p.locator('.notice.wrong').innerText(), /Couldn't reach Claude/);
  assert.equal(await r.p.locator('#pl-say').inputValue(), 'look us up'); assert.equal(await field(r, 'why').inputValue(), 'We show up');
}));

test('a message that was never sent, or an answer still coming, is not lost by leaving or saving', withLibrary({}, async (r) => {
  await form(r, found([]));
  await field(r, 'name').fill('Rivera Plumbing'); await r.p.locator('#pl-say').fill('we also do gas');
  await r.button('Save').click(); await r.wait(150);
  assert.match(await r.p.locator('.ask').innerText(), /without sending your message/);
  await r.button('Go back').click(); await r.wait(150); assert.equal(await r.p.locator('#pl-say').inputValue(), 'we also do gas');
  await field(r, 'name').fill(''); await r.p.keyboard.press('Escape'); await r.wait(150);
  assert.match(await r.p.locator('.ask').innerText(), /Leave without saving/);
}));

test('writing samples can still fill in the rest', withLibrary({}, async (r) => {
  await form(r, found([box('tone', 'Short and warm')]));
  await field(r, 'samples').fill('Hi Dana, thanks for calling us about the heater. We can come by on Saturday morning. Ana'); await r.button('Fill in the empty boxes from this').click(); await r.button('I agree, send it').click(); await r.wait(600);
  assert.equal(await field(r, 'tone').inputValue(), 'Short and warm');
  assert.match(JSON.parse((await last(r)).messages[0].content).form.samples, /heater/);
}));

test('someone who agreed to the old list is asked again before anything is sent', withLibrary({}, async (r) => {
  await form(r, found([box('does', 'Drains')]));
  await r.sw.evaluate(() => new Promise((done) => { const o = indexedDB.open('prompts-handled', 1); o.onsuccess = () => { const t = o.result.transaction('secret', 'readwrite'); t.objectStore('secret').put({ terms: 1, at: 1 }, 'agreed'); t.oncomplete = () => { o.result.close(); done(); }; }; }));
  await r.p.locator('#pl-say').fill('look us up'); await r.p.keyboard.press('Enter'); await r.wait();
  assert.match(await r.p.locator('#pl-ask-more').innerText(), /search the web/); assert.equal((await r.calls()).length, 0);
  await r.button('Not now').click(); await r.wait(150);
  assert.equal((await r.calls()).length, 0); assert.equal(await r.p.locator('#pl-say').inputValue(), 'look us up');
}));

test('Stop gives the message back and fills in nothing, and undo is not offered for it', withLibrary({}, async (r) => {
  await form(r, found([box('does', 'Drains')]), { pages: [SITE], delay: 900 });
  await r.p.locator('#pl-say').fill('look us up'); await r.p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.wait(200);
  assert.match(await r.p.locator('.state').innerText(), /searching the web/);
  await r.button('Stop').click(); await r.wait(1200);
  assert.equal(await r.p.locator('#pl-say').inputValue(), 'look us up'); assert.equal(await field(r, 'does').inputValue(), ''); assert.equal(await r.p.locator('.form2 .changed').count(), 0);
}));
