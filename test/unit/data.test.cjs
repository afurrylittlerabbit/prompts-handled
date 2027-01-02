// Nobody loses anything: blanks, the finished text, coming from 1.7.1, backup files and search.
// A failure marked [P0] or [P1] means a person would lose work or send the wrong thing.
const { test: t } = require('node:test'), path = require('path'), fs = require('fs'), eq = require('assert').deepStrictEqual, yes = require('assert').ok;
const dir = path.join(__dirname, '../../extension'), D = require(path.join(dir, 'data.js')), V = require(path.join(dir, 'variables.js'));
let n = 0; const uid = () => `new${++n}`;
const keys = (b) => V.list(b).map((v) => v.key);
const P = (body, more = {}) => ({ id: 'p', title: 'T', body, key: null, ...more });
const L = (...bodies) => ({ version: 1, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: bodies.map((b, i) => P(b, { id: `p${i}` })) }] });
const mod = (body, had = true) => D.modernize(L(body), had).folders[0].prompts[0];
const B = { id: 'v', name: 'Ridgeline', site: 'ridge.com', signer: 'Ana', why: 'We answer', facts: 'Open Saturdays', tone: 'Plain' };
const values = (body, typed, v) => Object.fromEntries(V.list(body).map((x) => [x.key, D.fromVoice(x) ? D.valueFrom(x, v) ?? typed[x.key] ?? x.start : typed[x.key] ?? x.start]));     // the same rule as valuesOf() in library.js
const done = (p, typed, v) => D.finished(D.assemble(p, values(p.body, typed, v), v));

// ---- blanks
t('a name is asked for once, whatever its case and spaces', () => eq(keys('{{First  Name}} {{first name}} {{ FIRST NAME }}'), ['first name']));
t('a list or a start given later still counts', () => { eq(V.list('{{Tone}} {{Tone: a | b}}')[0].options, ['a', 'b']); eq(V.list('{{X}} {{X = 1}}')[0].start, '1'); });
t('the first list wins over a later one', () => eq(V.list('{{T: a | b}} {{T: c | d}}')[0].options, ['a', 'b']));
t("other tools' codes stay as they are", () => { const b = '{{#posts}}{{include:card}}{{/posts}} {{}} {{ }} { {x} }'; eq(keys(b), []); eq(V.fill(b, {}), b); });
t('a backslash is dropped and the code is kept', () => eq(V.fill('a \\{{title}} b', {}), 'a {{title}} b'));
t('what is typed is never read as a blank', () => eq(V.fill('{{A}}', { a: '{{B}} $& $1 \\{{C}}' }), '{{B}} $& $1 \\{{C}}'));
t('a start may hold = : and |', () => { eq(V.list('{{U = a=b}}')[0].start, 'a=b'); eq(V.list('{{U = http://x.y}}')[0].start, 'http://x.y'); });
t('letters of any language', () => eq(keys('{{Año}} {{顧客}} {{Ünal}}'), ['año', '顧客', 'ünal']));
t('pieces always add up to the text', () => { const b = 'x{{A}}\n\n{{B = 2}}\\{{C}}{{#d}}é👍{{A}}'; eq(V.pieces(b).map((p) => p.text ?? `<${p.key}>`).join(''), 'x<a>\n\n<b>{{C}}{{#d}}é👍<a>'); });
t('50,000 blanks in under 2 seconds', () => { const at = Date.now(); V.list('{{A b}} '.repeat(50000)); yes(Date.now() - at < 2000); });
t('many opening braces in under 2 seconds', () => { const at = Date.now(); V.pieces('{{'.repeat(50000) + 'a'.repeat(50000)); yes(Date.now() - at < 2000); });

