// Switching between the Claude models in every chat. One choice for all of them and for Settings.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const own = { seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f1', name: 'Mail', prompts: [{ id: 'p1', title: 'Hello', body: 'Say hi.', key: null }] }] } } };
const HAIKU = 'claude-haiku-5-5', SONNET = 'claude-sonnet-5-6', OPUS = 'claude-opus-5-6';
const same = { reply: 'Done.', changed: false, title: '', prompt: '' }, found = { business_name: '', business_site: '', kinds: ['business'], boxes: [], best: [], reply: 'What do you do?', suggest: '', finished: false };
const model = (r) => r.p.locator('#pl-model'), say = (r) => r.p.locator('#pl-say'), last = async (r) => (await r.calls()).at(-1).model;
const on = (r) => r.p.evaluate(() => document.querySelector('#prompt-library-host').shadowRoot.activeElement?.id);
const pick = async (r, name) => { await model(r).click(); await r.p.locator('.which .menu').getByRole('button', { name }).click(); };
const agree = (r) => r.button('I agree, send it').click();
async function chat(r) { await r.open(); await r.claude(same); await r.button('Change Hello').click(); await r.wait(); await r.p.getByRole('tab', { name: 'Change with Claude' }).click(); await r.wait(); }
async function settings(r) { const s = await r.ctx.newPage(); await s.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await s.locator('#model').waitFor(); return { s, picked: () => s.locator('[name=model]:checked').getAttribute('value') }; }

test('a switch in a prompt chat counts from the next message, also when Send comes at once', withLibrary(own, async (r) => {
  await chat(r);
  assert.match(await model(r).innerText(), /^Haiku 5\.5\s*\$$/); assert.equal(await model(r).getAttribute('aria-label'), 'Claude model: Haiku 5.5, costs the least');
  await say(r).fill('shorter please'); await say(r).evaluate((t) => t.setSelectionRange(3, 3));
  await pick(r, 'Opus 5.6, costs the most');
  assert.deepEqual([await say(r).inputValue(), await say(r).evaluate((t) => t.selectionStart), await on(r)], ['shorter please', 3, 'pl-say']);
  assert.match(await model(r).innerText(), /^Opus 5\.6\s*\$\$\$$/); assert.match(await r.p.locator('.uses').innerText(), /your API key and Opus 5\.6\. Who signs/);
  await r.p.keyboard.press('Enter'); await agree(r); await r.wait(600);
  assert.equal(await last(r), OPUS);
  // Both in the same moment, while saving the choice is slow.
  await r.sw.evaluate(() => { const real = KeyStore.setModel; KeyStore.setModel = async (id) => { await new Promise((done) => setTimeout(done, 400)); return real(id); }; });
  await say(r).fill('warmer'); await model(r).click();
  await r.p.evaluate(() => { const $ = (s) => document.querySelector('#prompt-library-host').shadowRoot.querySelectorAll(s); $('.which .item')[1].click(); [...$('.say>button')].find((b) => b.textContent === 'Send').click(); });
  await r.wait(150); assert.equal((await r.calls()).length, 1, 'it waits for the choice to be saved'); assert.ok(await model(r).isDisabled(), 'no switching while Claude works');
  await r.wait(1000); assert.equal((await r.calls()).length, 2); assert.equal(await last(r), SONNET); assert.ok(await model(r).isEnabled());
}));

