// The backup on the settings page. Chrome only opens its file windows, and only asks its question, on one of our own pages and after a click.
const KINDS = [{ description: 'Prompts Handled backup', accept: { 'application/json': ['.json'] } }];
const CAN_BACK_UP = 'showSaveFilePicker' in window && 'showOpenFilePicker' in window;
const el = (tag, more = {}, ...kids) => { const x = Object.assign(document.createElement(tag), more); x.append(...kids); return x; };
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const WARN = 'Careful: don\'t pick an old backup in the Save window. Replacing it erases it. Use "I already have a backup" instead.';
let safe = null, step = null, working = false;      // safe: how it is going, from background.js. step: an old backup that was picked and what comes next with it

// The date and time in the name keep a new file from landing on an old one.
function fileName(d = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `Prompts Handled Backup ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}.json`;
}
function tell(message = '', kind = '') { $('backup-result').className = kind; $('backup-result').textContent = message; }

// One thing at a time, so a double click can't open two windows.
const press = (label, run, className = '') => el('button', { type: 'button', className, textContent: label, async onclick() {
  if (working) return;
  working = true; tell();
  try { await run(); } catch (e) { console.warn('[Prompts Handled]', e); tell('That didn\'t work. Nothing was changed. Refresh this page and try again.', 'wrong'); }
  finally { working = false; }
} });
const line = (...buttons) => el('div', { className: 'line' }, ...buttons.filter(Boolean));
const para = (...words) => el('p', {}, ...words), soft = (...words) => el('p', { className: 'soft small' }, ...words);

const SCREENS = {
  offer: () => ['Keep your prompts and profiles safe', para('Your prompts and profiles are stored only in this browser. Save a backup file to your Documents, and it will update by itself whenever you change something.'), para('Next, a Save window will open. Just click ', el('b', {}, 'Save'), '.'),
    line(press('Choose where to save', () => choose(), 'main'), press('I already have a backup', openOld), press('Not now', turnOff, 'plain')), soft(WARN)],
  off: () => ['Automatic backup', para(el('b', {}, 'Backups are off.'), safe.name ? ` The last one was saved to ${safe.name}. Changes since then aren't in it.` : ' Your prompts and profiles are stored only in this browser.'),
    safe.name ? line(press('Turn on again', allow, 'main'), press('Choose where to save', () => choose()), press('I already have a backup', openOld)) : line(press('Choose where to save', () => choose(), 'main'), press('I already have a backup', openOld)), soft(WARN)],
  access: () => ['Keep your backup running', para(...(safe.at ? ['Your last backup was ', el('b', {}, PLData.when(safe.at)), '. '] : []), 'Now Chrome will ask if Prompts Handled can view and edit your backup file. Choose ', el('b', {}, 'Allow on every visit'), ', so it doesn\'t have to keep asking.'),
    line(press('Continue', allow, 'main'), press('Not now', turnOff, 'plain')), soft('If Chrome only shows "Allow", choose that. The backup then runs until you close this page, and we\'ll ask once more.')],
  gone: () => ['Your backups have stopped', para(el('span', { className: 'wrong' }, 'Your backup file can\'t be found or read.'), ` ${safe.name ?? 'It'} may have been moved, renamed, changed or deleted. Your prompts and profiles are still in this browser.`), last(),
    line(press('Save a new backup file', () => choose(), 'main'), press('I already have a backup', openOld), press('Turn off', turnOff, 'plain')), soft(WARN)],
  failed: () => ['Your backups have stopped', para(el('span', { className: 'wrong' }, 'The last backup didn\'t work.'), ' Your disk may be full, or another program may be using the file. Your prompts and profiles are still in this browser.'), last(),
    line(press('Try again', retry, 'main'), press('Change location', () => choose()), press('Turn off', turnOff, 'plain'))],
  on: () => ['Automatic backup', para(el('b', {}, 'On.'), ' Last backup: ', el('b', {}, PLData.when(safe.at))), el('p', { className: 'soft' }, `Saved to ${safe.name}`),
    line(press('Change location', () => choose()), press('Turn off', turnOff, 'plain')), soft('Use more than one computer? Keep this file in your Google Drive folder, with a separate file for each computer.')],
  // An old backup was picked. What isn't here yet can come back first, and then the same file goes on.
  found: () => {
    const pick = el('select', { id: 'backup-copy' }, ...step.found.map((x, i) => el('option', { value: i }, `${i ? '' : 'Newest: '}${PLData.when(x.at)}, ${inIt(x.got)}`)));
    return ['We found your backup', ...(step.found.length > 1 ? [el('label', { htmlFor: 'backup-copy' }, 'Which copy do you want to bring back?'), pick] : [para(`It has ${inIt(step.found[0].got)}, and was last changed ${PLData.when(step.found[0].at)}.`)]), para('Bring back what isn\'t here yet? Everything you have now stays as it is.'),
      line(press('Bring it back', () => bringBack(step.found[pick.value]), 'main'), press('Skip this', () => { step.brought = ''; draw(true); }), press('Cancel', cancelOld, 'plain'))];
  },
  same: () => ['Keep using this file', para(step.brought, 'Next, a Save window will open with your file filled in. Click ', el('b', {}, 'Save'), ', then ', el('b', {}, 'Replace'), ' if your computer asks. That\'s safe this time: everything in it is kept.'),
    line(press('Save to the same file', () => choose(step.h), 'main'), press('Cancel', cancelOld, 'plain'))],
};
const inIt = (got) => many(got.folders.flatMap((f) => f.prompts).length, 'prompt') + (got.voices?.length ? ` and ${many(got.voices.length, 'profile')}` : '');
const last = () => (safe.at ? para('The last one that worked was ', el('b', {}, PLData.when(safe.at)), '.') : '');

