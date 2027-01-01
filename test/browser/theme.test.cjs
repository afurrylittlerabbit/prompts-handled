// Light and dark: the switch in the library, the choice in Settings, and following the page until someone chooses.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const own = { seed: { voices: [BUSINESS], voiceId: 'v1' } }, LIGHT = 'rgb(255, 255, 255)', DARK = 'rgb(14, 14, 14)';
const ground = (page) => page.locator('dialog:not(.ask)').evaluate((e) => getComputedStyle(e).backgroundColor);
const toggle = (page) => page.getByRole('switch', { name: 'Dark mode' }), on = (page) => toggle(page).getAttribute('aria-checked');
const focused = (page) => page.evaluate(() => document.getElementById('prompt-library-host').shadowRoot.activeElement?.id);
const settings = async (r) => { const s = await r.ctx.newPage(); s.on('pageerror', (e) => r.errors.push(String(e))); await s.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await s.waitForTimeout(300); return s; };
const paper = (s) => s.evaluate(() => getComputedStyle(document.body).backgroundColor), PAPER = { light: 'rgb(247, 245, 241)', dark: DARK };

test('the switch turns dark on and off with the mouse, keeps the search, and survives a refresh', withLibrary(own, async (r) => {
  const { p } = r;
  await r.open(); assert.deepEqual([await on(p), await ground(p)], ['false', LIGHT]);
  await p.keyboard.type('review'); await r.wait(); await p.evaluate(() => { window.row = document.getElementById('prompt-library-host').shadowRoot.querySelector('.row.sel'); });
  await toggle(p).click();
  assert.deepEqual([await on(p), await ground(p)], ['true', DARK]);
  assert.equal(await p.locator('#pl-find').inputValue(), 'review');
  assert.equal(await focused(p), 'pl-find', 'the cursor stays in the search box');
  assert.ok(await p.evaluate(() => window.row.isConnected && window.row.matches('.sel')), 'the list is not drawn again');
  await p.keyboard.type('s'); assert.equal(await p.locator('#pl-find').inputValue(), 'reviews');
  await r.wait(); assert.equal((await r.store()).theme, 'dark');
  await p.reload(); await r.wait(600); await r.open(); assert.deepEqual([await on(p), await ground(p)], ['true', DARK]);
  await toggle(p).click(); assert.deepEqual([await on(p), await ground(p)], ['false', LIGHT]);
  await r.wait(); assert.equal((await r.store()).theme, 'light');
}));

test('the switch works with the keyboard, keeps its place, and a held Enter turns it once', withLibrary(own, async (r) => {
  const { p } = r;
  await r.open(); await toggle(p).focus();
  await p.keyboard.press('Space'); assert.deepEqual([await on(p), await focused(p)], ['true', 'pl-dark']);
  await p.keyboard.press('Enter'); assert.deepEqual([await on(p), await focused(p)], ['false', 'pl-dark']);
  for (let i = 0; i < 4; i++) await p.keyboard.down('Enter');
  await p.keyboard.up('Enter'); assert.deepEqual([await on(p), await focused(p)], ['true', 'pl-dark']);
  assert.equal(await r.box(), ''); assert.equal(await r.sent(), 0);
}));

test('until someone chooses, the library looks like the page, also when something odd is stored', withLibrary({ seed: { ...own.seed, theme: 'purple' } }, async (r) => {
  const { p } = r;
  await r.open(); assert.deepEqual([await on(p), await ground(p)], ['false', LIGHT]);
  await p.keyboard.press('Escape'); await p.evaluate(() => { document.body.style.background = '#262624'; });
  await r.open(); assert.deepEqual([await on(p), await ground(p)], ['true', DARK], 'the switch shows a look that was picked by itself');
  assert.equal((await r.store()).theme, 'purple', 'looking changes nothing');
}));

test('questions and messages wear the same look as the library', withLibrary({ ...own, dark: true }, async (r) => {
  const { p } = r, all = () => p.evaluate(() => [...document.getElementById('prompt-library-host').shadowRoot.querySelectorAll('dialog,.toast')].map((e) => e.classList.contains('dark')));
  await r.open(); assert.deepEqual(await all(), [true, true, true]);
  await toggle(p).click(); await r.wait(); assert.deepEqual(await all(), [false, false, false]);
  await p.keyboard.press('Enter'); await r.wait(); await r.button('More').click(); await r.button('Delete this prompt').click(); await r.wait(); assert.deepEqual(await all(), [false, false, false]);
  await r.button('Delete prompt').click(); await p.locator('.toast').waitFor(); assert.deepEqual(await all(), [false, false, false]);
}));