test('the same button is on a new prompt, a new profile in every way, and Organize, with the same choice', withLibrary(own, async (r) => {
  await r.open(); await r.claude({ kind: 'writing', title: 'Quote', folder: 'Mail', business: true, prompt: 'Email {{Name}}.', note: '' });
  await r.button('New prompt').first().click(); await r.wait(); await say(r).fill('an email'); await pick(r, /^Sonnet/);
  assert.equal(await say(r).inputValue(), 'an email'); await r.p.keyboard.press('Enter'); await agree(r); await r.button('Fill in the variables').waitFor(); assert.equal(await last(r), SONNET);
  await r.p.keyboard.press('Escape'); await r.wait(); await r.answer({ reply: 'Tidy.', found: [], actions: [] }); await r.button('Organize with Claude').click(); await r.wait();
  assert.match(await model(r).innerText(), /Sonnet/); await say(r).fill('tidy up'); await pick(r, /^Haiku/); await r.p.keyboard.press('Enter'); await r.wait(600); assert.equal(await last(r), HAIKU);
  await r.p.keyboard.press('Escape'); await r.wait(); await r.p.keyboard.press('Alt+KeyV'); await r.button('Add a profile').click(); await r.wait(); await r.answer(found);
  await pick(r, /^Opus/); assert.equal(await on(r), 'pl-say'); await r.button(/^Quick interview/).click(); await r.wait(600); assert.equal(await last(r), OPUS);
  await pick(r, /^Sonnet/); await r.button('Grill me', { exact: true }).click(); await r.wait(600); assert.equal(await last(r), SONNET);
  await r.button('Just chat', { exact: true }).click(); await pick(r, /^Haiku/); await say(r).fill('we fix pipes'); await r.p.keyboard.press('Enter'); await r.wait(600); assert.equal(await last(r), HAIKU);
}));

test('the choice survives a refresh, shows in Settings, and a pick there shows in the library', withLibrary(own, async (r) => {
  await chat(r); const { s, picked } = await settings(r); await r.p.bringToFront(); await pick(r, /^Opus/); await r.wait();
  assert.equal(await picked(), OPUS, 'an open Settings tab follows by itself');
  const other = await r.newTab(); await other.keyboard.press('Alt+KeyQ'); await other.getByRole('button', { name: 'Organize with Claude' }).click(); assert.match(await other.locator('#pl-model').innerText(), /Opus/); await other.close();
  await r.p.reload(); await r.wait(500); await r.open(); await r.button('Change Hello').click(); await r.p.getByRole('tab', { name: 'Change with Claude' }).click(); await r.wait(); assert.match(await model(r).innerText(), /Opus/);
  await say(r).fill('half a sentence'); await say(r).evaluate((t) => t.setSelectionRange(4, 4)); await say(r).evaluate((t) => { t.same = true; });
  await s.bringToFront(); await s.getByText('Sonnet 5.6').click(); await s.waitForTimeout(300); await r.p.bringToFront(); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.wait();
  assert.match(await model(r).innerText(), /^Sonnet 5\.6\s*\$\$$/); assert.match(await r.p.locator('.uses').innerText(), /and Sonnet 5\.6\./);
  assert.deepEqual(await say(r).evaluate((t) => [t.same, t.value, t.selectionStart]), [true, 'half a sentence', 4], 'the box was left alone');
}));

test('the keyboard: arrows and Enter pick, Esc closes only the menu, and a double click sends nothing', withLibrary(own, async (r) => {
  await chat(r); const menu = r.p.locator('.which .menu'), key = (k) => r.p.keyboard.press(k);
  await say(r).focus(); await r.p.keyboard.type('hello'); await model(r).focus(); await key('Enter'); assert.equal(await menu.count(), 1); assert.equal(await model(r).getAttribute('aria-expanded'), 'true');
  assert.equal(await menu.locator('[aria-current]').getAttribute('aria-label'), 'Haiku 5.5, costs the least');
  await key('ArrowDown'); await key('Escape'); assert.equal(await menu.count(), 0); assert.equal(await on(r), 'pl-model'); assert.match(await model(r).innerText(), /Haiku/); assert.equal(await say(r).inputValue(), 'hello');
  await key('Enter'); await key('ArrowDown'); await key('ArrowDown'); await key('Enter'); await r.wait(); assert.match(await model(r).innerText(), /Opus/); assert.equal(await on(r), 'pl-say'); assert.equal((await r.calls()).length, 0);
  await r.p.evaluate(() => { const at = document.querySelector('#prompt-library-host').shadowRoot, idea = at.querySelector('.ideas button'); at.querySelector('#pl-model').click(); at.querySelector('.which .item').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); idea.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); });
  await r.wait(); assert.equal(await r.button('I agree, send it').count(), 0); assert.match(await model(r).innerText(), /Haiku/);
}));