// ---- the finished text
t('the business goes in front', () => { const s = done(P('Do it.'), {}, B); yes(s.startsWith('<profile>\n# Business and brand voice: Ridgeline')); yes(s.endsWith('\n\nDo it.')); });
t('new boxes are in the inserted text, empty ones are not', () => { const s = D.voiceText({ ...B, sells: ' ' }); for (const x of ['## Who signs\nAna', '## Why people pick it\nWe answer', '## Facts to get right\nOpen Saturdays']) yes(s.includes(x), x); yes(!s.includes('sells')); });
t('a voice from 1.7.1, without the new boxes, works', () => eq(D.voiceText({ id: 'x', name: 'A', site: '', does: '', sells: '', tone: 'Dry', use: '', avoid: '', samples: 'S' }), '<profile>\n# Business and brand voice: A\n\n## How it sounds\nDry\n\n## Writing samples\n<writing_samples>\nS\n</writing_samples>\n</profile>'));
t('switched off: nothing of the business', () => eq(done(P('Hi', { business: false }), {}, B), 'Hi'));
t('{{Voice}} goes where it is put, once', () => { const s = done(P('A {{Voice}} B'), {}, B); eq(s.split('<profile>').length, 2); yes(s.startsWith('A ')); });
t('[P2] {{Voice = calm}} puts the business in once', () => eq(done(P('A {{Voice = calm}} B'), {}, B).split('<profile>').length, 2));
t('[P1] a pick list called Voice keeps its choice without a business', () => eq(done(P('In a {{Voice: calm | loud}} voice.'), { voice: 'loud' }, null), 'In a loud voice.'));
t('a pick list called Voice keeps its choice with a business', () => yes(done(P('In a {{Voice: calm | loud}} voice.'), { voice: 'loud' }, B).endsWith('In a loud voice.')));
t('name, website and signer come from the business', () => yes(done(P('{{Your name}}, {{My name}}, {{Business name}}, {{Website}}'), {}, B).endsWith('Ana, Ana, Ridgeline, ridge.com')));
t('details the business lacks use what was typed, then show as [Name]', () => { const v = { ...B, site: '', signer: '' }, p = P('{{Your name}} {{Website}}', { business: false }); eq(done(p, { 'your name': 'Bo' }, v), 'Bo [Website]'); });
t('{{Customer name}} is an ordinary blank', () => eq(done(P('{{Customer name}}', { business: false }), { 'customer name': 'Dana' }, B), 'Dana'));
t('$ and braces in business details are left alone', () => yes(done(P('{{Business name}}'), {}, { ...B, name: 'A $& {{Website}}' }).endsWith('A $& {{Website}}')));

// ---- coming from 1.7.1
t('runs once: a saved 2.0 library is never touched', () => { const l = { ...L('Hi {{Customer name}}'), version: 2 }; eq(D.modernize(l, true), l); });
t('twice is the same as once', () => { const a = D.modernize(L('{{Customer name}} {{Client name}}'), true); eq(D.modernize(a, true), a); eq(a.version, 2); });
t('does not change what it is given', () => { const l = L('{{Customer name}}'), was = structuredClone(l); D.modernize(l, true); eq(l, was); });
t('{{Customer name}} and {{Client name}} become {{Business name}}', () => eq(keys(mod('{{ customer  NAME }} {{Client name}} {{Topic}}').body), ['business name', 'topic']));
t('id, shortcut, title and folder stay', () => { const l = L('a {{Customer name}}'); l.folders[0].prompts[0].key = 'Alt+Digit1'; const p = D.modernize(l, true).folders[0].prompts[0]; eq([p.id, p.key, p.title], ['p0', 'Alt+Digit1', 'T']); });
t('names that only look alike stay', () => { const b = "{{Customer's first name}} {{Customer names}} {{Customer name: a | b}} {{New customer name}}"; eq(mod(b).body, b); });
const MINE = 'Write a follow-up email to {{Customer name}} about {{Topic}}.\n\nTone: {{Tone: friendly | formal | direct}}\n\nNEVER mention price.';
t('[P0] an example the person rewrote is kept, with its title', () => { const l = L(MINE); l.folders[0].prompts[0].title = 'My quote chaser'; const p = D.modernize(l, true).folders[0].prompts[0]; yes(p.body.includes('NEVER mention price.'), p.body.slice(0, 90)); eq(p.title, 'My quote chaser'); });
t('[P0] the same, in a backup file', () => { const p = D.readBackup({ version: 2, voices: [B], folders: [{ id: 'f', name: 'F', prompts: [P(MINE)] }] }, uid).folders[0].prompts[0]; yes(p.body.includes('NEVER mention price.')); });
t('[P0] no business saved: {{Customer name}} stays a blank (modernize gets false)', () => eq(keys(mod('Thank {{Customer name}}', false).body), ['customer name']));
t('[P0] the same, in a backup file with no voices', () => { for (const voices of [[], undefined]) eq(keys(D.readBackup({ version: 2, voices, folders: [{ id: 'f', name: 'F', prompts: [P('Thank {{Customer name}}')] }] }, uid).folders[0].prompts[0].body), ['customer name']); });
t('[P1] an old {{Business name}} is still asked for', () => { const ks = keys(mod('From {{Customer name}} to the owner of {{Business name}}').body); eq(ks.length, 2); eq(ks.filter((k) => D.fromVoice({ key: k })).length, 1); });
t('[P2] \\{{Customer name}} is ordinary text and stays', () => eq(mod('The code \\{{Customer name}} x').body, 'The code \\{{Customer name}} x'));
t('[P2] {{Customer name = Acme}} still fills in from the business', () => yes(done(P(mod('To {{Customer name = Acme}}').body), {}, B).endsWith('To Ridgeline')));
t("[P2] a file's earlier versions are brought up to date too", () => eq(keys(D.readBackup({ version: 2, voices: [B], folders: [{ id: 'f', name: 'F', prompts: [P('x')] }], versions: { p: [{ at: 1, title: 'T', body: 'To {{Client name}}' }] } }, uid).versions.p[0].body), ['business name']));

