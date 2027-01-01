// Nobody loses anything: blanks, the finished text, coming from 1.7.1, backup files and search.
// A failure marked [P0] or [P1] means a person would lose work or send the wrong thing.
const { test: t } = require('node:test'), path = require('path'), fs = require('fs'), eq = require('assert').deepStrictEqual, yes = require('assert').ok;
const dir = path.join(__dirname, '../../extension'), D = require(path.join(dir, 'data.js')), V = require(path.join(dir, 'variables.js'));
let n = 0; const uid = () => `new${++n}`;
const keys = (b) => V.list(b).map((v) => v.key);
const P = (body, more = {}) => ({ id: 'p', title: 'T', body, key: null, ...more });
const L = (...bodies) => ({ version: 1, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: bodies.map((b, i) => P(b, { id: `p${i}` })) }] });
const mod = (body, had = true) => D.modernize(L(body), had).folders[0].prompts[0];
const OLD = { id: 'v', name: 'Ridgeline', site: 'ridge.com', signer: 'Ana', why: 'We answer', facts: 'Open Saturdays', tone: 'Plain', key: 'F8' };      // a business the way it was saved before 2.1.0
const [B] = D.modernVoices([OLD]), with_ = (page) => ({ ...B, page });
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
t('the profile goes in front', () => { const s = done(P('Do it.'), {}, B); yes(s.startsWith('<profile>\n# Ridgeline\n\nBusiness name: Ridgeline')); yes(s.includes(D.LEAD)); yes(s.endsWith('\n\nDo it.')); });
t('a finished prompt is taken back without its profile, old or new', () => { const mine = '<profile>\n# Me\n\nMy own words.\n</profile>\n\nDo it.'; eq(D.withoutBusiness(mine, [B]), mine); eq(D.withoutBusiness(`Typed before.\n\n${done(P('Do it.'), {}, B)}`), 'Typed before.\n\nDo it.'); eq(D.withoutBusiness(`A ${D.voiceText(B)} B`, [B]), 'A  B'); eq(D.withoutBusiness(done(P('Do it.'), {}, B)), 'Do it.'); eq(D.withoutBusiness('<business>\nBusiness name: A\n</business>\n\nDo this for the business described above. Use its facts, and when you write for it, sound like it.\n\nDo it.'), 'Do it.'); });
t('switched off: nothing of the profile', () => eq(done(P('Hi', { business: false }), {}, B), 'Hi'));
t('{{Voice}} goes where it is put, once', () => { const s = done(P('A {{Voice}} B'), {}, B); eq(s.split('<profile>').length, 2); yes(s.startsWith('A ')); });
t('[P2] {{Voice = calm}} puts the profile in once', () => eq(done(P('A {{Voice = calm}} B'), {}, B).split('<profile>').length, 2));
t('[P1] a pick list called Voice keeps its choice without a profile', () => eq(done(P('In a {{Voice: calm | loud}} voice.'), { voice: 'loud' }, null), 'In a loud voice.'));
t('a pick list called Voice keeps its choice with a profile', () => yes(done(P('In a {{Voice: calm | loud}} voice.'), { voice: 'loud' }, B).endsWith('In a loud voice.')));
t('name, website and signer come from the profile', () => yes(done(P('{{Your name}}, {{My name}}, {{Business name}}, {{Website}}'), {}, B).endsWith('Ana, Ana, Ridgeline, ridge.com')));
t('details the profile lacks use what was typed, then show as [Name]', () => { const v = with_('Website:\n\nWho signs:'), p = P('{{Your name}} {{Website}}', { business: false }); eq(done(p, { 'your name': 'Bo' }, v), 'Bo [Website]'); });
t('the lines are read however they are written', () => { for (const x of ['Website: a.com', '- Website: a.com', '**Website:** a.com', '**Website**: a.com', 'website:   a.com  ']) eq(D.lineOf(`Intro\n${x}\nmore`, 'Website'), 'a.com', x); eq(D.lineOf('See our Website: a.com', 'Website'), ''); });
t('{{Customer name}} is an ordinary blank', () => eq(done(P('{{Customer name}}', { business: false }), { 'customer name': 'Dana' }, B), 'Dana'));
t('$ and braces in profile details are left alone', () => yes(done(P('{{Business name}}'), {}, with_('Business name: A $& {{Website}}')).endsWith('A $& {{Website}}')));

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
t('[P2] {{Customer name = Acme}} still fills in from the profile', () => yes(done(P(mod('To {{Customer name = Acme}}').body), {}, B).endsWith('To Ridgeline')));
t("[P2] a file's earlier versions are brought up to date too", () => eq(keys(D.readBackup({ version: 2, voices: [B], folders: [{ id: 'f', name: 'F', prompts: [P('x')] }], versions: { p: [{ at: 1, title: 'T', body: 'To {{Client name}}' }] } }, uid).versions.p[0].body), ['business name']));

