// Picking what type of prompt Claude should write, on the first screen of a new prompt.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs'), { PROMPT_TYPES } = require('../../extension/data.js'), { TYPES, KINDS } = require('../../extension/prompter.js');
const own = { seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f1', name: 'Mail', prompts: [{ id: 'p1', title: 'Hello', body: 'Say hi.', key: null }] }] } } };
const written = { kind: 'design', title: 'Spring flyer', folder: 'Mail', business: true, prompt: 'Make a flyer about {{Offer}}.', note: 'Short.' };
const type = (r) => r.p.locator('#pl-type'), menu = (r) => r.p.locator('.type .menu'), say = (r) => r.p.locator('#pl-say'), shown = async (r) => (await type(r).innerText()).trim();
const on = (r) => r.p.evaluate(() => document.querySelector('#prompt-library-host').shadowRoot.activeElement?.id);
const keys = async (r, ...all) => { for (const k of all) await r.p.keyboard.press(k); };
const pick = async (r, name) => { await type(r).click(); await menu(r).getByRole('button', { name }).click(); };
// Agreed already, so a message that gets out by mistake would really be sent.
async function fresh(r, answer = written) { await r.open(); await r.claude(answer); await r.sw.evaluate(() => KeyStore.agree()); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.button('New prompt').first().click(); await r.wait(); }
const asked = async (r) => (await r.calls()).at(-1), rules = (x) => (typeof x.system === 'string' ? x.system : x.system.map((s) => s.text).join('\n'));

test('a new prompt starts on Auto, shows every type with when to pick it, and Auto sends them all', withLibrary(own, async (r) => {
  await fresh(r); assert.equal(await shown(r), 'Auto'); assert.equal(await on(r), 'pl-say'); assert.equal(await type(r).getAttribute('aria-label'), 'Type of prompt: Auto');
  await type(r).click(); assert.deepEqual((await menu(r).getByRole('button').allInnerTexts()).map((t) => t.split('\n').map((x) => x.trim()).filter(Boolean)), PROMPT_TYPES.map(([, name, hint]) => [name, hint]));
  assert.match(await menu(r).locator('[aria-current]').innerText(), /^Auto/); await keys(r, 'Escape'); assert.equal(await on(r), 'pl-type');
  await say(r).fill('a flyer'); await keys(r, 'Enter'); await r.button('Fill in the variables').waitFor();
  for (const how of Object.values(TYPES)) assert.ok(rules(await asked(r)).includes(how));
  assert.match(rules(await asked(r)), /hasn't picked a type/);
}));

test('each type sends its own instructions and no others, and the next new prompt is on Auto again', withLibrary(own, async (r) => {
  await fresh(r);
  for (const [id, name, hint] of PROMPT_TYPES.slice(1)) {
    await say(r).fill('something for spring'); await say(r).evaluate((t) => t.setSelectionRange(3, 3)); await pick(r, new RegExp(`^${name}`));
    assert.equal(await shown(r), name); assert.ok((await r.p.locator('.type').innerText()).includes(hint)); assert.deepEqual([await say(r).inputValue(), await say(r).evaluate((t) => t.selectionStart), await on(r)], ['something for spring', 3, 'pl-say'], 'what was typed stays');
    await r.wait(550); await keys(r, 'Enter'); await r.button('Fill in the variables').waitFor();
    const text = rules(await asked(r));
    assert.deepEqual(Object.keys(TYPES).filter((k) => text.includes(TYPES[k])), [id]);
    assert.equal(await type(r).count(), 0, 'only before the prompt is written');
    await keys(r, 'Escape'); await r.wait(); await r.button('New prompt').first().click(); await r.wait(); assert.equal(await shown(r), 'Auto');
  }
}));

test('a new prompt has no ready-made ideas to start from, and Change with Claude still has its own', withLibrary(own, async (r) => {
  await fresh(r); const left = r.p.locator('.left'), right = r.p.locator('.right');
  assert.equal(await left.getByText('start from one of these').count(), 0); assert.equal(await r.p.locator('.ideas').count(), 0);
  assert.deepEqual((await left.getByRole('button').allInnerTexts()).map((t) => t.trim().split('\n')[0]), ['Just chat', 'Quick interview', 'Grill me', 'Auto', 'Write it for me', (await r.p.locator('#pl-model').innerText()).trim().split('\n')[0], 'Medium'], 'no other buttons');
  assert.match(await say(r).getAttribute('placeholder'), /^For example: an email to a lead who went quiet/); assert.match(await left.locator('.uses').innerText(), /^Sends what you type and what you told it about Rivera Plumbing to Claude/);
  assert.equal(await right.getByText('Or paste a prompt you already have').count(), 1); assert.equal(await right.getByRole('button', { name: "Use what's in Claude's message box" }).count(), 1);
  await keys(r, 'Escape'); await r.wait(); await r.button('Change Hello').click(); await r.wait(); await r.p.getByRole('tab', { name: 'Change with Claude' }).click(); await r.wait();
  const ideas = await r.p.locator('.ideas button').allInnerTexts(); assert.equal(ideas.length, 4); for (const idea of ['Make it better', 'Make it shorter', 'Make it easier to follow']) assert.ok(ideas.includes(idea), idea);
  await r.button('Make it shorter').click(); await r.wait(600); assert.equal((await r.calls()).length, 1, 'one press still asks Claude');
}));

test('once there is a prompt, changing it and Make it better are as they always were', withLibrary(own, async (r) => {
  await fresh(r); await pick(r, /^Coding/); await say(r).fill('a formula'); await r.wait(550); await keys(r, 'Enter'); await r.button('Fill in the variables').waitFor();
  await r.answer({ reply: 'Shorter now.', changed: true, title: '', prompt: 'Flyer about {{Offer}}.' }); await say(r).fill('shorter'); await keys(r, 'Enter'); await r.wait(600);
  for (const how of Object.values(TYPES)) assert.ok(!rules(await asked(r)).includes(how));
  await r.answer({ ...written, questions: [], kind: 'standard' }); await r.button('Make it better').click(); await r.wait(600); const text = rules(await asked(r));
  for (const how of Object.values(KINDS)) assert.ok(text.includes(how)); for (const how of Object.values(TYPES)) assert.ok(!text.includes(how));
}));

test('[P0] Enter pressed twice or a double click on a type picks it and sends nothing', withLibrary(own, async (r) => {
  await fresh(r); await say(r).fill('half a thou'); await type(r).focus(); await keys(r, 'Enter', 'ArrowDown', 'ArrowDown', 'Enter', 'Enter'); await r.wait(200);
  assert.equal(await shown(r), 'Research'); assert.equal(await say(r).inputValue(), 'half a thou'); assert.equal(await on(r), 'pl-say'); assert.equal((await r.calls()).length, 0);
  await r.p.evaluate(() => { const at = document.querySelector('#prompt-library-host').shadowRoot, write = at.querySelector('.go .main'); at.querySelector('#pl-type').click(); at.querySelector('.type .item').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); write.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); });
  await r.wait(); assert.equal(await shown(r), 'Auto'); assert.equal(await say(r).inputValue(), 'half a thou'); assert.equal((await r.calls()).length, 0); assert.equal(await r.sent(), 0);
  await r.wait(500); await keys(r, 'Enter'); await r.button('Fill in the variables').waitFor(); assert.equal((await r.calls()).length, 1, 'a moment later Enter sends as always');
}));