// ---- backup files
const lib2 = { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: [P('To {{Customer name}}', { id: 'a', business: false, key: 'Alt+Digit1' }), P('B', { id: 'b' })] }] };
const file = () => JSON.parse(JSON.stringify(D.makeBackup(lib2, [{ ...B, key: null }], { a: [{ at: 5, title: 'T', body: 'old {{Customer name}}' }] })));
t('a 2.0 file comes back whole', () => { const g = D.readBackup(file(), uid, 'Alt+KeyQ'); eq(g.folders, lib2.folders); eq(g.versions.a[0].body, 'old {{Customer name}}'); for (const k of ['why', 'facts', 'signer', 'tone']) eq(g.voices[0][k], B[k]); });
t('a real backup file made by 1.7.1', () => { const f = path.join(__dirname, '../fixtures/backup-1.7.1.json'); const g = D.readBackup(JSON.parse(fs.readFileSync(f, 'utf8')), uid, 'Alt+KeyQ'); eq(g.folders.length, 3); eq(g.voices.length, 2); eq(Object.keys(g.versions).length, 1); });
t('older files: no ids, voices or versions', () => { const g = D.readBackup({ folders: [{ prompts: [{ body: 'x', title: 7 }] }, {}] }, uid); eq(g.voices, null); eq([g.folders[0].name, g.folders[0].prompts[0].title, g.folders[1].prompts.length], ['Folder', '7', 0]); });
t('the same id or shortcut twice is made different', () => { const g = D.readBackup({ version: 3, openKey: 'Alt+KeyQ', folders: [{ id: 'x', name: 'F', prompts: [P('1', { id: 'x', key: 'Alt+KeyQ' }), P('2', { id: 'y', key: 'F8' }), P('3', { id: 'y', key: 'F8' })] }] }, uid); const ps = g.folders[0].prompts; eq(new Set([g.folders[0].id, ...ps.map((p) => p.id)]).size, 4); eq(ps.map((p) => p.key), [null, 'F8', null]); });
t("a file without an opening shortcut can't take the one used here", () => eq(D.readBackup({ version: 3, folders: [{ id: 'f', name: 'F', prompts: [P('1', { key: 'Alt+KeyQ' })] }] }, uid, 'Alt+KeyQ').folders[0].prompts[0].key, null));
for (const [name, x] of Object.entries({ null: null, text: 'x', list: [], 'no folders': {}, 'folders is text': { folders: 'x' }, 'empty folder entry': { folders: [null] }, 'prompts is text': { folders: [{ prompts: 'abc' }] }, 'prompt without text': { folders: [{ prompts: [{ title: 'x' }] }] }, 'empty voice': { folders: [], voices: [null] } })) t(`broken file is refused: ${name}`, () => require('assert').throws(() => D.readBackup(x, uid)));
t('damaged earlier versions are dropped, the prompt stays', () => { const g = D.readBackup({ version: 3, folders: [{ id: 'f', name: 'F', prompts: [P('x')] }], versions: { p: [null, 3, { at: 'z', body: 'x' }, { at: 2, body: 'ok' }] } }, uid); eq(g.versions.p.length, 1); });

