// Dragging the library around, however it was opened.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const folders = [{ id: 'f1', name: 'Sales', prompts: [{ id: 'p1', title: 'Spring offer', body: 'Write a spring offer.', key: null }, { id: 'p2', title: 'Fall offer', body: 'Write a fall offer.', key: null }] }, { id: 'f2', name: 'Jobs', prompts: [] }];
const seed = { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders } }, big = { seed, size: [1500, 1000] };
const near = (a, b, by = 2) => Math.abs(a - b) <= by, at = (r) => r.p.locator('dialog[open]:not(.ask)').boundingBox(), grip = (r) => r.p.locator('#pl-grip'), focused = (r) => r.p.evaluate(() => document.getElementById('prompt-library-host').shadowRoot.activeElement?.id);
const inView = async (r) => { const b = await at(r), { width, height } = r.p.viewportSize(); return b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height; };
async function drag(r, from, dx, dy) { const { mouse } = r.p; await mouse.move(from.x, from.y); await mouse.down(); await mouse.move(from.x + dx / 2, from.y + dy / 2); await mouse.move(from.x + dx, from.y + dy); await mouse.up(); await r.wait(350); }
const middle = async (x) => { const b = await x.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const moved = async (r, was, dx, dy, why) => { const now = await at(r); assert.ok(near(now.x, was.x + dx) && near(now.y, was.y + dy), `${why}: ${JSON.stringify([was, now])}`); };

test('dragging by the grip moves it, stays in sight, is remembered, and two presses put it back', withLibrary(big, async (r) => {
  const { p } = r; await r.open(); const first = await at(r);
  await drag(r, await middle(grip(r)), 2, 2); await moved(r, first, 0, 0, 'a shaky press'); await r.wait(600);
  await drag(r, await middle(grip(r)), -90, 50); await moved(r, first, -90, 50, 'dragged'); assert.equal(await focused(r), 'pl-find', 'the cursor stays'); assert.deepEqual((await r.store()).panel, { x: -90, y: 50 });
  // Let go far outside: that is not the click that closes it.
  await drag(r, await middle(grip(r)), -900, -900); assert.ok(await inView(r)); await moved(r, first, -first.x + 16, -first.y + 20, 'as far as it goes');
  // To the right and down half of it can go out of the window. The grip never does, and a message stays readable.
  await drag(r, await middle(grip(r)), 1480, 975); const far = await at(r), dots = await grip(r).boundingBox(); assert.ok(near(far.x + far.width / 2, 1500) && near(far.y + far.height / 2, 1000), JSON.stringify(far)); assert.ok(dots.x + dots.width < 1500 && dots.y + dots.height < 1000);
  await grip(r).focus(); await p.keyboard.press('ArrowRight'); await moved(r, far, 0, 0, 'no further'); await drag(r, await middle(grip(r)), -1200, -900); await moved(r, first, -first.x + 16, -first.y + 20, 'and back');
  await drag(r, await middle(grip(r)), 100, 60); const there = await at(r);
  // Every screen, closing, a refresh and another tab.
  await r.button('New prompt').first().click(); await r.wait(); await moved(r, there, 0, 0, 'another screen'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await r.open(); await moved(r, there, 0, 0, 'opened again');
  await p.reload(); await r.wait(600); await r.open(); await moved(r, there, 0, 0, 'after a refresh');
  const tab = await r.newTab(); await tab.keyboard.press('Alt+KeyQ'); await tab.locator('#pl-find').waitFor(); const other = await tab.locator('dialog[open]').boundingBox(); assert.ok(near(other.x, there.x) && near(other.y, there.y), 'another tab');
  await p.bringToFront(); await grip(r).dblclick(); await r.wait(400); await moved(r, first, 0, 0, 'put back'); assert.ok(!('panel' in await r.store())); assert.ok(near((await tab.locator('dialog[open]').boundingBox()).x, first.x), 'there too');
  await p.mouse.click(20, 500); await r.wait(); assert.equal(await p.locator('dialog[open]').count(), 0, 'a click outside still closes it');
}));

test('the arrow keys move it from the grip, and Enter twice puts it back', withLibrary(big, async (r) => {
  const { p } = r; await r.open(); const first = await at(r); await grip(r).focus();
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowDown'); await r.wait(400); await moved(r, first, -32, 16, 'arrows'); assert.deepEqual((await r.store()).panel, { x: -32, y: 16 }); assert.equal(await focused(r), 'pl-grip');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await r.wait(300); await moved(r, first, 0, 0, 'back'); assert.equal(await r.box(), '', 'no prompt was used');
  await p.keyboard.type('fall'); assert.equal(await p.locator('#pl-find').inputValue(), 'fall', 'typing still searches');
}));

test('the empty part of the top bar drags it too, and nothing else in there does', withLibrary(big, async (r) => {
  const { p } = r, picked = () => p.evaluate(() => String(getSelection())); await r.open(); let was = await at(r);
  const gap = async (a, b) => { const x = await p.locator(a).boundingBox(), y = await p.locator(b).boundingBox(); return { x: (x.x + x.width + y.x) / 2, y: y.y + y.height / 2 }; };
  await drag(r, await gap('.find', '#pl-chip'), 60, 40); await moved(r, was, 60, 40, 'home'); was = await at(r);
  await p.locator('#pl-find').fill('offer'); await drag(r, await middle(p.locator('#pl-find')), 60, 40); await drag(r, await middle(p.locator('#pl-chip')), 30, 60); await moved(r, was, 0, 0, 'a box and a button'); await p.locator('#pl-chip').click(); await p.locator('.menu').waitFor();
  await drag(r, await middle(p.locator('.menu hr')), 40, 40); await moved(r, was, 0, 0, 'an open menu'); await p.keyboard.press('Escape'); await p.locator('#pl-find').fill('');
  // On a prompt: with something typed, and with an open folder list around.
  await r.button('New prompt').first().click(); await p.locator('#pl-title').fill('My title'); await drag(r, await gap('#pl-title', 'select[aria-label="Folder"]'), -50, -30); await moved(r, was, -50, -30, 'a prompt'); was = await at(r); assert.equal(await focused(r), 'pl-title'); assert.equal(await p.locator('#pl-title').inputValue(), 'My title');
  await p.locator('#pl-title').dblclick(); await p.keyboard.type('Our'); assert.match(await p.locator('#pl-title').inputValue(), /Our/, 'words in the title can still be picked'); await p.getByLabel('Folder').selectOption({ label: 'Jobs' }); await r.button('Back to your prompts').click();
  await r.button('Organize with Claude').click(); await drag(r, await middle(p.locator('.top h2')), 40, 30); await moved(r, was, 40, 30, 'organize, by its title'); assert.equal(await picked(), '');
  was = await at(r); await p.keyboard.press('Escape'); await p.locator('#pl-chip').click(); await r.button('Add a profile').click(); await drag(r, await middle(p.locator('.top h2')), -40, -30); await moved(r, was, -40, -30, 'a profile'); assert.equal(await focused(r), 'pl-voice-name');
}));

test('a message moves along with it, and prompts can still be dragged to a folder', withLibrary(big, async (r) => {
  const { p } = r; await r.open(); await drag(r, await middle(grip(r)), 120, 60); const was = await at(r);
  await p.locator('.row').filter({ hasText: 'Spring offer' }).dragTo(p.locator('.folders button').filter({ hasText: 'Jobs' })); await p.getByText('Moved "Spring offer" to Jobs').waitFor(); await moved(r, was, 0, 0, 'dragging a prompt');
  assert.deepEqual((await r.store()).library.folders[1].prompts.map((x) => x.id), ['p1']);
  const off = async () => { const t = await middle(p.locator('.toast')), b = await at(r); return t.x - b.x - b.width / 2; }; assert.ok(near(await off(), 0)); await drag(r, await middle(grip(r)), -150, -20); assert.ok(near(await off(), 0)); await r.button('Undo').click(); await r.wait(); assert.equal((await r.store()).library.folders[1].prompts.length, 0);
}));

test('a smaller window keeps it in sight, a small one leaves no room to drag, and a bigger one brings it back', withLibrary({ seed: { ...seed, panel: { x: 190, y: 100 } }, size: [1500, 1000] }, async (r) => {
  const { p } = r; await r.open(); const was = await at(r); assert.ok(near(was.x, 210 + 190) && near(was.y, 130 + 100), JSON.stringify(was));
  await p.setViewportSize({ width: 1250, height: 800 }); await r.wait(); assert.ok(await grip(r).isVisible()); await moved(r, { x: 85, y: 30 }, 190, 100, 'as far from the middle as before');
  await p.setViewportSize({ width: 700, height: 600 }); await r.wait(); const small = await at(r); assert.equal(await grip(r).isVisible(), false); assert.ok(near(small.x, 16) && near(small.y, 20), JSON.stringify(small));
  await drag(r, { x: small.x + 5, y: small.y + 30 }, 80, 80); await moved(r, small, 0, 0, 'no room');
  await p.setViewportSize({ width: 1500, height: 1000 }); await r.wait(); await moved(r, was, 0, 0, 'back where it was');
}));

test('a broken or far away place is put right, and it never goes in a backup', withLibrary({ seed: { ...seed, panel: { x: 9000, y: -9000 } }, size: [1500, 1000] }, async (r) => {
  await r.open(); const edge = await at(r); assert.ok(near(edge.x + edge.width / 2, 1500) && near(edge.y, 20), JSON.stringify(edge)); assert.doesNotMatch(await r.sw.evaluate(async () => JSON.stringify(PLData.backupOf(await chrome.storage.local.get(null), 1))), /panel/);
  for (const panel of [{ x: 'no', y: null }, 'left', null, [1, 2]]) { await r.sw.evaluate((x) => chrome.storage.local.set({ panel: x }), panel); await r.wait(200); const b = await at(r); assert.ok(near(b.x, 210) && near(b.y, 130), JSON.stringify([panel, b])); }
}));