test('the open list: another tab saving leaves it open, pressing the button again or going back to the box closes it', withLibrary(own, async (r) => {
  await fresh(r); await say(r).fill('not finished'); await type(r).click(); await keys(r, 'ArrowDown');
  await r.sw.evaluate(async () => { const { library } = await chrome.storage.local.get('library'); library.folders[0].name = 'Letters'; await chrome.storage.local.set({ library, savedBy: 'x:1' }); }); await r.wait();
  assert.equal(await menu(r).count(), 1); await keys(r, 'Enter'); await r.wait(); assert.equal(await shown(r), 'Writing'); assert.equal((await r.calls()).length, 0);
  await type(r).click(); await type(r).click(); assert.equal(await menu(r).count(), 0);
  await type(r).click(); await say(r).click({ position: { x: 5, y: 100 } }); assert.equal(await menu(r).count(), 0); assert.equal(await say(r).inputValue(), 'not finished');
  await type(r).click(); await keys(r, 'Escape', 'Escape'); await r.wait(); assert.equal(await type(r).count(), 0, 'the second Esc goes back, as everywhere');
}));

test('the pick is still there after a refresh, a failed answer and Stop', withLibrary(own, async (r) => {
  await fresh(r); await pick(r, /^Website/); await say(r).fill('a flyer'); await r.wait(1700); await r.p.reload(); await r.wait(500); await r.open(); await keys(r, 'Enter'); await r.wait();
  assert.deepEqual([await shown(r), await say(r).inputValue()], ['Website or design', 'a flyer']);
  await r.answer({}, { kind: 'offline' }); await say(r).focus(); await keys(r, 'Enter'); await r.wait(600); assert.equal(await shown(r), 'Website or design'); assert.equal(await say(r).inputValue(), 'a flyer');
  await r.answer(written, { delay: 500 }); await say(r).focus(); await keys(r, 'Enter'); await r.wait(); await r.button('Stop').first().click(); await r.wait(); assert.equal(await shown(r), 'Website or design'); assert.equal(await say(r).inputValue(), 'a flyer');
  await r.answer(written); await say(r).focus(); await keys(r, 'Enter'); await r.button('Fill in the variables').waitFor(); assert.ok(rules(await asked(r)).includes(TYPES.design));
}));