// ---- earlier versions
t('newest first, no doubles, never itself', () => { let l = D.addVersion([], { title: 'T', body: '1' }, { title: 'T', body: '2' }, 1); l = D.addVersion(l, { title: 'T', body: '2' }, { title: 'T', body: '1' }, 2); eq(l.map((x) => x.body), ['2']); eq(D.addVersion(l, { title: 'T', body: '1' }, { title: 'T', body: '1' }, 3), l); });
t(`keeps ${D.KEEP}`, () => { let l = []; for (let i = 0; i < D.KEEP + 9; i++) l = D.addVersion(l, { title: 'T', body: String(i) }, { title: 'T', body: 'now' + i }, i); eq(l.length, D.KEEP); eq(l[0].body, String(D.KEEP + 8)); });
t('Replace keeps the text it replaces, and twice adds nothing', () => { const here = { folders: [{ prompts: [P('mine', { id: 'a' })] }] }, got = { folders: [{ prompts: [P('file', { id: 'a' })] }], versions: {} }, one = D.mergeVersions(got, here, {}, 9); eq(one.a[0].body, 'mine'); eq(D.mergeVersions(got, got, one, 10), one); });
t('one bad entry cannot stop the library', () => eq(D.cleanLibrary({ folders: [null, { id: 'f', name: 'F', prompts: [null, { body: 3 }, P('ok')] }] }).folders[0].prompts.length, 1));

// ---- finding
t('search survives symbols and finds by folder and text', () => { const l = L('alpha [x] (y'); eq(D.search(l, '[x] (').length, 1); eq(D.search(l, 'f alpha').length, 1); eq(D.search(l, 'zzz').length, 0); eq(D.search(l, '   ').length, 1); });
t('a changed or dropped blank is reported', () => { eq(D.lostCodes('{{A}} {{T: a | b}} {{#x}}', '{{a}} {{T}}'), ['{{T: a | b}}', '{{#x}}']); eq(D.lostCodes('{{A = 1}}', '{{A = 1}} {{B}}'), []); });