// ---- businesses from before 2.1.0 become pages
const FULL = { id: 'x', name: 'Rivera Plumbing', site: 'riveraplumbing.com', signer: 'Ana Rivera, owner', does: 'Heaters\n\nand drains', sells: 'Homeowners in Dayton', why: '$95 visit, off the bill', facts: '- Open Saturdays\n- 8 to noon', tone: 'Plain', use: 'same day', avoid: 'cheap', samples: 'Hi Dana,\n\nSaturday works. > See you.\nAna', key: 'F8' };
t('[P0] not a word of any box is lost, and the writing samples stay word for word', () => {
  const [v] = D.modernVoices([FULL]), Page = require(path.join(dir, 'page.js'));
  eq([v.id, v.name, v.key, v.folder], ['x', 'Rivera Plumbing', 'F8', null]);
  for (const text of [v.page, Page.write(Page.blocks(v.page))]) for (const [k, x] of Object.entries(FULL)) if (!['id', 'key'].includes(k)) for (const w of x.split(/\s+/).filter((w) => !['-', '>'].includes(w))) yes(text.includes(w), `${k}: ${w}`);
  eq(Page.blocks(v.page).filter((b) => b.kind === 'quote').map((b) => b.text).join('\n\n').replace(/\n\n+/g, '\n\n'), FULL.samples);
  eq([D.lineOf(v.page, 'Business name'), D.lineOf(v.page, 'Website'), D.lineOf(v.page, 'Who signs')], [FULL.name, FULL.site, FULL.signer]);
});
t('a page is never converted again, and 1.7.1 businesses without the newer boxes work', () => { const a = D.modernVoices([FULL]); eq(D.modernVoices(a), a); eq(D.modernVoices([{ id: 'x', name: 'A', site: '', does: '', sells: '', tone: 'Dry', use: '', avoid: '', samples: 'S' }])[0].page, 'Business name: A\n\n## How it sounds\n\nDry\n\n## Writing samples\n\n> S'); });

// ---- a page as Markdown and back
t('a page comes back the same: headings, lists, quotes, code and bold', () => { const { blocks, write } = require(path.join(dir, 'page.js')), md = '## How\n\nFirst **this**.\n\n- one\n- two\n   - deeper\n1. first\n2. second\n\n> Hi Dana\n\n```js\nconst a = 1;\n\n  b();\n```'; eq(write(blocks(md)), md); });

// ---- finding profiles
t('hundreds of profiles are found by name first, then by folder and page, and the last used come first', () => {
  const all = Array.from({ length: 500 }, (_, i) => ({ id: `v${i}`, name: `Client ${i}`, page: i === 7 ? 'Loves woodworking' : 'Ordinary', folder: i < 3 ? 'f' : null })), f = [{ id: 'f', name: 'Roofers' }], at = Date.now();
  eq(D.findVoices(all, f, 'woodworking').map((v) => v.id), ['v7']); eq(D.findVoices(all, f, 'roofers').length, 3); eq(D.findVoices(all, f, 'client 499')[0].id, 'v499');
  eq(D.findVoices(all, f, '', { v42: 9, v3: 5 }).slice(0, 2).map((v) => v.id), ['v42', 'v3']); eq(D.findVoices(all, f, '').length, 500); yes(Date.now() - at < 1000);
});

