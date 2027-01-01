// Pictures of the main screens in shots/, light, dark and narrow. Look at them after every change to the screens.
// `node scripts/shots.cjs dark` makes only those, so the three can run side by side.
const { start, BUSINESS } = require('../test/browser/helpers.cjs');
(async () => {
  for (const [tag, options] of [['light', {}], ['dark', { dark: true }], ['narrow', { size: [620, 860] }]].filter(([tag]) => !process.argv[2] || tag === process.argv[2])) {
    const r = await start({ ...options, seed: { voices: [BUSINESS], voiceId: 'v1' } }), { p } = r, shot = (n) => r.shot(`${tag}-${n}`);
    await r.open(); await r.claude({ kind: 'writing', title: 'Quiet quote', folder: 'Sales', business: true, prompt: 'Email {{First name}} about {{Job}}.\n\nHow firm: {{Firmness: gentle | firm}}', note: 'Kept it short.' });
    await shot('1-home'); await p.keyboard.press('Enter'); await r.wait(); await shot('2-fill-in'); await p.keyboard.type('Dana'); await p.keyboard.press('Control+Enter'); await r.wait(); await shot('3-still-empty');
    await p.keyboard.press('Escape'); await r.wait(); await r.button('New prompt').first().click(); await r.wait(); await shot('4-new');
    await p.locator('#pl-say').fill('email to a quiet lead'); await p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.button('Fill in the blanks').waitFor(); await shot('5-written');
    await r.answer({ reply: 'Added.', changed: true, title: '', prompt: 'Email {{First name}} about {{Job}}.\n\nAsk what is holding them up.' }); await p.locator('#pl-say').fill('ask what is holding them up'); await p.keyboard.press('Enter'); await r.wait(700); await shot('6-changed');
    await r.button('Edit the text').click(); await r.wait(); await shot('7-edit'); await p.keyboard.press('Alt+KeyV'); await r.wait(); await r.button('Edit Rivera Plumbing').click(); await r.wait(); await shot('8-business');
    const site = 'https://riveraplumbing.com/about', put = (box, text, replace = true) => ({ box, text, replace, from: site });
    await r.answer({ business_name: 'Rivera Plumbing', business_site: 'riveraplumbing.com', best: [], reply: 'I found your website and filled in what it says. Do you charge extra for Saturday visits?', boxes: [put('facts', 'Serves Dayton and nearby towns\nOpen Saturdays, 8 to noon'), put('use', 'same day, no surprises', false), put('avoid', 'cheap', false)] }, { pages: [site], delay: 400 });
    await p.locator('#pl-say').fill("We're in Dayton. Look us up and bring this up to date."); await p.keyboard.press('Enter'); await r.wait(250); await shot('8b-business-searching'); await p.locator('.turn.claude:not(.live)').waitFor(); await r.wait(); await shot('8c-business-found');
    const settings = await r.ctx.newPage(); await settings.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await settings.waitForTimeout(400); await r.shot(`${tag}-10-settings`, settings);
    await r.stop();
    const folders = ['Estimates', 'Follow-ups', 'Reviews', 'Social posts', 'Newsletters', 'Hiring', 'Suppliers', 'Invoices', 'Complaints', 'Website', 'Ads', 'Holiday hours', 'Warranty', 'Training', 'Permits', 'Referrals', 'Partners', 'Events'].map((name, i) => ({ id: `f${i}`, name, prompts: [{ id: `p${i}`, title: `${name} email`, body: 'Email {{Customer}} about {{Job}}.', key: null }] }));
    const m = await start({ ...options, seed: { voices: [BUSINESS], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders } } });
    await m.open(); await m.shot(`${tag}-9-many-folders`); await m.stop();
  }
  console.log('Pictures are in shots/');
})();