// ---------- profiles ----------
const BETH = { id: 'w', kinds: ['persona'], name: 'Busy Beth', who: 'A homeowner', role: 'Write to her', more: [{ id: 'm', title: 'Budget', text: 'Tight' }, { id: 'n', title: 'Empty', text: ' ' }] };
t('a persona becomes Markdown, with its own sections and without empty ones', () => eq(D.markdown(BETH), '# Persona: Busy Beth\n\n## Who they are\nA homeowner\n\n## How to use this persona\nWrite to her\n\n## Budget\nTight'));
t('attached profiles go in front, each once, after the picked one', () => { const s = D.finished(D.assemble(P('Do it.'), {}, B, [BETH, B, BETH])); eq(s.split('<profile>').length, 3); yes(s.indexOf('Ridgeline') < s.indexOf('Busy Beth')); yes(s.endsWith('\n\nDo it.')); });
t('an attached profile goes along when the picked one is switched off', () => { const s = D.finished(D.assemble(P('Do it.', { business: false }), {}, B, [BETH])); yes(s.includes('Busy Beth') && !s.includes('Ridgeline')); });
t('with {{Voice}} in the text, the picked profile is there once and an attached one in front', () => { const p = P('A {{Voice}} B'), s = D.finished(D.assemble(p, values(p.body, {}, B), B, [B, BETH])); eq(s.split('<profile>').length, 3); yes(s.indexOf('Busy Beth') < s.indexOf('Ridgeline')); });
t('[P1] a finished prompt taken back loses its profiles and nothing else', () => { for (const also of [[], [BETH]]) eq(D.withoutBusiness(D.finished(D.assemble(P('Do it.'), {}, B, also))), 'Do it.'); eq(D.withoutBusiness('<business>\nBusiness name: A\n</business>\n\nDo it.'), 'Do it.'); const mine = '<profile>\n# My own notes\nkeep\n</profile>\nDo it.'; eq(D.withoutBusiness(mine), mine); });
t('[P0] kinds, own sections and what is attached come back from a backup', () => { const g = D.readBackup(JSON.parse(JSON.stringify(D.makeBackup({ version: 2, openKey: null, folders: [{ id: 'f', name: 'F', prompts: [P('x', { attach: ['w'] })] }] }, [B, BETH], {}))), uid); eq(g.folders[0].prompts[0].attach, ['w']); eq(g.voices[1].kinds, ['persona']); eq(g.voices[1].more, BETH.more); eq(g.voices[0].kinds, undefined); });
t('[P0] a profile from before there were kinds opens with everything in it', () => { const f = D.formOf(B, uid); eq(f.kinds, ['business', 'voice']); eq(f.more, []); for (const k of Object.keys(B)) if (k !== 'id') eq(f[k], B[k]); });
const REVIEWS = { id: 'c', kinds: ['custom'], name: 'Review replies', more: [{ id: 'm', title: 'Rules', text: 'Never argue' }, { id: 'n', title: '', text: 'Sign as the team' }] };
t('a custom profile stands alone, and one without a kind we know is still a business with its brand voice', () => { eq(D.kindsOf(REVIEWS), ['custom']); eq(D.kindName(REVIEWS), 'Custom'); eq(D.kindsOf({ kinds: ['custom', 'persona'] }), ['persona']); for (const kinds of [undefined, [], ['alien'], 'custom']) eq(D.kindsOf({ kinds }), ['business', 'voice']); });
t('a custom profile becomes Markdown with its sections, under a heading that says no more than its name', () => { eq(D.markdown(REVIEWS), '# Profile: Review replies\n\n## Rules\nNever argue\n\n## Notes\nSign as the team'); eq(D.markdown({ ...REVIEWS, more: [] }), '# Profile: Review replies'); });
t('[P1] a custom profile is no business, so its name never fills in {{Business name}}', () => {
  const p = P('For {{Business name}}'), [name] = V.list(p.body), was = { ...B, kinds: ['custom'] };
  eq(D.valueFrom(name, REVIEWS), null); eq(D.valueFrom(name, was), null);
  eq(done(p, { 'business name': 'Ridgeline' }, REVIEWS), D.finished(D.assemble(P('For Ridgeline'), {}, REVIEWS))); yes(done(p, {}, REVIEWS).endsWith('For [Business name]'));
  for (const kinds of [undefined, ['business'], ['persona'], ['voice'], ['business', 'persona', 'voice'], ['custom', 'persona']]) eq(D.valueFrom(name, { ...B, kinds }), B.name);
  yes(done(P('{{Website}}, {{Your name}}, {{My name}}'), {}, was).endsWith('ridge.com, Ana, Ana')); eq(done(P('{{Voice}}'), {}, was), D.voiceText(was));
});
t('[P0] text typed in a box stays in a profile that became custom', () => yes(D.markdown({ ...B, kinds: ['custom'] }).includes(B.why)));
t('[P1] a finished prompt taken back loses a custom profile too, picked or attached', () => { eq(D.withoutBusiness(D.finished(D.assemble(P('Do it.'), {}, REVIEWS, []))), 'Do it.'); eq(D.withoutBusiness(D.finished(D.assemble(P('Do it.'), {}, B, [REVIEWS, BETH]))), 'Do it.'); });
t('[P0] a custom profile comes back whole from a backup, and next to the profiles that are here', () => {
  const file = JSON.parse(JSON.stringify(D.makeBackup({ version: 2, openKey: null, folders: [{ id: 'f', name: 'F', prompts: [P('x', { attach: ['c'] })] }] }, [B, REVIEWS], {}))), g = D.readBackup(file, uid);
  eq(g.voices[1].kinds, ['custom']); eq(g.voices[1].more, REVIEWS.more); eq(g.folders[0].prompts[0].attach, ['c']); eq(D.formOf(g.voices[1], uid).more, REVIEWS.more);
  const { items } = D.addBackup(g, { library: L('mine'), voices: [B], voiceId: B.id }, uid); eq(items.voices.map((v) => v.name), [B.name, 'Review replies']); eq(items.voiceId, B.id);
});
t('who signs and the writing samples are not in what Claude hears about a profile', () => { const a = D.aboutBusiness({ ...B, samples: 'Hi there', more: BETH.more }); yes(!('signer' in a) && !('samples' in a)); eq(a.more, [{ title: 'Budget', text: 'Tight' }]); });

