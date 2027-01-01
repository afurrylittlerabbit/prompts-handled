// Pictures of the main screens in shots/, light, dark and narrow. Look at them after every change to the screens.
// `node scripts/shots.cjs dark` makes only those, so the three can run side by side.
const { start, BUSINESS } = require('../test/browser/helpers.cjs'), { own, tools, btn } = require('../test/browser/backup-tools.cjs');
(async () => {
  for (const [tag, options] of [['light', {}], ['dark', { dark: true }], ['narrow', { size: [620, 860] }]].filter(([tag]) => !process.argv[2] || tag === process.argv[2])) {
    const r = await start({ ...options, seed: { voices: [BUSINESS], voiceId: 'v1' } }), { p } = r, shot = (n) => r.shot(`${tag}-${n}`);
    await r.open(); await r.claude({ kind: 'writing', title: 'Quiet quote', folder: 'Sales', business: true, prompt: 'Email {{First name}} about {{Job}}.\n\nHow firm: {{Firmness: gentle | firm}}', note: 'Kept it short.' });
    await shot('1-home'); await p.keyboard.press('Enter'); await r.wait(); await shot('2-fill-in'); await p.keyboard.type('Dana'); await p.keyboard.press('Control+Enter'); await r.wait(); await shot('3-still-empty');
    await p.keyboard.press('Escape'); await r.wait(); await r.button('New prompt').first().click(); await r.wait(); await shot('4-new');
    await p.locator('#pl-say').fill('email to a quiet lead'); await p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.button('Fill in the blanks').waitFor(); await shot('5-written');
    await r.answer({ reply: 'Added.', changed: true, title: '', prompt: 'Email {{First name}} about {{Job}}.\n\nAsk what is holding them up.' }); await p.locator('#pl-say').fill('ask what is holding them up'); await p.keyboard.press('Enter'); await r.wait(700); await shot('6-changed'); await p.locator('#pl-model').click(); await r.wait(); await shot('6b-model-menu'); await p.keyboard.press('Escape');
    await r.button('Edit the text').click(); await r.wait(); await shot('7-edit'); await p.keyboard.press('Alt+KeyV'); await r.wait(); await r.button('Edit Rivera Plumbing').click(); await r.wait(); await shot('8-business');
    const site = 'https://riveraplumbing.com/about', put = (box, text, replace = true) => ({ box, title: '', text, replace, from: site });
    await r.answer({ business_name: 'Rivera Plumbing', business_site: 'riveraplumbing.com', best: [], kinds: ['business', 'voice'], suggest: '', finished: false, reply: 'I found your website and filled in what it says. Do you charge extra for Saturday visits?', boxes: [put('facts', 'Serves Dayton and nearby towns\nOpen Saturdays, 8 to noon'), put('use', 'same day, no surprises', false), put('avoid', 'cheap', false)] }, { pages: [site], delay: 400 });
    await p.locator('#pl-say').fill("We're in Dayton. Look us up and bring this up to date."); await p.keyboard.press('Enter'); await r.wait(250); await shot('8b-business-searching'); await p.locator('.turn.claude:not(.live)').waitFor(); await r.wait(); await shot('8c-business-found');
    await r.button('See the Markdown').click(); await r.wait(); await shot('8d-profile-markdown');
    await p.keyboard.press('Control+s'); await r.wait(400); await p.locator('.toast').evaluate((t) => t.hidePopover()).catch(() => {}); if (await r.button('Done').isVisible()) await r.button('Done').click(); await r.button('Attach a profile').click(); await r.wait(); await shot('11-new-profile');
    const ask = (reply, suggest, boxes, kinds = ['persona']) => r.answer({ business_name: '', business_site: '', best: [], kinds, reply, suggest, finished: false, boxes: boxes.map(([box, text, title = '']) => ({ box, title, text, replace: false, from: '' })) });
    await ask('What do you want to use this profile for?', 'A typical customer, so my emails speak to her.', []); await r.button(/^Grill me/).click(); await r.wait(900);
    await ask('"A good price" could be anyone. What did the last customer like her say when she saw your quote?', 'She asked if the price could go up once we had started.', [['name', 'Busy Beth'], ['who', 'A homeowner in her forties with a job and two kids. Her water heater just failed.'], ['worries', 'Surprise charges, and waiting all day for someone to show up'], ['other', 'Calls three plumbers and picks the one who answers', 'How she chooses']]); await r.button('Use this answer').click(); await r.wait(900); await shot('12-grill-me');
    await r.button('Save', { exact: true }).click(); await r.wait(400); await p.locator('.toast').evaluate((t) => t.hidePopover()).catch(() => {}); await shot('13-attached'); await r.button('Take off Busy Beth').click(); await r.button('Attach a profile').click(); await r.wait(); await shot('14-attach-menu');
    const settings = await r.ctx.newPage(); await settings.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await settings.waitForTimeout(400); await r.shot(`${tag}-10-settings`, settings);
    await r.stop();
    const folders = ['Estimates', 'Follow-ups', 'Reviews', 'Social posts', 'Newsletters', 'Hiring', 'Suppliers', 'Invoices', 'Complaints', 'Website', 'Ads', 'Holiday hours', 'Warranty', 'Training', 'Permits', 'Referrals', 'Partners', 'Events'].map((name, i) => ({ id: `f${i}`, name, prompts: [{ id: `p${i}`, title: `${name} email`, body: 'Email {{Customer}} about {{Job}}.', key: null }] }));
    const m = await start({ ...options, seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders } } });
    await m.open(); await m.shot(`${tag}-9-many-folders`); await m.stop();
    const b = await start({ ...options, ...own() }), t = await tools(b), two = (n) => b.shot(`${tag}-${n}`), see = (n, page) => b.shot(`${tag}-${n}`, page);
    await b.open(); await two('15-backup-offer'); let set = await t.settings(); await set.waitForTimeout(300); await see('16-backup-set-up', set);
    await btn(set, 'Choose where to save').click(); await set.getByText('Last backup:').waitFor(); await set.waitForTimeout(300); await see('17-backup-on', set); await b.p.bringToFront(); await b.wait(); await two('17b-library-backup-on');
    const [name] = Object.keys(await t.files()), file = (await t.files())[name]; file.older = [1, 4].map((n) => ({ ...file, saved: file.saved - n * 86400000 }));
    await b.p.bringToFront(); await b.p.locator('#pl-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) }); await b.wait(400); await two('18-pick-a-copy'); await b.p.keyboard.press('Escape'); await b.wait();
    await t.access('prompt'); await set.reload(); await set.getByText('Keep your backup running').waitFor(); await set.waitForTimeout(300); await see('19-backup-question', set); await b.p.bringToFront(); await b.wait(); await two('20-backup-paused');
    await t.access('granted'); await b.sw.evaluate(async (n) => (await navigator.storage.getDirectory()).removeEntry(n), name); await set.bringToFront(); await set.reload(); await set.getByText('have stopped').waitFor(); await set.waitForTimeout(300); await see('21-backup-gone', set);
    await btn(set, 'Turn off').click(); await set.getByText('are off.').waitFor(); await see('22-backup-off', set); await t.put('Old.json', { ...file, folders: [{ id: 'o', name: 'Old', prompts: [{ id: 'o1', title: 'Spring tune-up', body: 'Remind {{Customer}}.', key: null }] }] }); await t.set(set, { pick: 'Old.json' });
    await b.sw.evaluate(() => chrome.storage.local.remove('backup')); await set.waitForTimeout(200); await btn(set, 'I already have a backup').click(); await set.getByText('We found').waitFor(); await see('23-backup-found', set); await btn(set, 'Bring it back').click(); await set.getByText('brought back').waitFor(); await see('24-backup-same-file', set);
    await b.stop();
  }
  console.log('Pictures are in shots/');
})();