function draw(focus = false) {
  const which = step ? (step.brought === undefined ? 'found' : 'same') : !safe ? 'offer' : !safe.on ? 'off' : safe.problem ?? 'on', [title, ...body] = SCREENS[which](), inside = $('backup-body').contains(document.activeElement);
  $('backup-title').textContent = title;
  $('backup-body').replaceChildren(...body.filter(Boolean));
  if (focus || inside) ($('backup-body').querySelector('.main') ?? $('backup-body').querySelector('button')).focus();
}
async function update(type, more) {
  const got = await ask(type, more);
  if (got.ok) safe = got.backup.on === undefined ? null : got.backup; else tell('The backup couldn\'t be checked. Refresh this page and try again.', 'wrong');
  return got.ok;
}

// `old` is a file whose contents were read and kept just before. Anything else starts a new file, and takes the older copies along.
async function choose(old = null) {
  if (!old) await BackupFile.keep(safe?.name ? await BackupFile.handle().then(BackupFile.read).then((x) => x.data, () => null) : null);
  let h;
  try { h = await showSaveFilePicker({ startIn: old ?? 'documents', suggestedName: old?.name ?? fileName(), types: KINDS }); }
  catch (e) { if (e.name !== 'AbortError') throw e; if (!old) await BackupFile.keep(null); return tell('No file was picked, so nothing was changed.'); }
  await BackupFile.use(h);
  step = null;
  // This page saves the first time. If the background script did, it would hold on to the file, and Chrome would skip the question below.
  safe = await BackupFile.save(h);
  // Chrome only offers "Allow on every visit" once this page has been opened again after picking a file. A key that was typed here but not saved would be lost by that, so then it waits.
  if (!safe.problem && !$('key').value) { await chrome.storage.session.set({ toBackup: Date.now() }); return location.reload(); }
  draw(true);
}
// Chrome asks its question here, unless it already let us.
async function allow() {
  const h = await BackupFile.handle();
  const said = h ? await h.requestPermission({ mode: 'readwrite' }).catch(() => 'denied') : 'granted';      // without a file, saving says so
  if (said === 'granted') { await update('backup-save', { on: true }); return draw(true); }
  await turnOff();
  tell('Chrome wasn\'t allowed to save, so backups are off. Everything else works as before.');
}
async function retry() { await update('backup-save'); draw(true); if (safe.problem === 'failed') tell('It still doesn\'t work. Try another location.', 'wrong'); }
async function turnOff() { await update('backup-off'); draw(true); }

async function openOld() {
  let h;
  try { [h] = await showOpenFilePicker({ startIn: 'documents', types: KINDS }); } catch (e) { if (e.name !== 'AbortError') throw e; return tell('No file was picked, so nothing was changed.'); }
  const { data } = await BackupFile.read(h), here = await chrome.storage.local.get(['library', 'voices', 'voiceId']);
  const found = data ? PLData.copies(data, data.saved, uid, here.library.openKey) : [];
  if (!found.length) return tell('That file isn\'t a Prompts Handled backup, so nothing was changed.', 'wrong');
  await BackupFile.keep(data);
  step = { h, found, brought: found.some((x) => { const n = PLData.addBackup(x.got, hereIs(here), uid); return n.prompts || n.profiles; }) ? undefined : 'You already have everything in it. ' };
  draw(true);
}
const uid = () => crypto.randomUUID().slice(0, 8);
const hereIs = (got) => { const voices = got.voices ?? []; return { library: PLData.modernize(PLData.cleanLibrary(got.library), voices.length > 0), voices, voiceId: got.voiceId ?? null }; };
// Only ever adds. Replacing everything is in the library, under Restore, where it can be undone.
async function bringBack({ got }) {
  const { items, prompts, profiles } = PLData.addBackup(got, hereIs(await chrome.storage.local.get(['library', 'voices', 'voiceId'])), uid);
  await chrome.storage.local.set({ ...items, savedBy: 'settings' });
  step.brought = `${prompts || !profiles ? many(prompts, 'prompt') : many(profiles, 'profile')}${prompts && profiles ? ` and ${many(profiles, 'profile')}` : ''} brought back. `;
  draw(true);
}
async function cancelOld() { await BackupFile.keep(null); step = null; draw(true); tell(safe?.on ? '' : 'Your old file wasn\'t changed. Backups aren\'t on yet.'); }

// The library's buttons lead here, also when this page was open already.
async function cameForBackup() {
  const { toBackup } = await chrome.storage.session.get('toBackup');
  if (!toBackup) return false;
  await chrome.storage.session.remove('toBackup');
  return Date.now() - toBackup < 60000;
}
async function showBackup() {
  const { library } = CAN_BACK_UP ? await chrome.storage.local.get('library') : {};
  if (!library || !await update('backup-save')) return false;      // no library yet, or a browser that can't do this. The Back up button still works
  $('backup').hidden = false;
  const came = await cameForBackup();
  draw(came);
  if (came) scrollTo(0, 0);
  return came;
}
showBackup().then(saidFirst, () => saidFirst(false));
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.backup && !working && !step) { safe = c.backup.newValue ?? null; draw(); } });
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && !$('backup').hidden && !working && await cameForBackup()) { scrollTo(0, 0); draw(true); } });
addEventListener('pagehide', () => { chrome.runtime.sendMessage({ type: 'settings-closed' }).catch(() => {}); });