// ---------- what Claude is told, and what may come back ----------
const Prompter = require(path.join(dir, 'prompter.js')), person = (text) => ({ from: 'person', text });
t('the boxes Claude can fill in are the boxes a profile has', () => eq([...Prompter.BOXES].sort(), D.VOICE_FIELDS.map(([k]) => k).sort()));
t('each way of building a profile has its own instructions, and an unknown one is a plain chat', () => { const of = (how) => Prompter.build(Prompter.readJob({ mode: 'business', how, form: {}, talk: [person('hi')] })).system; eq(new Set(['chat', 'interview', 'grill'].map(of)).size, 3); eq(of('toString'), of('chat')); });
t('a long interview is sent whole, and the newest part when it is too long', () => { const job = (talk) => Prompter.readJob({ mode: 'business', form: {}, talk }); eq(job(Array.from({ length: 90 }, (_, i) => person(`a${i}`))).talk.length, 90); const long = job(Array.from({ length: 10 }, (_, i) => person(`${i}`.repeat(20000)))).talk; yes(long.length < 10 && long.at(-1).text[0] === '9'); });
const reads = (boxes, said = 'x', form = {}) => Prompter.readAnswer(JSON.stringify({ reply: 'ok', boxes, kinds: ['persona', 'alien'], suggest: 'Yes', finished: true }), Prompter.readJob({ mode: 'business', form, talk: [person(said)] }));
t('own sections, kinds, the suggestion and the end of an interview are read', () => { const a = reads([{ box: 'other', title: '## Prices ', text: 'From $95', replace: false, from: '' }, { box: 'other', title: '', text: 'lost', replace: false, from: '' }]); eq(a.boxes.map((b) => [b.box, b.title, b.text]), [['other', 'Prices', 'From $95']]); eq([a.kinds, a.suggest, a.finished], [['persona'], 'Yes', true]); });
t('[P1] writing samples may be replaced or emptied, never invented', () => { const s = (text, replace = true) => reads([{ box: 'samples', title: '', text, replace, from: '' }], 'Use this: Hello Dana.', { samples: 'Old words.' }).boxes.map((b) => b.text); eq(s('Hello Dana.'), ['Hello Dana.']); eq(s('Old words.\n\nHello Dana.'), ['Old words.\n\nHello Dana.']); eq(s(''), ['']); eq(s('Made up.'), []); });
t('[P0] a profile box or section of up to 6,000 characters comes back whole, and a longer one is left out and named, never cut', () => {
  const other = { box: 'other', title: 'Prices' }, of = (x, length) => reads([{ title: '', replace: true, from: '', ...x, text: 'p'.repeat(length) }, { box: 'tone', title: '', text: 'Plain', replace: false, from: '' }]).boxes.map((b) => [b.box, b.title, b.text.length, b.long]);
  for (const x of [{ box: 'facts' }, other, { box: 'facts', replace: false }]) { eq(of(x, 6000), [[x.box, x.title ?? '', 6000, undefined], ['tone', '', 5, undefined]]); eq(of(x, 6001), [[x.box, x.title ?? '', 0, 6000], ['tone', '', 5, undefined]]); }
  const only = Prompter.readAnswer(JSON.stringify({ reply: '', boxes: [{ box: 'facts', text: 'p'.repeat(6001), replace: true }] }), Prompter.readJob({ mode: 'business', form: {}, talk: [person('x')] })); eq(only?.boxes.map((b) => b.box), ['facts']);
});
t('[P0] writing samples of up to 20,000 characters come back whole, and longer ones are left out and named, never cut', () => { const of = (length) => reads([{ box: 'samples', title: '', text: 'w'.repeat(length), replace: true, from: '' }], 'x', { samples: 'w'.repeat(length) }).boxes.map((b) => [b.text.length, b.long]); eq(of(20000), [[20000, undefined]]); eq(of(20001), [[0, 20000]]); });
t('[P0] the heading of a section comes back with as many characters as were sent', () => {
  const back = (titles, more = []) => reads(titles.map((title) => ({ box: 'other', title, text: 'x', replace: true, from: '' })), 'x', { more }).boxes.map((b) => b.title), sent = (title) => Prompter.readJob({ mode: 'business', form: { more: [{ title, text: 'x' }] }, talk: [person('x')] }).form.more[0].title;
  const price = 'What to say when a customer complains about the price of a job', spaced = `${'p'.repeat(99)} and more`;
  for (const title of ['Prices', price, 'p'.repeat(100), 'p'.repeat(140), spaced]) { eq(back([sent(title)]), [sent(title)]); eq(back([`## ${sent(title)}`]), [sent(title)]); eq(back([title]), [sent(title)], 'also when Claude writes more of it'); }
  eq(back([price, price.toUpperCase(), `${price.slice(0, 60)}ar`]), [price, `${price.slice(0, 60)}ar`], 'the same one twice counts once, and one that only begins the same is another');
});
t('what fits in a profile box goes along whole when Claude works on a prompt', () => { const of = (length) => { const text = 'p'.repeat(length), [p] = Prompter.readJob({ mode: 'create', text: 'x', profiles: [{ kinds: ['business'], facts: text, signer: 'Ana', samples: 'Hi', more: [{ title: 'Prices', text }] }] }).profiles; eq(Object.keys(p), ['kinds', 'facts', 'more']); return [p.facts.length, p.more[0].text.length]; }; eq(of(6000), [6000, 6000]); eq(of(6001), [6000, 6000]); });