test('an unfinished prompt from before there were types, or with one that is gone, opens on Auto', withLibrary(own, async (r) => {
  await fresh(r); await pick(r, /^Coding/); await say(r).fill('a formula'); await r.wait(1700);
  for (const old of [undefined, 'planning']) {
    await r.p.goto('about:blank'); await r.wait(200);
    await r.sw.evaluate(async (type) => { const all = await chrome.storage.local.get(null), [key, d] = Object.entries(all).find(([k]) => k.startsWith('draft:')); delete d.type; if (type) d.type = type; await chrome.storage.local.set({ [key]: d }); }, old);
    await r.p.goto('https://claude.ai/new'); await r.wait(500); await r.open(); await keys(r, 'Enter'); await r.wait(); assert.deepEqual([await shown(r), await say(r).inputValue()], ['Auto', 'a formula']);
  }
}));

test('without a key there is nothing to pick, and a saved prompt never shows it', withLibrary(own, async (r) => {
  await r.open(); await r.button('New prompt').first().click(); await r.wait(); assert.equal(await type(r).count(), 0); await keys(r, 'Escape'); await r.wait();
  await r.claude(written); await r.button('Change Hello').click(); await r.wait(); await r.p.getByRole('tab', { name: 'Change with Claude' }).click(); await r.wait(); assert.equal(await say(r).count(), 1); assert.equal(await type(r).count(), 0);
}));

for (const size of [[620, 860], [1100, 540], [360, 640]]) test(`all types can be reached in a window of ${size.join(' by ')}`, withLibrary({ ...own, size }, async (r) => {
  await fresh(r); await type(r).click(); await keys(r, 'ArrowUp'); await r.wait(100);      // the last one
  const box = await menu(r).boundingBox(), last = await menu(r).getByRole('button').last().boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= size[0] && box.y + box.height <= size[1], 'the list is inside the window'); assert.ok(last.y + last.height <= box.y + box.height + 1);
  await menu(r).getByRole('button').last().click(); assert.equal(await shown(r), 'Create an agent');
}));
