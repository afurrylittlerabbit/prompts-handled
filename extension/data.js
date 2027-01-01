// Profiles, earlier versions and backup files. No screens and no storage here, so it is easy to test.
//
// What is stored in this browser (chrome.storage.local):
//   library         { version, openKey, folders: [{ id, name, prompts: [{ id, title, body, key, business }] }] }   business: false when the profile is left out of this prompt (new in 2.0.0)
//   voices          [{ id, name, page, folder, key }]   called a profile on screen. `page` is its Markdown. Until 2.1.0 it was a form with a box for each of VOICE_FIELDS
//   voiceFolders    [{ id, name }] folders of profiles. A profile without a folder has `folder: null`
//   voiceId         the profile picked last
//   voiceUsed       { id: when } for the ones used lately
//   versions:<id>   [{ at, title, body }] earlier versions of one prompt, newest first
//   savedBy         which tab saved last, so a tab can ignore its own saves coming back
// The API key and the chosen model are NOT here, because the script on claude.ai can read this storage. See keystore.js.
const PLData = (() => {
  const vars = typeof PLVars === 'undefined' ? require('./variables.js') : PLVars;
  const KEEP = 50;                // earlier versions kept per prompt
  // The boxes a business had before 2.1.0, when it became a page. Only used to convert them.
  const VOICE_FIELDS = [
    ['name', 'Business name'], ['site', 'Website'], ['signer', 'Who signs'], ['does', 'What the business does'], ['sells', 'Who it sells to'],
    ['why', 'Why people pick it'], ['facts', 'Facts to get right'], ['tone', 'How it sounds'], ['use', 'Words to use'], ['avoid', 'Words to avoid'], ['samples', 'Writing samples'],
  ];

  // The "Kind of prompt" menu. What each one means to the AI is in prompter.js.
  const KINDS = [
    ['auto', 'Pick for me', 'Claude chooses the kind that fits.'],
    ['standard', 'Standard', 'One everyday task, kept short.'],
    ['research', 'Research', 'Finds things out and shows its sources.'],
    ['writing', 'Writing', 'Emails, posts, pages and other things people read.'],
    ['planning', 'Planning', 'Turns a goal into steps, dates and owners.'],
    ['agent', 'Agent', 'Claude does the work itself over many steps.'],
    ['code', 'Code', 'Writes or fixes software.'],
    ['automation', 'Automation', 'Runs by itself again and again, with nobody watching.'],
  ];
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

  // ---------- profiles ----------
  // A business from before 2.1.0 as a page: every box that was filled in, word for word. The first three stay lines, because blanks fill in from them.
  const ONE_LINE = ['name', 'site', 'signer'];
  function toPage(old) {
    const told = ([k]) => typeof old[k] === 'string' && old[k].trim(), top = VOICE_FIELDS.filter((f) => ONE_LINE.includes(f[0]) && told(f)).map(([k, label]) => `${label}: ${old[k].trim().replace(/\s*\n\s*/g, ' ')}`);
    return [top.join('\n'), ...VOICE_FIELDS.filter((f) => !ONE_LINE.includes(f[0]) && told(f)).map(([k, label]) => `## ${label}\n\n${k === 'samples' ? old[k].trim().replace(/\r\n?/g, '\n').split('\n').map((x) => `> ${x}`.trimEnd()).join('\n') : old[k].trim()}`)].filter(Boolean).join('\n\n');
  }
  // Leaves one that already is a page exactly as it is, so this can run any number of times.
  const modernVoice = (v) => (typeof v.page === 'string' ? v : { id: v.id, name: text(v.name).trim() || 'Profile', page: toPage(v), folder: null, key: v.key ?? null });
  const modernVoices = (list) => (Array.isArray(list) ? list.filter((v) => v && typeof v === 'object').map(modernVoice) : []);

  // What a prompt carries of a profile.
  const voiceText = (voice) => `<profile>\n# ${voice.name.trim()}\n\n${voice.page.trim()}\n</profile>`;
  // What Claude gets to know about the profile when it writes or changes a prompt: all of it.
  const aboutProfile = (voice) => (voice?.page?.trim() ? { name: voice.name.trim(), page: voice.page.trim() } : null);
  // "Website: ana.com" on a line of its own gives ana.com. Bold or a dash around the label doesn't matter.
  function lineOf(page, label) {
    const m = page.match(new RegExp(`^[ \\t]*(?:[-*] +)?\\**${label}(?:\\**:|:\\**)[ \\t]*(\\S.*)$`, 'im'));
    return m ? m[1].replace(/^\*+|\*+$/g, '').trim() : '';
  }
  // Finds profiles the way prompts are found: the name counts most, then the folder, then the page. Without words, the ones used last come first.
  const asPrompt = new WeakMap();
  function findVoices(voices, folders, query, used = {}) {
    const like = (v) => { let p = asPrompt.get(v); if (!p) asPrompt.set(v, p = { id: v.id, title: v.name, body: v.page }); return p; }, byId = new Map(voices.map((v) => [v.id, v]));
    const rest = voices.filter((v) => !folders.some((f) => f.id === v.folder));
    return search({ folders: [...folders.map((f) => ({ name: f.name, prompts: voices.filter((v) => v.folder === f.id).map(like) })), { name: '', prompts: rest.map(like) }] }, query, used).map(({ prompt }) => byId.get(prompt.id));
  }

  // Variables that fill in from the selected profile.
  // {{Voice: a | b}} is an ordinary pick list.
  const signer = (v) => lineOf(v.page, 'Who signs'), FROM_VOICE = { voice: voiceText, 'business name': (v) => lineOf(v.page, 'Business name'), website: (v) => lineOf(v.page, 'Website'), 'your name': signer, 'my name': signer };
  const fromVoice = (v) => !v.options && Object.hasOwn(FROM_VOICE, v.key);
  const valueFrom = (v, voice) => (voice && fromVoice(v) ? FROM_VOICE[v.key](voice) || null : null);
  const needsVoice = (body) => vars.list(body).some((v) => v.key === 'voice' && !v.options);
  const usesVoice = (body) => vars.list(body).some(fromVoice);
  // The profile goes in front of every prompt, unless the prompt already says where it goes, or it was switched off for this prompt.
  const LEAD = "Do this the way the profile above describes, including its reasons and exceptions. Learn from its examples without copying them. If the profile and this request disagree, follow this request. If a fact you need isn't given, say what's missing instead of making one up.";
  const OLD_LEAD = 'Do this for the business described above. Use its facts, and when you write for it, sound like it.';
  // A finished prompt taken back out of the message box: without the profile that was put in front of it. Only what this tool put there goes: a profile with our line below it, or one that is saved here word for word. Somebody's own <profile> in a prompt stays.
  function withoutBusiness(t, voices = []) {
    for (let at = t.indexOf(LEAD); at >= 0; at = t.indexOf(LEAD)) {
      const from = t.slice(0, at).trimEnd().endsWith('</profile>') ? t.lastIndexOf('<profile>\n# ', at) : -1;
      t = t.slice(0, from < 0 ? at : from) + t.slice(at + LEAD.length).trimStart();
    }
    for (const v of voices) t = t.replaceAll(voiceText(v), '');
    return t.replace(/<business>\s*Business name:[\s\S]*?<\/business>\s*/g, '').replace(OLD_LEAD, '').trim();
  }
  const addsBusiness = (prompt) => prompt.business !== false && !needsVoice(prompt.body);
  // The finished prompt in pieces, so the screen can show exactly what is inserted. An empty blank stays visible as [Name].
  function assemble(prompt, values, voice) {
    const out = vars.pieces(prompt.body).map((p) => (p.text != null ? { text: p.text } : p.key === 'voice' && !voice && !values[p.key] ? { key: p.key, name: 'your profile', text: '', blank: true, drop: true } : p.key === 'voice' && voice && values[p.key] === voiceText(voice) ? { business: values[p.key] } : { key: p.key, name: p.name, text: values[p.key] || '', blank: !values[p.key] }));
    return voice && addsBusiness(prompt) ? [{ business: voiceText(voice) }, { text: `\n\n${LEAD}\n\n`, lead: true }, ...out] : out;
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
  // `had`: whether any business (now a profile) was saved. Without one, {{Customer name}} was always typed in, so it stays an ordinary blank.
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

  function makeBackup(lib, voices, versions, voiceFolders = []) {
    return { app: 'Prompts Handled', version: 4, openKey: lib.openKey, folders: lib.folders, voices, voiceFolders, versions };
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
        return { id, title: text(p.title) || 'Prompt', body: p.body, key: newKey(p.key), ...(p.business === false && { business: false }) };
      }),
    }));
    const placed = {}, voiceFolders = (Array.isArray(data.voiceFolders) ? data.voiceFolders : []).filter((f) => f && typeof f === 'object').map((f) => { const id = newId(f.id); placed[f.id] ??= id; return { id, name: text(f.name) || 'Folder' }; });
    const voices = Array.isArray(data.voices) ? data.voices.map((v) => {
      const id = newId(v.id), now = modernVoice(v);
      return { id, name: text(now.name).trim() || 'Profile', page: now.page, folder: placed[now.folder] ?? null, key: newKey(v.key) };
    }) : null;
    return { openKey, folders: modernize({ version: old ? 1 : 2, folders }, had).folders, voices, voiceFolders, versions };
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

  // In 2.1.0 a profile was made in separate steps. An unfinished one becomes one chat, with every word that was given, asked and answered.
  function oneChat(x) {
    const { given = '', questions = null, askedFor: _a, talk = [], enough: _b, ...rest } = x, told = given.trim(), done = Array.isArray(x.chat) ? x.chat : [];
    if (!('given' in x)) return x;
    if (x.step === 'start' || (x.step === 'quick' && !questions)) return { ...rest, step: 'page', chat: done, input: [told, x.input?.trim()].filter(Boolean).join('\n\n') };      // never sent, so it waits in the box
    const answers = (questions ?? []).filter((q) => q.answer?.trim()).map((q) => `${q.question}\n${q.answer.trim()}`).join('\n\n'), asked = (questions ?? []).map((q) => q.question).join('\n');
    const said = [told && { from: 'person', text: told }, asked && { from: 'claude', text: asked }, answers && x.step !== 'quick' && { from: 'person', text: answers }, ...talk].filter(Boolean);
    return { ...rest, step: x.step === 'try' ? 'try' : 'page', chat: [...said, ...done], input: [x.step === 'quick' && answers, x.input?.trim()].filter(Boolean).join('\n\n') };
  }
  return { oneChat, VOICE_FIELDS, KINDS, lostCodes, changes, ACTIONS, catalog, plan, cleanLibrary, modernVoices, toPage, voiceText, LEAD, aboutProfile, lineOf, findVoices, fromVoice, valueFrom, needsVoice, usesVoice, addsBusiness, withoutBusiness, assemble, finished, search, modernize, modernBody, EXAMPLE, MORE, addVersion, cleanVersions, makeBackup, readBackup, mergeVersions, KEEP };
})();
if (typeof module !== 'undefined') module.exports = PLData;