test('without a key there is nothing to switch, and an old background script shows no button', withLibrary(own, async (r) => {
  await r.open(); await r.button('Organize with Claude').click(); await r.wait(); assert.equal(await model(r).count(), 0);
  await r.p.keyboard.press('Escape'); await r.wait(); await r.button('New prompt').first().click(); await r.wait(); assert.equal(await model(r).count(), 0);
  await r.sw.evaluate(() => { globalThis.aiState = async () => ({ ok: true, ready: true, model: 'Haiku 5.5', agreed: true }); });
  await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.wait(); assert.equal(await r.button('Write it for me').count(), 1); assert.equal(await model(r).count(), 0);
}));

test('only the library can switch, only to a known model, and a failed switch sends nothing', withLibrary(own, async (r) => {
  await chat(r); const { s } = await settings(r), ask = (m) => s.evaluate((x) => chrome.runtime.sendMessage(x), m), kept = () => r.sw.evaluate(() => KeyStore.model());
  assert.deepEqual(await ask({ type: 'ai-model', model: OPUS }), { ok: false }, 'not from another page'); assert.equal(await kept(), undefined);
  // The library itself, asking for something that isn't on the list, through the real message.
  await r.sw.evaluate(() => { const real = aiState; globalThis.aiState = async () => { const x = await real(); return { ...x, models: [...x.models, { id: 'claude-made-up', name: 'Made up', price: '$', cost: 'costs more' }] }; }; });
  await r.p.bringToFront(); await r.p.reload(); await r.wait(500); await r.open(); await r.button('Change Hello').click(); await r.p.getByRole('tab', { name: 'Change with Claude' }).click(); await r.wait();
  await pick(r, /^Made up/); await r.wait(); assert.equal(await kept(), undefined); assert.match(await model(r).innerText(), /Haiku/); assert.match(await r.p.locator('.toast').innerText(), /Couldn't switch to Made up\. Haiku 5\.5 is still used/);
  // Saving fails just before Send.
  await r.sw.evaluate(() => { KeyStore.setModel = () => new Promise((_, fail) => setTimeout(() => fail(new Error('full')), 300)); });
  await say(r).fill('shorter'); await r.sw.evaluate(() => KeyStore.agree()); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.wait(); await pick(r, /^Opus/); await r.p.keyboard.press('Enter'); await r.wait(700);
  assert.equal((await r.calls()).length, 0); assert.match(await r.p.locator('.notice.wrong').innerText(), /couldn't be switched, so nothing was sent/); assert.equal(await say(r).inputValue(), 'shorter'); assert.match(await model(r).innerText(), /Haiku/);
}));

test('when a key may not use a model, the switch is right there', withLibrary(own, async (r) => {
  await chat(r); await pick(r, /^Opus/); await r.answer({}, { kind: 'no-model' }); await say(r).fill('shorter'); await r.p.keyboard.press('Enter'); await agree(r); await r.wait(600);
  assert.match(await r.p.locator('.notice.wrong').innerText(), /This key can't use Opus 5\.6\. Try another model\./); assert.equal(await r.button('Open Settings').count(), 0);
  await r.button('Switch model', { exact: true }).click(); await r.p.locator('.which .menu').getByRole('button', { name: /^Haiku/ }).click(); await r.answer(same); await r.p.keyboard.press('Enter'); await r.wait(600);
  assert.equal(await last(r), HAIKU); assert.equal(await r.p.locator('.notice.wrong').count(), 0);
}));

// Agreed already, so a message that gets out by mistake would really be sent.
async function agreed(r) { await r.sw.evaluate(() => KeyStore.agree()); await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.wait(); }
const keys = async (r, ...all) => { for (const k of all) await r.p.keyboard.press(k); };

test('[P0] Enter pressed twice on a model picks it and sends nothing, in every chat', withLibrary(own, async (r) => {
  await chat(r); await agreed(r);
  const twice = async (what) => { await say(r).fill('half a thou'); await model(r).focus(); await keys(r, 'Enter', 'ArrowDown', 'Enter', 'Enter'); await r.wait(200); assert.equal((await r.calls()).length, 0, what); assert.equal(await say(r).inputValue(), 'half a thou', what); assert.equal(await on(r), 'pl-say', what); };
  await twice('prompt'); await model(r).focus(); await keys(r, 'Enter', 'Enter', 'Enter'); await r.wait(200); assert.equal((await r.calls()).length, 0, 'three times on the button');
  await keys(r, 'Escape'); await r.wait(); await r.button('Organize with Claude').click(); await r.wait(); await twice('organize');
  await keys(r, 'Escape'); await r.wait(); await keys(r, 'Alt+KeyV'); await r.button('Add a profile').click(); await r.wait(); await twice('profile');
  await r.wait(500); await r.answer(found); await keys(r, 'Enter'); await r.wait(600); assert.equal((await r.calls()).length, 1, 'a moment later Enter sends as always');
}));

test('a chat that is running keeps showing the model it runs on', withLibrary(own, async (r) => {
  await chat(r); await agreed(r); await r.answer({ ...same, reply: 'x'.repeat(300) }, { delay: 300 }); await say(r).fill('one'); await keys(r, 'Enter'); await r.wait();
  await keys(r, 'Escape'); await r.wait(); await r.button('Organize with Claude').click(); await r.wait(); await pick(r, /^Opus/); await r.wait(); await keys(r, 'Escape'); await r.wait();
  await r.p.locator('#pl-list .row', { hasText: 'Hello' }).locator('button').first().click(); await r.wait();
  assert.ok(await model(r).isDisabled(), 'still running'); assert.equal(await last(r), HAIKU); assert.match(await model(r).innerText(), /Haiku/); assert.match(await r.p.locator('.uses').innerText(), /and Haiku 5\.5\./);
  await r.p.locator('#pl-model:enabled').waitFor({ timeout: 15000 }); assert.match(await model(r).innerText(), /Opus/); assert.match(await r.p.locator('.uses').innerText(), /and Opus 5\.6\./);
}));

test('the open menu: another tab saving leaves it open, and going back to the box closes it', withLibrary(own, async (r) => {
  await chat(r); await agreed(r); const menu = r.p.locator('.which .menu'); await say(r).fill('not finished'); await model(r).click(); await keys(r, 'ArrowDown');
  await r.sw.evaluate(async () => { const { library } = await chrome.storage.local.get('library'); library.folders[0].name = 'Letters'; await chrome.storage.local.set({ library, savedBy: 'x:1' }); }); await r.wait();
  assert.equal(await menu.count(), 1); await keys(r, 'Enter'); await r.wait(); assert.equal((await r.calls()).length, 0); assert.match(await model(r).innerText(), /Sonnet/); assert.equal(await say(r).inputValue(), 'not finished');
  await model(r).click(); await keys(r, 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab'); assert.equal(await on(r), 'pl-say'); assert.equal(await menu.count(), 0); await keys(r, 'End'); await r.p.keyboard.type(' def'); assert.equal(await say(r).inputValue(), 'not finished def');
}));

test('Esc held on the menu stays in the profile', withLibrary(own, async (r) => {
  await r.open(); await r.claude({ ...found, kinds: [] }); await agreed(r); await keys(r, 'Alt+KeyV'); await r.button('Edit Rivera Plumbing').click(); await r.wait(); await say(r).fill('what do you think?'); await keys(r, 'Enter'); await r.wait(600);
  await model(r).click(); for (let i = 0; i < 4; i++) { await r.p.keyboard.down('Escape'); await r.wait(30); } await r.p.keyboard.up('Escape'); await r.wait(200);
  assert.equal(await r.p.locator('.which .menu').count(), 0); assert.equal(await r.p.locator('.turn.claude').count(), 1);
}));