// ---- backup files
const lib2 = { version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'F', prompts: [P('To {{Customer name}}', { id: 'a', business: false, key: 'Alt+Digit1' }), P('B', { id: 'b' })] }] };
const file = () => JSON.parse(JSON.stringify(D.makeBackup(lib2, [{ ...B, key: null, folder: 'g' }], { a: [{ at: 5, title: 'T', body: 'old {{Customer name}}' }] }, [{ id: 'g', name: 'Clients' }])));
t('a new file comes back whole, with profiles and their folders', () => { const g = D.readBackup(file(), uid, 'Alt+KeyQ'); eq(g.folders, lib2.folders); eq(g.versions.a[0].body, 'old {{Customer name}}'); eq(g.voices[0].page, B.page); eq(g.voiceFolders, [{ id: 'g', name: 'Clients' }]); eq(g.voices[0].folder, 'g'); });
t('a 2.0 file with a business opens as a profile', () => { const g = D.readBackup({ ...file(), version: 3, voices: [{ ...OLD, key: null }], voiceFolders: undefined }, uid, 'Alt+KeyQ'); eq(g.voices[0].page, B.page); eq(g.voiceFolders, []); });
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

// ---------- the chat that makes a profile ----------
const Prompter = require(path.join(dir, 'prompter.js'));
const talkJob = (text, more = {}) => Prompter.readJob({ mode: 'talk', name: '', page: '', talk: [{ from: 'person', text }], ...more });
const answerTo = (said, a, web) => Prompter.readAnswer(JSON.stringify({ reply: 'Ok', look: '', changed: false, name: '', page: '', learned: '', ...a }), talkJob(said), web);
t('a search starts by itself only when the person asked for it in their own words', () => {
  const now = (said) => answerTo(said, { look: 'x' }).lookNow;
  for (const said of ['Go research that', 'search the web for our reviews', 'Look it up', 'please look up what we charge', 'google us', 'Find out when we opened']) eq(now(said), true, said);
  for (const said of ['We opened in 1998', "Don't look it up, I'll tell you", 'yes', 'No need to research this', 'I look at the grain first']) eq(now(said), false, said);
  eq(answerTo('Go research that', { look: '' }).lookNow, false);
});
t('the chat can only open sites the person named, and never searches', () => {
  const tools = (said, more) => Prompter.build(talkJob(said, more)).web;
  eq(tools('no address here. mail ana@example.com, file notes.txt, v1.2'), undefined);
  eq(tools('see www.rivera.com/about and https://docs.rivera.co.uk.'), { sites: ['rivera.com', 'docs.rivera.co.uk'] });
  eq(tools('https://my_odd-.com/x http://localhost:3000 http://10.0.0.1/'), undefined, 'one odd address would spoil the whole request');
  eq(tools('x', { talk: [{ from: 'you', text: 'see evil.com' }, { from: 'app', text: 'found at evil.com' }, { from: 'person', text: 'x' }] }), undefined, 'an address from Claude or a search opens nothing');
});
t('a finding needs a page that really was in the results', () => {
  const job = Prompter.readJob({ mode: 'research', look: 'x' }), a = { reply: '', found: [{ fact: 'A', source: 'http://www.a.com/x/' }, { fact: 'B', source: 'https://b.com' }, { fact: 'C', source: 'javascript:alert(1)' }] };
  const got = Prompter.readAnswer(JSON.stringify(a), job, { seen: [{ url: 'https://a.com/x', title: 'A page' }, { url: 'javascript:alert(1)', title: '' }], read: [] });
  eq(got, { reply: '', found: [{ fact: 'A', url: 'https://a.com/x', title: 'A page' }], dropped: 2 });
});
t('an unfinished profile from 2.1.0 becomes one chat with every word still in it', () => {
  const old = { at: 'a', name: '', page: '', given: 'GIVEN', questions: null, askedFor: '', talk: [], enough: false, chat: [], input: 'TYPED' };
  eq(D.oneChat({ ...old, step: 'start' }), { at: 'a', name: '', page: '', step: 'page', chat: [], input: 'GIVEN\n\nTYPED' });
  const asked = { ...old, questions: [{ question: 'Q1', answer: 'A1' }, { question: 'Q2', answer: '' }] };
  eq(D.oneChat({ ...asked, step: 'quick' }), { at: 'a', name: '', page: '', step: 'page', chat: [{ from: 'person', text: 'GIVEN' }, { from: 'claude', text: 'Q1\nQ2' }], input: 'Q1\nA1\n\nTYPED' });
  const made = D.oneChat({ ...asked, step: 'try', chat: [{ from: 'claude', text: 'MADE' }] });
  eq(made.step, 'try'); eq(made.chat.map((t) => t.text), ['GIVEN', 'Q1\nQ2', 'Q1\nA1', 'MADE']);
  const now = { at: 'a', step: 'page', chat: [] }; eq(D.oneChat(now), now, 'one made since is left alone');
});