const custom = (answer, form = { kinds: ['custom'] }) => Prompter.readAnswer(JSON.stringify({ reply: 'ok', boxes: [], business_name: 'Other Plumbing', business_site: 'other.com', ...answer }), Prompter.readJob({ mode: 'business', form, talk: [person('x')] }));
t('custom never comes in or goes out beside another kind', () => { eq(custom({ kinds: ['custom', 'business'] }).kinds, ['business']); eq(custom({ kinds: ['custom'] }).kinds, ['custom']); eq(Prompter.readJob({ mode: 'business', form: { kinds: ['custom', 'voice'] }, talk: [person('x')] }).form.kinds, ['voice']); eq(Prompter.readJob({ mode: 'create', text: 'x', profiles: [D.aboutBusiness({ ...REVIEWS, signer: 'Ana' })] }).profiles, [{ kinds: ['custom'], name: 'Review replies', more: [{ title: 'Rules', text: 'Never argue' }, { title: 'Notes', text: 'Sign as the team' }] }]); });
t('a custom profile is never taken for the wrong business', () => { for (const kinds of [['custom'], []]) { const a = custom({ kinds }); eq([a.name, a.site], ['', '']); } eq(custom({ kinds: ['business'] }).name, 'Other Plumbing'); });
t('only a custom profile gets the instructions for one, in all three ways', () => { const of = (kinds, how) => Prompter.build(Prompter.readJob({ mode: 'business', how, form: { kinds }, talk: [person('x')] })).system.includes('This is a custom profile.'); for (const how of ['chat', 'interview', 'grill']) { yes(of(['custom'], how)); for (const kinds of [['business', 'voice'], ['persona'], []]) yes(!of(kinds, how)); } });

// The same three ways for a prompt.
const chatJob = (more = {}) => Prompter.readJob({ mode: 'chat', text: 'Hi {{Name}}.', title: 'Hello', talk: [person('y')], ...more }), tells = (more) => Prompter.build(chatJob(more));
t('Just chat about a prompt sends what it always did, whatever else is in the request', () => { const plain = tells(); for (const more of [{ how: 'chat' }, { how: 'toString' }, { fresh: true, kind: 'design' }]) eq(tells(more), plain); eq(Object.keys(JSON.parse(plain.input)), ['title', 'prompt', 'talk']); eq(Object.keys(plain.schema.properties), ['reply', 'changed', 'title', 'prompt']); eq(chatJob({ text: '', fresh: true }), null); });
t('each way of working on a prompt has its own instructions, for a new and a saved one', () => { const all = ['chat', 'interview', 'grill'].flatMap((how) => [true, false].map((fresh) => tells({ how, fresh }).system)); eq(new Set(all).size, 5); for (const s of Object.values(Prompter.PROMPT_HOW)) yes(!/[\u2013\u2014]|\bblanks?\b|folder/i.test(s)); });
t('only an interview can begin without a prompt, and it gets the rules of the picked type', () => { eq(chatJob({ how: 'grill', text: '' }), null); eq(chatJob({ how: 'grill', text: '', fresh: true, talk: [{ from: 'you', text: 'x' }] }), null); const of = (kind) => tells({ how: 'grill', text: '', fresh: true, kind }); for (const k of Object.keys(Prompter.TYPES).filter((k) => k !== 'auto')) yes(of(k).system.includes(Prompter.TYPES[k])); eq(of('toString').system, of('auto').system); yes(!tells({ how: 'grill', kind: 'design' }).system.includes(Prompter.TYPES.design)); });
t('an interview never sends folders, and never asks for one back', () => { for (const how of ['interview', 'grill']) for (const fresh of [true, false]) { const job = chatJob({ how, fresh, folders: ['Mail'] }), b = Prompter.build(job); yes(!('folders' in job) && !('folders' in JSON.parse(b.input)) && !('folder' in b.schema.properties)); yes(!('web' in b) || !b.web); } });
t('a long interview about a prompt is sent whole, and the newest part when it is too long', () => { const job = (talk) => chatJob({ how: 'grill', talk }); eq(job(Array.from({ length: 90 }, (_, i) => person(`a${i}`))).talk.length, 90); const long = job(Array.from({ length: 10 }, (_, i) => person(`${i}`.repeat(20000)))).talk; yes(long.length < 10 && long.at(-1).text[0] === '9'); });
t('an interview answer is a question, a change or both, and a finished one suggests nothing', () => { const of = (a, more = {}) => Prompter.readAnswer(JSON.stringify({ reply: 'Who reads it?', suggest: 'Leads', finished: false, changed: false, title: '', business: true, prompt: '', ...a }), chatJob({ how: 'grill', fresh: true, ...more })); eq([of({}).prompt, of({}).suggest, of({}).finished], [null, 'Leads', false]); eq([of({ changed: true, prompt: 'Hi.' }).prompt, of({ business: false }).business], ['Hi.', false]); eq([of({ finished: true }).suggest, of({ finished: true }).finished], ['', true]); yes(!('business' in of({}, { fresh: false }))); });