test('a second tab and Settings follow at once, without losing what is being typed there', withLibrary({ seed: { ...own.seed, library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: [{ id: 'a', title: 'Quote', body: 'Say hello.', key: null }] }] } } }, async (r) => {
  const { p } = r, two = await r.newTab();
  await two.keyboard.press('Alt+KeyQ'); await two.locator('#pl-find').waitFor(); await two.locator('#pl-find').fill('quote'); await two.locator('#pl-find').evaluate((e) => e.setSelectionRange(2, 2));
  const s = await settings(r); await s.fill('#key', 'half a key');
  await p.bringToFront(); await r.open(); await toggle(p).click(); await r.wait();
  assert.deepEqual([await on(two), await ground(two)], ['true', DARK]);
  assert.deepEqual(await two.locator('#pl-find').evaluate((e) => [e.value, e.selectionStart]), ['quote', 2]); assert.equal(await focused(two), 'pl-find');
  assert.equal(await paper(s), PAPER.dark); assert.ok(await s.getByLabel('Dark', { exact: true }).isChecked()); assert.equal(await s.inputValue('#key'), 'half a key');
  await two.close();
}));

test('Settings needs no key for this, turns open tabs, and goes back to following Claude', withLibrary({ ...own, dark: true }, async (r) => {
  const { p } = r, s = await settings(r), pick = async (name) => { await s.getByLabel(name, { exact: true }).check(); await s.waitForTimeout(300); };
  await p.bringToFront(); await r.open(); await s.bringToFront();
  assert.ok(await s.getByLabel('Same as Claude', { exact: true }).isChecked()); assert.equal(await paper(s), PAPER.dark, 'the computer is dark');
  await pick('Light'); assert.equal(await paper(s), PAPER.light); assert.deepEqual([await on(p), await ground(p)], ['false', LIGHT]);
  await s.reload(); await s.waitForTimeout(300); assert.ok(await s.getByLabel('Light', { exact: true }).isChecked()); assert.equal(await paper(s), PAPER.light);
  await pick('Same as Claude'); assert.equal(await paper(s), PAPER.dark); assert.deepEqual([await on(p), await ground(p)], ['true', DARK]);
  assert.ok(!('theme' in await r.store()), 'nothing is left behind');
}));

test('a backup neither holds the look nor changes it', withLibrary({ seed: { ...own.seed, theme: 'dark' } }, async (r) => {
  const { p } = r, fs = require('fs');
  await r.open(); await p.locator('#pl-file').setInputFiles(require('path').join(__dirname, '../fixtures/backup-1.7.1.json')); await r.button('Replace mine').click();
  const [file] = await Promise.all([p.waitForEvent('download'), r.button('Back up mine, then replace').click()]), saved = fs.readFileSync(await file.path(), 'utf8'); await p.getByText('Backup restored').waitFor();
  assert.ok(!('theme' in JSON.parse(saved)));
  await p.locator('#pl-file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...JSON.parse(saved), theme: 'light' })) });
  await r.button('Replace mine').click(); await r.button('Replace without a backup').click(); await p.getByText('Backup restored').waitFor();
  assert.equal((await r.store()).theme, 'dark'); assert.equal(await ground(p), DARK);
}));

// Low, narrow and crowded, the options under the folders stay whole.
for (const size of [[1440, 900], [1280, 560], [1280, 520], [620, 860], [620, 560]]) test(`with many folders every option can be seen and pressed at ${size.join(' by ')}`, withLibrary({ size, seed: { ...own.seed, library: { version: 2, openKey: 'Alt+KeyQ', folders: Array.from({ length: 18 }, (_, i) => ({ id: `f${i}`, name: `Folder ${i}`, prompts: [] })) } } }, async (r) => {
  await r.open();
  const [rail, last, ...rest] = await r.p.evaluate(() => { const at = (e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom, b.left, b.right]; }, root = document.getElementById('prompt-library-host').shadowRoot; return [at(root.querySelector('.rail')), at(root.querySelector('.home.area')), ...[...root.querySelectorAll('.tools button, .tools .track')].map(at)]; });
  assert.equal(rest.length, 7);
  for (const b of rest) assert.ok(b[0] >= rail[0] && b[1] <= Math.min(rail[1], last[1]) && b[2] >= rail[2] && b[3] <= rail[3], `${b} is outside ${rail}`);
}));
