// Pictures of the main screens in shots/, light, dark and narrow. Look at them after every change to the screens.
// `node scripts/shots.cjs dark` makes only those, so the three can run side by side.
const { start, PROFILE } = require('../test/browser/helpers.cjs');
(async () => {
  for (const [tag, options] of [['light', {}], ['dark', { dark: true }], ['narrow', { size: [620, 860] }]].filter(([tag]) => !process.argv[2] || tag === process.argv[2])) {
    const r = await start({ ...options, seed: { voices: [PROFILE], voiceId: 'v1' } }), { p } = r, shot = (n) => r.shot(`${tag}-${n}`);
    await r.open(); await r.claude({ kind: 'writing', title: 'Quiet quote', folder: 'Sales', profile: true, prompt: 'Email {{First name}} about {{Job}}.\n\nHow firm: {{Firmness: gentle | firm}}', note: 'Kept it short.' });
    await shot('1-home'); await p.keyboard.press('Enter'); await r.wait(); await shot('2-fill-in'); await p.keyboard.type('Dana'); await p.keyboard.press('Control+Enter'); await r.wait(); await shot('3-still-empty');
    await p.keyboard.press('Escape'); await r.wait(); await r.button('New prompt').first().click(); await r.wait(); await shot('4-new');
    await p.locator('#pl-say').fill('email to a quiet lead'); await p.keyboard.press('Enter'); await r.button('I agree, send it').click(); await r.button('Fill in the blanks').waitFor(); await shot('5-written');
    await r.answer({ reply: 'Added.', changed: true, title: '', prompt: 'Email {{First name}} about {{Job}}.\n\nAsk what is holding them up.' }); await p.locator('#pl-say').fill('ask what is holding them up'); await p.keyboard.press('Enter'); await r.wait(700); await shot('6-changed');
    await r.button('Edit the text').click(); await r.wait(); await shot('7-edit'); await p.keyboard.press('Alt+KeyV'); await r.wait(); await shot('8-profile-menu'); await r.button('Edit Rivera Plumbing').click(); await r.wait(); await shot('8b-profile');
    await r.answer({ reply: 'I added how you handle emergencies. What counts as one?', changed: true, name: '', page: `${PROFILE.page}\n\n## Emergencies\n\nCall first, then write.`, learned: '' }); await p.locator('#pl-say').fill('In an emergency we call first'); await p.keyboard.press('Enter'); await p.locator('.changed').waitFor(); await r.wait(); await shot('8c-profile-changed');
    await r.button('Try it').click(); await r.wait(); await p.locator('#pl-need').fill('A reply to Dana, whose water heater is noisy'); await r.answer({ result: "Hi Dana,\n\nThank you for reaching out! That noise is usually the heating element, so don't turn it up. We can look on Saturday.\n\nAna" }, { answers: { check: { generic: [{ words: 'Thank you for reaching out!', question: 'How do you open a reply?' }] } } }); await r.button('Try it', { exact: true }).click(); await p.locator('#pl-g-0').waitFor(); await shot('8d-profile-try');
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await r.wait(); await p.keyboard.press('Alt+KeyV'); await r.button(/^All profiles/).click(); await r.wait(); await shot('8e-profiles'); await r.button('New profile').click(); await r.wait(); await p.locator('#pl-given').fill('How I script my woodworking videos'); await shot('8f-new-profile');
    await r.answer({ question: 'Tell me about the last video you made. What did you do first?', enough: false, learned: '' }); await r.button('Interview me').click(); await p.locator('.turn.claude:not(.live)').waitFor(); await r.wait(4500); await shot('8g-interview');
    const settings = await r.ctx.newPage(); await settings.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await settings.waitForTimeout(400); await r.shot(`${tag}-10-settings`, settings);
    await r.stop();
    const folders = ['Estimates', 'Follow-ups', 'Reviews', 'Social posts', 'Newsletters', 'Hiring', 'Suppliers', 'Invoices', 'Complaints', 'Website', 'Ads', 'Holiday hours', 'Warranty', 'Training', 'Permits', 'Referrals', 'Partners', 'Events'].map((name, i) => ({ id: `f${i}`, name, prompts: [{ id: `p${i}`, title: `${name} email`, body: 'Email {{Customer}} about {{Job}}.', key: null }] }));
    const m = await start({ ...options, seed: { voices: [PROFILE], voiceId: 'v1', library: { version: 2, openKey: 'Alt+KeyQ', folders } } });
    await m.open(); await m.shot(`${tag}-9-many-folders`); await m.stop();
  }
  console.log('Pictures are in shots/');
})();