// ---------- the backup file that updates by itself ----------
const noon = new Date(2026, 11, 20, 12).getTime(), DAY = 86400000, like = require('assert').match;
const stored = (...titles) => ({ library: { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'Work', prompts: titles.map((t) => ({ id: t, title: t, body: `${t} text`, key: null })) }] }, voices: [] });
const inside = (x) => x.folders.flatMap((f) => f.prompts.map((p) => p.title)).join();

t('a backup holds the library, profiles and earlier versions, and nothing else', () => {
  const file = D.backupOf({ ...stored('a'), 'versions:a': [{ at: 1, title: 'a', body: 'old' }], 'versions:gone': [{ at: 1, title: 'x', body: 'x' }], 'draft:a': { body: 'half' }, theme: 'dark', welcome: true, agreed: 9, backup: { on: true } }, noon);
  eq(Object.keys(file).sort(), ['app', 'folders', 'openKey', 'saved', 'version', 'versions', 'voices']); eq(Object.keys(file.versions), ['a']); eq(file.saved, noon);
});
t('older copies: one from each earlier day, five at most', () => {
  let file = D.backupOf(stored('a'), noon);
  for (let i = 1; i <= 8; i++) for (const part of ['x', 'y']) file = D.nextBackup(file, D.backupOf(stored('a', `${part}${i}`), noon + i * DAY + (part === 'y' ? 1000 : 0)), true).file;
  // A day's last state is kept when the next day starts, and its first ones when something was lost. Twins from one day go first.
  eq(inside(file), 'a,y8'); eq(file.older.length, 5); eq(new Set(file.older.map((x) => new Date(x.saved).toDateString())).size, 5); yes(file.older.every((x) => !x.older), 'copies have no copies in them');
});
t('something deleted minutes after it was made is still in an older copy, and a second deletion that day does not push it out', () => {
  const one = D.nextBackup(D.backupOf(stored('a', 'b', 'c'), noon), D.backupOf(stored('a', 'b'), noon + 1000), true).file; eq(one.older.map(inside), ['a,b,c']);
  const two = D.nextBackup(one, D.backupOf(stored('a'), noon + 2000), true).file; eq(two.older.map(inside), ['a,b,c']);
  yes(D.nextBackup(two, D.backupOf(stored('a'), noon + DAY), true).same, 'the same library on another day is not a change');
  eq(D.nextBackup(D.backupOf(stored('a'), noon), D.backupOf(stored('a', 'b'), noon + 1000), false).file.older.map(inside), ['a'], "a file someone else wrote is kept as it was");
});
t('the copies in a file: newest first, damaged ones left out, and files from before have one', () => {
  const file = { ...D.backupOf(stored('b'), noon + DAY), older: [null, { folders: 5 }, D.backupOf(stored('a'), noon)] }, found = D.copies(file, 7, uid, 'Alt+KeyQ');
  eq(found.map((x) => [x.at, inside(x.got)]), [[noon + DAY, 'b'], [noon, 'a']]);
  const old = D.copies(require('../fixtures/backup-1.7.1.json'), 7, uid, 'Alt+KeyQ'); eq([old.length, old[0].at], [1, 7]); eq(D.copies('no', 7, uid, null), []);
});
t('the day of a copy is said the way people say it', () => {
  like(D.when(noon, noon + 1000), /^today at /); like(D.when(noon, noon + DAY), /^yesterday at /); like(D.when(noon, noon + 5 * DAY), /^December 20 at /); like(D.when(noon, noon + 400 * DAY), /^December 20, 2026 at /);
});
t('right before everything is replaced, the library as it is goes in as an older copy, also when nothing changed', () => {
  const now = D.backupOf(stored('a', 'b'), noon), { file, same } = D.nextBackup(now, D.backupOf(stored('a', 'b'), noon + 1000), true, true); yes(!same); eq(file.older.map(inside), ['a,b']);
  eq(D.nextBackup(file, D.backupOf(stored('z'), noon + 2000), true).file.older.map(inside), ['a,b']);
});
