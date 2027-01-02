// Voices, earlier versions and backup files. No screens and no storage here, so it is easy to test.
//
// What is stored in this browser (chrome.storage.local):
//   library         { version, openKey, folders: [{ id, name, prompts: [{ id, title, body, key, business, attach }] }] }   business: false when the picked profile is left out of this prompt. attach: ids of other profiles that always go with it
//   voices          [{ id, kinds, name, (the boxes in VOICE_FIELDS), more: [{ id, title, text }], key }]   called a profile on screen. `more` holds the sections that are only in this one
//   voiceId         the voice picked last
//   versions:<id>   [{ at, title, body }] earlier versions of one prompt, newest first
//   savedBy         which tab saved last, so a tab can ignore its own saves coming back
//   widget          where the bar above Claude's message box was moved to: { x, y, below }, counted from that box. Never in a backup
//   panel           where the library was dragged to: { x, y }, counted from the middle of the window. Never in a backup
//   backup          how the automatic backup is doing: { on, at, name, problem }. Nothing at all until the person was asked. Written by background.js, see backup.js
// The API key and the chosen model are NOT here, because the script on claude.ai can read this storage. See keystore.js.
const PLData = (() => {
  const vars = typeof PLVars === 'undefined' ? require('./variables.js') : PLVars;
  const KEEP = 50;                // earlier versions kept per prompt
  // The types of prompt Claude can write: id, name, and when to pick it. What each one changes is in TYPES in prompter.js.
  const PROMPT_TYPES = [
    ['auto', 'Auto', 'Claude picks what fits best'],
    ['writing', 'Writing', 'Emails, posts, proposals and reports'],
    ['research', 'Research', 'Find facts and compare options'],
    ['code', 'Coding', 'Write or fix software, scripts or formulas'],
    ['design', 'Website or design', 'A web page, flyer, slides or graphic'],
    ['job', 'Multi-step job', 'A long or repeating job Claude does itself'],
    ['agent', 'Create an agent', 'A reusable helper, or a team of them'],
  ];
  // A profile can be one of the first three or several at once. A custom one stands alone: it has only a name and sections of its own. One saved before there were kinds is a business with its brand voice.
  const KIND_NAMES = { business: 'Business', persona: 'Persona', voice: 'Brand voice', custom: 'Custom' };
  const OLD_KINDS = ['business', 'voice'];
  // The boxes every profile knows, and the kind each belongs to. Everything else goes in a section of its own.
  const VOICE_FIELDS = [
    ['name', 'Name'], ['site', 'Website', 'business'], ['signer', 'Who signs', 'business'], ['does', 'What the business does', 'business'], ['sells', 'Who it sells to', 'business'],
    ['why', 'Why people pick it', 'business'], ['facts', 'Facts to get right', 'business'],
    ['who', 'Who they are', 'persona'], ['wants', 'What they want', 'persona'], ['worries', 'What worries them', 'persona'], ['talks', 'How they talk', 'persona'], ['role', 'How to use this persona', 'persona'],
    ['tone', 'How it sounds', 'voice'], ['use', 'Words to use', 'voice'], ['avoid', 'Words to avoid', 'voice'], ['samples', 'Writing samples', 'voice'],
  ];
  const kindsOf = (v) => { const some = Object.keys(KIND_NAMES).filter((k) => Array.isArray(v?.kinds) && v.kinds.includes(k)), mixed = some.length > 1 ? some.filter((k) => k !== 'custom') : some; return mixed.length ? mixed : [...OLD_KINDS]; };
  const isCustom = (v) => kindsOf(v)[0] === 'custom';
  const kindName = (v) => { const all = kindsOf(v).map((k, i) => (i ? KIND_NAMES[k].toLowerCase() : KIND_NAMES[k])); return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0]; };
  // The sections a profile has of its own. Anything that isn't one is dropped, so one bad entry can't stop a profile from opening.
  const cleanMore = (list, uid) => (Array.isArray(list) ? list : []).filter((x) => x && (typeof x.title === 'string' || typeof x.text === 'string')).map((x) => ({ id: typeof x.id === 'string' && x.id ? x.id : uid(), title: text(x.title), text: text(x.text) }));
  // A profile as the form holds it: every box there, also in one saved by an older version.
  const formOf = (v, uid) => ({ ...Object.fromEntries(VOICE_FIELDS.map(([k]) => [k, v?.[k] ?? ''])), key: v?.key ?? null, kinds: kindsOf(v), more: cleanMore(v?.more, uid) });

  // The double-brace codes in `before` that are missing from `after`, both variables and other tools' codes.
  // A variable that lost its list or starting value counts too, and so does one that stopped or started filling in from the voice.
  function lostCodes(before, after) {
    const codes = (body) => {
      const own = new Map(), known = new Map(vars.list(body).map((v) => [v.key, v]));
      for (const [, slash, code] of body.matchAll(/(\\?)(\{\{[^{}]+\}\})/g)) {
        const [v] = slash ? [] : vars.list(code);
        if (!v) own.set(`c:${code}`, { shown: slash + code });
        else if (!own.has(v.key) || ((v.options || v.start) && !own.get(v.key).rich)) own.set(v.key, { shown: code, rich: !!(v.options || v.start), rule: JSON.stringify([v.options, v.start]), voice: fromVoice(known.get(v.key)) });
      }
      return own;
    };
    const now = codes(after);
    return [...codes(before)].filter(([k, was]) => { const is = now.get(k); return !is || (was.rich && was.rule !== is.rule) || was.voice !== is.voice; }).map(([, was]) => was.shown);
  }

  // ---------- what changed ----------
  // The longest run of pieces two lists share, as steps: same, gone (only in a) or new (only in b).
  function compare(a, b) {
    let s = 0, e = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    const x = a.slice(s, a.length - e), y = b.slice(s, b.length - e), n = x.length, m = y.length, out = [];
    const put = (kind, text) => { if (text) { const last = out.at(-1); if (last?.kind === kind) last.text += text; else out.push({ kind, text }); } };
    put('same', a.slice(0, s).join(''));
    if (n * m > 4e6) { put('gone', x.join('')); put('new', y.join('')); }      // far too much to compare piece by piece
    else {
      const w = m + 1, t = new Uint16Array((n + 1) * w);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
      let i = 0, j = 0;
      while (i < n || j < m) {
        if (i < n && j < m && x[i] === y[j]) { put('same', x[i]); i++; j++; }
        else if (i < n && (j >= m || t[(i + 1) * w + j] >= t[i * w + j + 1])) put('gone', x[i++]);
        else put('new', y[j++]);
      }
    }
    put('same', a.slice(a.length - e).join(''));
    return out;
  }
  // What changed between two texts: first line by line, then word by word inside the lines that differ.
  function changes(before, after) {
    const lines = (s) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [], words = (s) => s.match(/\{\{[^{}]*\}\}|\s+|[^\s{]+|\{/g) ?? [];
    const out = [], steps = compare(lines(before), lines(after));
    for (let i = 0; i < steps.length; i++) {
      const one = steps[i], two = steps[i + 1];
      if (one.kind === 'same' || !two || two.kind === 'same') { out.push(one); continue; }
      i++;
      const gone = one.kind === 'gone' ? one.text : two.text, fresh = one.kind === 'new' ? one.text : two.text, fine = compare(words(gone), words(fresh));
      const kept = fine.filter((p) => p.kind === 'same').reduce((n, p) => n + p.text.trim().length, 0);
      // Two sentences with little in common are easier to read whole than as confetti.
      if (kept * 3 < Math.min(gone.length, fresh.length)) out.push({ kind: 'gone', text: gone }, { kind: 'new', text: fresh }); else out.push(...fine);
    }
    return out;
  }

  // ---------- chat with the library ----------
  // Everything Claude may suggest. Nothing outside this list can happen, and each step is checked here against the real library.
  const ACTIONS = ['make_folder', 'rename_folder', 'move_prompt', 'rename_prompt', 'make_prompt', 'delete_prompt', 'delete_folder'];
  const oneLine = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  // What Claude is told about the library: short names instead of ids, and only the start of each prompt.
  function catalog(lib) {
    const refs = {}, all = lib.folders.flatMap((f) => f.prompts), room = Math.max(60, Math.min(400, Math.floor(60000 / (all.length || 1))));
    let n = 0;
    const folders = lib.folders.map((f, i) => { refs[`F${i + 1}`] = f.id; return { ref: `F${i + 1}`, name: f.name }; });
    const prompts = lib.folders.flatMap((f, i) => f.prompts.map((p) => {
      refs[`P${++n}`] = p.id;
      return { ref: `P${n}`, folder: `F${i + 1}`, title: p.title, starts: withoutBusiness(p.body).slice(0, room), characters: p.body.length, variables: vars.list(p.body).map((v) => v.name).slice(0, 20) };
    }));
    return { refs, folders, prompts };
  }
  // Goes through the suggested steps in a safe order on a copy of the library.
  // Gives back the copy, each step in plain words, and why a step can't be done.
  // Prompts and folders are always called by the names they have now, so no step can disguise another.
  const NAME_MAX = 100;
  function plan(lib, actions, refs, uid) {
    const next = structuredClone(lib), gone = [], renamed = [], same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const steps = actions.map((a) => ({ a, ok: false, say: '', why: '' }));
    const name = (v) => oneLine(v, 400), badName = (v) => (!v ? 'It has no name.' : v.length > NAME_MAX ? `That name is too long. Keep it under ${NAME_MAX} characters.` : '');
    const folderBy = (v) => next.folders.find((f) => f.id === refs[v]) ?? next.folders.find((f) => same(f.name, name(v)));
    const find = (v) => { const id = refs[v], folder = next.folders.find((f) => f.prompts.some((p) => p.id === id)); return folder ? { folder, prompt: folder.prompts.find((p) => p.id === id) } : null; };
    // What everything is called in the library as it is saved.
    const now = new Map(lib.folders.flatMap((f) => [[f.id, `"${f.name}"`], ...f.prompts.map((p) => {
      const twins = f.prompts.filter((x) => same(x.title, p.title));
      return [p.id, `"${p.title}"${twins.length > 1 ? ` (number ${twins.indexOf(p) + 1} of ${twins.length} with that name, it starts "${oneLine(p.body, 40)}")` : ''}`];
    })]));
    const home = new Map(lib.folders.flatMap((f) => f.prompts.map((p) => [p.id, `"${f.name}"`])));
    const called = (x) => now.get(x.id) ?? `"${x.name ?? x.title}"`;
    const doomed = new Set(actions.flatMap((a) => (a.do === 'delete_prompt' ? [refs[a.prompt]] : a.do === 'delete_folder' ? [folderBy(a.folder)?.id] : [])).filter(Boolean));
    const ENDED = 'It would be deleted by another step.', FULL = 'That folder would be deleted by another step.';
    const doers = {
      make_folder(a) {
        const title = name(a.name), bad = badName(title), say = `Make the folder "${title.slice(0, NAME_MAX)}"`;
        if (bad) return [say, bad];
        if (next.folders.some((f) => same(f.name, title))) return [say, 'You already have it.'];
        next.folders.push({ id: uid(), name: title, prompts: [] });
        return [say];
      },
      rename_folder(a) {
        const f = folderBy(a.folder), title = name(a.name), bad = badName(title);
        if (!f) return ['Rename a folder', "That folder isn't there."];
        const say = `Rename the folder ${called(f)} to "${title.slice(0, NAME_MAX)}"`;
        if (doomed.has(f.id)) return [say, ENDED];
        if (bad) return [say, bad];
        if (f.name === title) return [say, 'The name would stay the same.'];
        if (next.folders.some((x) => x !== f && same(x.name, title))) return [say, `You already have a folder called "${title}".`];
        f.name = title;
        return [say];
      },
      rename_prompt(a) {
        const at = find(a.prompt), title = name(a.name), bad = badName(title);
        if (!at) return ['Rename a prompt', "That prompt isn't there."];
        const say = `Rename ${called(at.prompt)} to "${title.slice(0, NAME_MAX)}"`;
        if (doomed.has(at.prompt.id) || doomed.has(at.folder.id)) return [say, ENDED];
        if (bad) return [say, bad];
        if (at.prompt.title === title) return [say, 'The title would stay the same.'];
        renamed.push(at.prompt.id);
        at.prompt.title = title;
        return [say];
      },
      move_prompt(a) {
        const at = find(a.prompt), to = folderBy(a.folder);
        if (!at) return ['Move a prompt', "That prompt isn't there."];
        const say = `Move ${called(at.prompt)} from ${called(at.folder)} to ${to ? called(to) : `"${refs[a.folder] ? 'a folder' : name(a.folder).slice(0, NAME_MAX)}"`}`;
        if (!to) return [say, "That folder isn't there."];
        if (doomed.has(at.prompt.id)) return [say, ENDED];
        if (doomed.has(to.id)) return [say, FULL];
        if (to === at.folder) return [say, "It's already there."];
        at.folder.prompts = at.folder.prompts.filter((p) => p !== at.prompt);
        to.prompts.push(at.prompt);
        return [say];
      },
      make_prompt(a) {
        const to = folderBy(a.folder), body = typeof a.text === 'string' ? a.text.replace(/\r\n?/g, '\n').trim() : '', title = name(a.name) || body.split('\n')[0].slice(0, 60), bad = badName(title);
        const say = `Make the prompt "${(title || 'Untitled').slice(0, NAME_MAX)}" in ${to ? called(to) : `"${name(a.folder).slice(0, NAME_MAX)}"`}${to?.prompts.some((p) => same(p.title, title)) ? ', where you already have one with that name' : ''}`;
        if (!body) return [say, 'It has no text.'];
        if (!to) return [say, "That folder isn't there."];
        if (doomed.has(to.id)) return [say, FULL];
        if (bad) return [say, bad];
        to.prompts.push({ id: uid(), title, body, key: null });
        return [say];
      },
      delete_prompt(a) {
        const at = find(a.prompt);
        if (!at) return ['Delete a prompt', "That prompt isn't there."];
        at.folder.prompts = at.folder.prompts.filter((p) => p !== at.prompt);
        gone.push(at.prompt.id);
        return [`Delete ${called(at.prompt)} from ${home.get(at.prompt.id)}`];
      },
      delete_folder(a) {
        const f = folderBy(a.folder), n = f?.prompts.length;
        if (!f) return ['Delete a folder', "That folder isn't there."];
        next.folders = next.folders.filter((x) => x !== f);
        gone.push(...f.prompts.map((p) => p.id));
        return [`Delete the folder ${called(f)}${n ? ` and the ${n === 1 ? 'prompt' : `${n} prompts`} in it: ${f.prompts.map(called).join(', ')}` : ', which is empty'}`];
      },
    };
    for (const kind of ACTIONS) for (const s of steps) if (s.a.do === kind) { const [say, why = ''] = doers[kind](s.a); Object.assign(s, { say, why, ok: !why, deletes: kind.startsWith('delete') }); }
    return { lib: next, steps, gone, renamed };
  }

  // ---------- whose writing is it ----------
  // 'same', 'maybe' (worth a look) or 'other'. Used to keep one customer's samples out of another's voice.
  const SHARED = /^(facebook|instagram|linkedin|twitter|x|youtube|tiktok|threads|google|yelp|etsy|wix|wixsite|wordpress|squarespace|weebly|blogspot|myshopify|github|medium|substack|godaddysites|linktr)$/;
  function compareBusiness(name1, site1, name2, site2) {
    // The part of an address that belongs to the business: acme for blog.acme.co.uk, and the whole page for facebook.com/acme.
    const owner = (v) => {
      const [host, path = ''] = v.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[?#]/)[0].split(/\/(.*)/), parts = host.split(':')[0].split('.');
      if (parts.length < 2) return '';
      parts.pop();
      if (parts.length > 1 && /^(co|com|org|net|gov|ac|edu)$/.test(parts.at(-1))) parts.pop();
      return SHARED.test(parts.at(-1)) ? `${host}/${path.split('/')[0]}` : parts.at(-1);
    };
    const words = (v) => new Set(v.toLowerCase().replace(/&/g, ' ').replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(the|and|of|ltd|limited|llc|inc|co|corp|company|plc|gmbh)$/.test(w)));
    const a = words(name1), b = words(name2), x = owner(site1), y = owner(site2), sites = x && y ? (x === y ? 'same' : 'other') : null;
    if (!a.size || !b.size) return sites ?? 'same';
    const shared = [...a].filter((w) => b.has(w)).length, names = [...a].join('') === [...b].join('') || (shared === a.size && shared === b.size) ? 'same' : shared === a.size || shared === b.size ? 'maybe' : 'other';
    if (names === 'same') return sites === 'other' ? 'maybe' : 'same';
    if (sites === 'same') return 'maybe';
    return sites === 'other' ? 'other' : names;
  }

  // The profile as Markdown, a heading for each box. Boxes left empty are left out. "Custom" would tell Claude nothing, so the heading doesn't say it.
  function markdown(voice) {
    const parts = VOICE_FIELDS.filter(([k]) => !['name', 'samples'].includes(k) && voice[k]?.trim()).map(([k, label]) => [label, voice[k].trim()]);
    for (const x of voice.more ?? []) if (x.text?.trim()) parts.push([x.title?.trim() || 'Notes', x.text.trim()]);
    if (voice.samples?.trim()) parts.push(['Writing samples', `<writing_samples>\n${voice.samples.trim()}\n</writing_samples>`]);
    return [`# ${isCustom(voice) ? 'Profile' : kindName(voice)}: ${voice.name?.trim() || 'No name yet'}`, ...parts.map(([label, words]) => `## ${label}\n${words}`)].join('\n\n');
  }
  // What goes into the chat, and what {{Voice}} turns into.
  const voiceText = (voice) => `<profile>\n${markdown(voice)}\n</profile>`;

  // What Claude gets to know about a profile when it writes or changes a prompt. Who signs and the writing samples stay here: a prompt can be written without them.
  function aboutBusiness(voice) {
    if (!voice) return null;
    const known = VOICE_FIELDS.filter(([k]) => !['signer', 'samples'].includes(k) && voice[k]?.trim()).map(([k]) => [k, voice[k].trim()]), more = (voice.more ?? []).filter((x) => x.text?.trim()).map((x) => ({ title: x.title?.trim() || 'Notes', text: x.text.trim() }));
    return { kinds: kindsOf(voice), ...Object.fromEntries(known), ...(more.length && { more }) };
  }

  // Variables that fill in from the picked profile.
  // {{Voice: a | b}} is an ordinary pick list. A custom profile is never a business, so its name isn't one either.
  const FROM_VOICE = { voice: voiceText, 'business name': (v) => (isCustom(v) ? null : v.name), website: (v) => v.site, 'your name': (v) => v.signer, 'my name': (v) => v.signer };
  const fromVoice = (v) => !v.options && Object.hasOwn(FROM_VOICE, v.key);
  const valueFrom = (v, voice) => (voice && fromVoice(v) ? FROM_VOICE[v.key](voice) || null : null);
  const needsVoice = (body) => vars.list(body).some((v) => v.key === 'voice' && !v.options);
  const usesVoice = (body) => vars.list(body).some(fromVoice);
  // The picked profile goes in front of every prompt, unless the prompt already says where it goes, or it was switched off for this prompt. The ones attached to the prompt follow it.
  const LEAD = 'Do this for the business described above. Use its facts, and when you write for it, sound like it.';
  const LEAD_MORE = 'Use the profiles above for this. Keep to their facts, write in the brand voice if there is one, and use a persona the way its profile says.';
  // A finished prompt taken back out of the message box: without the profiles that were put in front of it. The first shape is from before they were Markdown.
  const withoutBusiness = (t) => t.replace(/<business>\s*Business name:[\s\S]*?<\/business>\s*/g, '').replace(/<profile>\s*# (?:(?:Business|Persona|Brand voice)[^\n]*|Profile): [\s\S]*?<\/profile>\s*/g, '').replace(LEAD, '').replace(LEAD_MORE, '').trim();
  const addsBusiness = (prompt) => prompt.business !== false && !needsVoice(prompt.body);
  // The profiles that go in front, each once.
  function inFront(prompt, voice, also = []) {
    const here = voice && (addsBusiness(prompt) || needsVoice(prompt.body)) ? voice.id : null;
    return [...(voice && addsBusiness(prompt) ? [voice] : []), ...also.filter((v, i) => v.id !== here && also.findIndex((x) => x.id === v.id) === i)];
  }
  // The finished prompt in pieces, so the screen can show exactly what is inserted. An empty blank stays visible as [Name].
  function assemble(prompt, values, voice, also = []) {
    const out = vars.pieces(prompt.body).map((p) => (p.text != null ? { text: p.text } : p.key === 'voice' && !voice && !values[p.key] ? { key: p.key, name: 'your profile', text: '', blank: true, drop: true } : p.key === 'voice' && voice && values[p.key] === voiceText(voice) ? { business: values[p.key], who: voice.name } : { key: p.key, name: p.name, text: values[p.key] || '', blank: !values[p.key] }));
    const front = inFront(prompt, voice, also), kinds = front.length === 1 ? kindsOf(front[0]) : [], lead = kinds.includes('business') && !kinds.includes('persona') ? LEAD : LEAD_MORE;
    return front.length ? [...front.flatMap((v, i) => [...(i ? [{ text: '\n\n', lead: true }] : []), { business: voiceText(v), who: v.name }]), { text: `\n\n${lead}\n\n`, lead: true }, ...out] : out;
  }
  const finished = (pieces) => pieces.map((p) => p.business ?? (p.drop ? '' : p.blank ? `[${p.name}]` : p.text)).join('');

  // ---------- finding a prompt ----------
  // Every word typed must appear somewhere. Titles count most, then folders, then what the prompt asks for and says.
  const plain = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f'\u2019]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Each prompt is made plain once, not at every key.
  const plains = new WeakMap();
  const plainOf = (p) => { let x = plains.get(p); if (x?.t !== p.title || x?.b !== p.body) { const title = plain(p.title); plains.set(p, x = { t: p.title, b: p.body, title, parts: title.split(' '), body: plain(p.body) }); } return x; };
  // The word without its ending. Never cut so short that it starts other words.
  const stem = (w) => { if (w.length < 5) return w; const short = w.replace(/ies$/, 'y').replace(/(ing|es|ed|s)$/, ''); return short.length > 3 ? short : w.replace(/s$/, ''); };
  function search(lib, query, used = {}) {
    const typed = plain(query).split(' ').filter(Boolean), said = typed.filter((w) => !/^(a|an|the|to|for|of|and|my|me|i|in|on|who|that|with)$/.test(w)), words = (said.length ? said : typed).map((w) => [w, stem(w)]), all = lib.folders.flatMap((folder) => { const place = plain(folder.name); return folder.prompts.map((prompt) => ({ prompt, folder, place })); });
    const last = (x) => used[x.prompt.id] ?? 0, out = ({ prompt, folder }) => ({ prompt, folder });
    if (!words.length) return query.trim() ? [] : all.map((x, i) => [x, i]).sort((a, b) => last(b[0]) - last(a[0]) || a[1] - b[1]).map(([x]) => out(x));
    // One wrong, missing or extra letter still finds it.
    const near = (a, b) => { if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, off = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++off > 1) return false; if (a.length === b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; } else if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; } } return off + (a.length - i) + (b.length - j) <= 1; };
    const points = ({ prompt, place }, loose) => {
      const { title, parts, body } = plainOf(prompt);
      let n = title.startsWith(typed.join(' ')) ? 20 : 0;
      for (const [w, r] of words) { const s = parts.includes(w) ? 12 : parts.some((t) => t.startsWith(w)) ? 10 : parts.some((t) => t.startsWith(r)) ? 8 : title.includes(w) ? 6 : place.includes(r) ? 4 : body.includes(r) ? 1 : loose && parts.some((t) => near(w, t)) ? 3 : 0; if (!s) return 0; n += s; }
      return n;
    };
    const rank = (loose) => all.map((x, i) => [x, points(x, loose), i]).filter(([, n]) => n).sort((a, b) => b[1] - a[1] || last(b[0]) - last(a[0]) || a[2] - b[2]).map(([x]) => out(x));
    const exact = rank(false);
    return exact.length ? exact : rank(true);      // a guess never stands above, or next to, a real match
  }

  // Until 2.0.0, {{Customer name}} and {{Client name}} meant the business itself. They are ordinary blanks now, so older prompts get the new name for it.
  const OLD_EXAMPLE = /^Write a follow-up email to \{\{(Customer|Client) name\}\} about \{\{Topic\}\}\.\n\nTone: \{\{Tone: friendly \| formal \| direct\}\}\nLength: \{\{Length = under 150 words\}\}\n\nEnd with one clear next step for \{\{\1 name\}\}\.$/;
  const EXAMPLE = { title: 'Follow up after a quote', body: "Write a short email to {{Customer's first name}}, who hasn't replied to our quote for {{Job}}.\n\nAsk what's holding up the decision before you mention price. Remind them of one reason people pick us that fits this job.\n\nHow firm to be: {{How firm: gentle | direct | last try}}\n\nKeep it under 120 words, and end with one question they can answer in a line. Sign it from {{Your name}}." };
  const MORE = [
    { title: 'Answer a review', body: 'Write a public reply to this review.\n\n<review>\n{{The review}}\n</review>\n\nWhat really happened: {{What happened = nothing to add}}\n\nThank them by name if they gave one. If they were unhappy, say what we will do about it without making excuses or arguing. Keep it to three or four sentences. Use only facts given here.' },
    { title: 'Post about a job we finished', body: 'Write a short post about a job we just finished: {{The job}}\n\nWhere it will be posted: {{Where: Facebook | Instagram | LinkedIn | Google Business Profile}}\n\nSay what the problem was, what we did, and what is better for the customer now. Show one reason people pick us through what happened on the job instead of claiming it. If a detail would help and is missing, leave it out and tell me afterwards.' },
  ];
  // `had`: whether any business was saved. Without one, {{Customer name}} was always typed in, so it stays an ordinary blank.
  // {{Business name}} was always typed in too, and now fills itself in, so it gets another name. A backslash in front means ordinary text.
  const modernBody = (body, had) => body.replace(/(\\?)\{\{(\s*)(customer|client|business)\s+name(\s*(?:=[^{}]*)?)\}\}/gi, (all, slash, pad, who, rest) => (slash ? all : /^business$/i.test(who) ? `{{Name of business${rest}}}` : had ? `{{Business name${rest}}}` : all));
  function modernize(lib, had) {
    if ((lib.version ?? 1) >= 2) return lib;
    return { ...lib, version: 2, folders: lib.folders.map((f) => ({ ...f, prompts: f.prompts.map((p) => (p.title === 'Example: follow-up email' && OLD_EXAMPLE.test(p.body) ? { ...p, ...EXAMPLE } : { ...p, body: modernBody(p.body, had) })) })) };
  }

  // Drops anything that isn't a real folder or prompt, so one bad entry can't stop the library from opening.
  const cleanLibrary = (lib) => ({ ...lib, folders: lib.folders.filter((f) => Array.isArray(f?.prompts)).map((f) => (f.prompts.every((p) => typeof p?.body === 'string') ? f : { ...f, prompts: f.prompts.filter((p) => typeof p?.body === 'string') })) });

  const same = (a, b) => a.title === b.title && a.body === b.body;
  // Puts `old` on top of the earlier versions. `now` is what replaces it, and is never listed as an earlier version of itself.
  function addVersion(list, old, now, at) {
    if (same(old, now)) return list;
    return [{ at, title: old.title, body: old.body }, ...list.filter((v) => !same(v, old) && !same(v, now))].slice(0, KEEP);
  }

  const text = (v, or = '') => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : or);
  const key = (v) => (typeof v === 'string' && v ? v : null);

  function cleanVersions(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((v) => v && typeof v.body === 'string' && Number.isFinite(v.at))
      .map((v) => ({ at: v.at, title: text(v.title, 'Prompt'), body: v.body })).sort((a, b) => b.at - a.at).slice(0, KEEP);
  }

  function makeBackup(lib, voices, versions) {
    return { app: 'Prompts Handled', version: 3, openKey: lib.openKey, folders: lib.folders, voices, versions };
  }
  // A backup of everything in the storage. Only these fields go in, so an unfinished prompt or the key can't end up in a file.
  function backupOf(all, at) {
    const voices = all.voices ?? [], lib = modernize(cleanLibrary(all.library), voices.length > 0), versions = {};
    for (const p of lib.folders.flatMap((f) => f.prompts)) { const v = cleanVersions(all[`versions:${p.id}`]); if (v.length) versions[p.id] = v; }
    return { ...makeBackup(lib, voices, versions), saved: at };
  }

  // ---------- the backup file that updates by itself ----------
  // It holds the library as it is now, with a few older copies in `older`, newest first. Versions before 2.5.0 read the first and leave the rest alone.
  const OLDER = 5, day = (x) => new Date(x.saved).toDateString();
  // What the file becomes. `was` is what it holds now, and `mine` says whether this browser wrote that.
  // `was` is kept as an older copy when it is from another day, when someone else wrote it, or when something in it is gone now and that day has no copy yet.
  // `keep` is for right before everything gets replaced: the library as it is now goes in as an older copy too.
  function nextBackup(was, now, mine, keep = false) {
    if (!was) return { file: { ...now, ...(keep && { older: [now] }) }, same: false };
    const { older: had, ...last } = was, older = (Array.isArray(had) ? had : []).filter((x) => Array.isArray(x?.folders));
    const words = ({ saved, older: _, ...x }) => JSON.stringify(x), ids = (x) => [...x.folders.flatMap((f) => [f?.id, ...(f?.prompts ?? []).map((p) => p?.id)]), ...(x.voices ?? []).map((v) => v?.id)];
    const same = words(last) === words(now), here = new Set(ids(now));
    if (!same && (!mine || day(last) !== day(now) || (ids(last).some((id) => !here.has(id)) && !older.some((x) => day(x) === day(last))))) older.unshift(last);
    if (keep) older.unshift(now);
    // Too many: a second copy from one day goes first, and then the oldest.
    while (older.length > OLDER) { const twin = older.findLastIndex((x, i) => i > 0 && day(x) === day(older[i - 1])); older.splice(twin > 0 ? twin : older.length - 1, 1); }
    return { file: { ...now, ...(older.length && { older }) }, same: same && !keep };
  }
  // Every copy in a backup file that can be read, newest first. An ordinary backup has one. `modified` is for a file from before the date was kept inside.
  function copies(data, modified, uid, hereKey) {
    return [data, ...(Array.isArray(data?.older) ? data.older : [])].flatMap((x) => { try { return [{ at: Number.isFinite(x.saved) ? x.saved : modified, got: readBackup(x, uid, hereKey) }]; } catch { return []; } });
  }
  function when(at, now = Date.now()) {
    const d = new Date(at), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), ago = (n) => { const x = new Date(now); x.setDate(x.getDate() - n); return x.toDateString() === d.toDateString(); };
    return `${ago(0) ? 'today' : ago(1) ? 'yesterday' : d.toLocaleDateString([], { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) })} at ${time}`;
  }

  // Reads a backup from any version. Throws when the file isn't one. `voices` is null when the file is from before voices.
  function readBackup(data, uid, hereKey) {
    if (!data || !Array.isArray(data.folders)) throw new Error('no folders');
    const ids = new Set(), keys = new Set();
    const newId = (v) => { let id = text(v) || uid(); while (ids.has(id)) id = uid(); ids.add(id); return id; };
    const newKey = (v) => { const k = key(v); if (!k || keys.has(k)) return null; keys.add(k); return k; };
    const openKey = newKey(data.openKey);
    if (!openKey && hereKey) keys.add(hereKey);        // the opening shortcut stays as it is, so nothing else may use it
    const versions = {}, old = !(data.version >= 3), had = !!data.voices?.length;
    const folders = data.folders.map((f) => ({
      id: newId(f.id), name: text(f.name) || 'Folder',
      prompts: (f.prompts ?? []).map((p) => {
        if (typeof p.body !== 'string') throw new Error('prompt without text');
        const id = newId(p.id);
        const past = id === p.id ? cleanVersions(data.versions?.[id]) : [];
        if (past.length) versions[id] = old ? past.map((v) => ({ ...v, body: modernBody(v.body, had) })) : past;
        return { id, title: text(p.title) || 'Prompt', body: p.body, key: newKey(p.key), ...(p.business === false && { business: false }), ...(Array.isArray(p.attach) && p.attach.length && { attach: p.attach.filter((x) => typeof x === 'string') }) };
      }),
    }));
    const moved = new Map(), voices = Array.isArray(data.voices) ? data.voices.map((v) => {
      const out = { id: newId(v.id) };
      if (typeof v.id === 'string' && !moved.has(v.id)) moved.set(v.id, out.id);
      for (const [k] of VOICE_FIELDS) out[k] = text(v[k]);
      out.name = out.name.trim() || 'Profile';
      out.key = newKey(v.key);
      if (Array.isArray(v.kinds)) out.kinds = kindsOf(v);
      if (Array.isArray(v.more)) out.more = cleanMore(v.more, uid);
      return out;
    }) : null;
    for (const p of folders.flatMap((f) => f.prompts)) if (p.attach) p.attach = p.attach.map((id) => moved.get(id) ?? id);
    return { openKey, folders: modernize({ version: old ? 1 : 2, folders }, had).folders, voices, versions };
  }

  // Puts in what isn't here yet and leaves the rest as it is. Gives back what to save, and how many prompts and profiles that adds.
  function addBackup(got, { library: lib, voices, voiceId }, uid) {
    const library = structuredClone(lib), mine = lib.folders.flatMap((f) => f.prompts), ids = new Set(mine.map((p) => p.id)), keys = new Set([lib.openKey, ...mine.map((p) => p.key), ...voices.map((v) => v.key)]), have = new Set(mine.map((p) => p.body)), more = {};
    // A profile with a name that is here already isn't added again, so prompts that had it attached get the one that is here.
    const twin = (v) => voices.find((x) => x.name.trim().toLowerCase() === v.name.trim().toLowerCase()), moved = new Map((got.voices ?? []).map((v) => [v.id, twin(v)?.id ?? (voices.some((x) => x.id === v.id) ? uid() : v.id)]));
    const free = (k) => (k && !keys.has(k) ? (keys.add(k), k) : null);
    let prompts = 0;
    for (const f of got.folders) {
      const fresh = f.prompts.filter((p) => !have.has(p.body));
      if (!fresh.length) continue;
      let to = library.folders.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
      if (!to) library.folders.push(to = { id: library.folders.some((x) => x.id === f.id) ? uid() : f.id, name: f.name, prompts: [] });
      for (const { attach: others, ...p } of fresh) { const id = ids.has(p.id) ? uid() : p.id, attach = (others ?? []).map((x) => moved.get(x)).filter(Boolean); if (got.versions[p.id]) more[`versions:${id}`] = got.versions[p.id]; to.prompts.push({ ...p, id, key: free(p.key), ...(attach.length && { attach }) }); prompts++; }
    }
    const fresh = (got.voices ?? []).filter((v) => !twin(v)).map((v) => ({ ...v, id: moved.get(v.id), key: free(v.key) }));
    return { prompts, profiles: fresh.length, items: { library, voices: [...voices, ...fresh], voiceId: voiceId ?? (!voices.length && fresh.length === 1 ? fresh[0].id : null), ...more } };
  }

  // Earlier versions after a restore: the file's and this browser's together, plus any prompt text the file is about to replace.
  function mergeVersions(restored, hereLib, hereVersions, at) {
    const here = new Map(hereLib.folders.flatMap((f) => f.prompts).map((p) => [p.id, p]));
    const out = {};
    for (const p of restored.folders.flatMap((f) => f.prompts)) {
      const all = [];
      for (const v of cleanVersions([...(restored.versions[p.id] ?? []), ...(hereVersions[p.id] ?? [])])) if (!same(v, p) && !all.some((x) => same(x, v))) all.push(v);
      const now = here.get(p.id);
      const list = now ? addVersion(all, now, p, at) : all;
      if (list.length) out[p.id] = list;
    }
    return out;
  }

  return { PROMPT_TYPES, VOICE_FIELDS, KIND_NAMES, kindsOf, kindName, isCustom, formOf, markdown, inFront, lostCodes, changes, ACTIONS, catalog, plan, compareBusiness, cleanLibrary, voiceText, aboutBusiness, fromVoice, valueFrom, needsVoice, usesVoice, addsBusiness, withoutBusiness, assemble, finished, search, modernize, modernBody, EXAMPLE, MORE, addVersion, cleanVersions, makeBackup, backupOf, nextBackup, copies, when, readBackup, addBackup, mergeVersions, KEEP };
})();
if (typeof module !== 'undefined') module.exports = PLData;
