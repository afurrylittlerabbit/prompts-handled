// The settings page. It hands a new key to the background script and only ever gets the last four characters back.
const $ = (id) => document.getElementById(id);
let now = { ending: null, model: null }, busy = false;

async function ask(type, more = {}) {
  try { return (await chrome.runtime.sendMessage({ type, ...more })) ?? { ok: false, message: 'No answer from the extension. Close this page, open it again and try once more.' }; }
  catch (e) {
    // The background script was stopped halfway. Whether it finished is checked before saying anything.
    if (!/Receiving end does not exist/.test(e?.message)) return { ok: false, code: 'cut', message: 'That was interrupted. Try again.' };
    // Chrome can go on running the old background script after the files are replaced, until the extension is reloaded.
    $('finish').hidden = false;
    document.body.classList.add('old');
    $('finish-now').focus();
    return { ok: false, message: '' };
  }
}
// Which part of this page helps with which problem.
const HELP = { 'no-credit': ['credit', 'See how to get credit'], 'bad-key': ['get', 'See how to make a key'], workspace: ['get', 'See how to make a key'] };
function say(message = '', kind = '', ref = null, code = null) {
  const el = $('result');
  el.className = kind;
  el.replaceChildren(message);
  if (Object.hasOwn(HELP, code ?? '')) { const a = document.createElement('a'); a.href = `#${HELP[code][0]}`; a.textContent = HELP[code][1]; a.addEventListener('click', () => { $(HELP[code][0]).open = true; }); el.append(' ', a); }
  if (ref) { const s = document.createElement('small'); s.textContent = `If you contact Claude support, give them this reference: ${ref}`; el.append(s); }
}
let shownKey = null;
function show(got, adding = false) {
  if (got.ok) now = got;
  const has = !!now.ending;
  $('saved').hidden = !has || adding;
  $('add').hidden = has && !adding;
  $('cancel').hidden = !has;
  // Without a key, the help for getting one is open and comes first.
  if (shownKey !== has) { $('get').open = !has; shownKey = has; }
  $('model').hidden = !has;
  $('next').hidden = !has || adding;
  $('ending').textContent = now.ending ?? '';
  for (const r of document.querySelectorAll('[name=model]')) r.checked = r.value === now.model;
}
// Runs one thing at a time, so a double click can't save or test twice.
async function during(button, label, work) {
  if (busy) return;
  busy = true;
  const was = button.textContent, all = [...document.querySelectorAll('section button')];
  for (const b of all) b.disabled = true;
  button.textContent = label;
  try { await work(); } finally { busy = false; button.textContent = was; for (const b of all) b.disabled = false; }
}

$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  let saved = false;
  await during(e.target.querySelector('.main'), 'Saving', async () => {
    say();
    const got = await ask('key-save', { key: $('key').value });
    if (got.code === 'cut') await catchUp();
    if (!got.ok) return say(got.message, 'wrong');
    $('key').value = '';
    show(got);
    say('Key saved. Test it to make sure it works.', 'good');
    saved = true;
  });
  (saved ? $('test') : $('key')).focus();
});
$('test').addEventListener('click', async () => {
  await during($('test'), 'Testing', async () => {
    say('Asking Claude. This can take a few seconds.');
    changed = false;
    const got = await ask('key-test');
    if (changed) { await catchUp(); return say(now.ending ? 'Your key or model was changed in another tab. Test again.' : 'Your key was removed in another tab.', 'wrong'); }
    if (got.code === 'lost' || got.code === 'none') show(now, true);
    say(got.message, got.ok ? 'good' : 'wrong', got.ref, got.code);
  });
  // Only if nothing else was clicked meanwhile.
  if (document.activeElement === document.body) ($('add').hidden ? $('test') : $('key')).focus();
});
$('replace').addEventListener('click', () => { say(); show(now, true); $('key').focus(); });
$('cancel').addEventListener('click', () => { say(); $('key').value = ''; show(now); $('replace').focus(); });
$('remove').addEventListener('click', () => $('ask').showModal());
$('keep').addEventListener('click', () => $('ask').close());
// The second half of a double click on the question must not land on whatever is underneath it.
let closedAt = -1e9;
for (const id of ['keep', 'really']) $(id).addEventListener('click', (e) => { if (e.detail) closedAt = performance.now(); });
addEventListener('click', (e) => { if (e.detail && performance.now() - closedAt < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
// Holding Enter does a thing once, not over and over.
addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); }, true);
$('really').addEventListener('click', async () => {
  $('ask').close();
  await during($('remove'), 'Removing', async () => {
    const got = await ask('key-remove');
    if (!got.ok) return say(got.message, 'wrong');
    show(got);
    say('Your key was removed from this browser.', 'good');
  });
  if (!$('add').hidden) $('key').focus();
});
for (const r of document.querySelectorAll('[name=model]')) r.addEventListener('change', async () => {
  say();
  const got = await ask('model-set', { model: r.value });
  if (!got.ok) say(got.message, 'wrong');
  show(got, !$('add').hidden && !!now.ending);
});

$('finish-now').addEventListener('click', () => chrome.runtime.reload());

// Another settings tab may have changed something.
let changed = false;
async function catchUp() {
  const got = await ask('settings-get');
  if (!got.ok) return;
  if (got.ending !== now.ending) say();
  show(got, !$('add').hidden && !!now.ending && !!got.ending);
}
new BroadcastChannel('prompts-handled-settings').addEventListener('message', () => { if (busy) changed = true; else catchUp(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !busy) catchUp(); });

async function load() {
  const got = await ask('settings-get');
  if (!got.ok) return say(got.message, 'wrong');
  show(got);
  if (!now.ending && !await backupFirst) $('key').focus();
}
// Someone who came here for the backup isn't moved on to the key. settings-backup.js finds out.
let saidFirst;
const backupFirst = new Promise((done) => { saidFirst = done; });
load();
