// Loads the real extension in Chromium on a stand-in claude.ai. Nothing here reaches the internet.
const { chromium } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path');
const EXT = process.env.EXT ? path.resolve(process.env.EXT) : path.join(__dirname, '../../extension');

const standIn = (dark) => `<!doctype html><meta charset=utf-8><title>Claude</title><style>body{margin:0;height:100vh;display:grid;place-items:center;font:16px system-ui;background:${dark ? '#262624' : '#faf9f5'};color:${dark ? '#eee' : '#222'}}.box{width:680px;min-height:120px;border:1px solid #8886;border-radius:20px;padding:16px;background:${dark ? '#30302e' : '#fff'}}.box p{margin:0}</style>
<div><h1>Good evening</h1><div class=box contenteditable=true data-testid=chat-input aria-label="Write your prompt to Claude"><p><br></p></div></div>
<script>window.sent=0;document.querySelector('.box').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey)window.sent++})</script>`;

const PROFILE = { id: 'v1', name: 'Rivera Plumbing', folder: null, key: null, page: `Business name: Rivera Plumbing
Website: riveraplumbing.com
Who signs: Ana Rivera, owner

Everything we write for homeowners in Dayton should sound like the person who picks up the phone.

## What we do

Water heaters, drains and leaks. Open **Saturdays, 8 to noon**.

## How we quote

- A visit is $95, and it comes off the bill, because people hate paying just to hear a price.
- Say what we'd check first. Don't name a total before we've seen it.

## An answer we like

> Hi Dana, that noise is usually the heating element. Don't turn it up. We can look on Saturday. Ana` };
// The way a business was saved before 2.1.0.
const OLD_BUSINESS = { id: 'v1', name: 'Rivera Plumbing', site: 'riveraplumbing.com', signer: 'Ana Rivera, owner', does: 'Water heaters, drains and leaks', sells: 'Homeowners in Dayton', why: 'We answer the phone ourselves', facts: 'Open Saturdays', tone: 'Friendly and plain', use: '', avoid: '', samples: 'Hi there, Ana here.', key: null };

// Takes the place of Claude inside the extension. Every request is kept in CALLS. STUB says what comes back.
function fakeClaude() {
  globalThis.CALLS = []; globalThis.STUB = { kind: 'ok', answer: {} };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), error = (status, type, message) => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status });
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body), { kind, answer: one, answers = {}, delay = 0, pages = null, pause = false, search = null, missing = false } = globalThis.STUB, has = (k) => k in (body.output_config?.format?.schema?.properties ?? {}), answer = (has('generic') && answers.check) || (has('found') && answers.research) || one;
    globalThis.CALLS.push(body);
    if (kind === 'offline') throw new TypeError('Failed to fetch');
    if (kind === 'bad-key') return error(401, 'authentication_error', 'invalid');
    if (kind === 'no-credit') return error(400, 'invalid_request_error', 'Your credit balance is too low');
    if (kind === 'no-search' && body.tools?.some((t) => t.name === 'web_search')) return error(400, 'invalid_request_error', 'Web search is not enabled for this organization.');
    if (kind === 'no-web' && body.tools) return error(400, 'invalid_request_error', 'Web fetch is not enabled for this organization.');
    if (!body.stream) return new Response(JSON.stringify({ content: [{ type: 'text', text: 'OK' }] }));
    const text = kind === 'nonsense' ? 'Sure! {"prompt": oops' : JSON.stringify(answer), line = (o) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
    return new Response(new ReadableStream({ async start(c) {
      try {
        c.enqueue(line({ type: 'message_start' }));
        // Searching the way Anthropic streams it: the question, and the list of pages.
        if (search && has('found')) {
          c.enqueue(line({ type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'w1', name: 'web_search', input: {} } })); c.enqueue(line({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"x"}' } })); c.enqueue(line({ type: 'content_block_stop', index: 0 }));
          if (delay) await wait(delay);
          c.enqueue(line({ type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'w1', content: search.map((x) => ({ type: 'web_search_result', encrypted_content: 'SEALED', ...x })) } })); c.enqueue(line({ type: 'content_block_stop', index: 1 }));
          c.enqueue(line({ type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } }));
        }
        // Opening a page the way Anthropic streams it: the address, a wait, and the page. `pause` cuts the turn in two there.
        if (pages && body.messages.length === 1) {
          c.enqueue(line({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } })); c.enqueue(line({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIGNED' } })); c.enqueue(line({ type: 'content_block_stop', index: 0 }));
          c.enqueue(line({ type: 'content_block_start', index: 1, content_block: { type: 'server_tool_use', id: 's1', name: 'web_fetch', input: {} } })); c.enqueue(line({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"url":"https://rivera' } })); c.enqueue(line({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'plumbing.com"}' } })); c.enqueue(line({ type: 'content_block_stop', index: 1 }));
          if (delay) await wait(delay);
          c.enqueue(line({ type: 'content_block_start', index: 2, content_block: { type: 'web_fetch_tool_result', tool_use_id: 's1', content: missing ? { type: 'web_fetch_tool_result_error', error_code: 'url_not_accessible' } : { type: 'web_fetch_result', url: pages[0], content: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'SEALED' } } } } })); c.enqueue(line({ type: 'content_block_stop', index: 2 }));
          if (pause) { c.enqueue(line({ type: 'message_delta', delta: { stop_reason: 'pause_turn' } })); return c.close(); }
          c.enqueue(line({ type: 'content_block_start', index: 3, content_block: { type: 'text', text: '' } }));
        }
        const index = pages && body.messages.length === 1 ? 3 : search && has('found') ? 2 : 0;
        for (let i = 0; i < text.length; i += 20) { if (options.signal?.aborted) return c.error(new DOMException('', 'AbortError')); c.enqueue(line({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: text.slice(i, i + 20) } })); if (delay) await wait(delay); }
        c.enqueue(line({ type: 'message_delta', delta: { stop_reason: 'end_turn' } })); c.close();
      } catch { /* stopped by the person */ }
    } }));
  };
}

// start({ seed, dark, size, page }) gives { p: the claude.ai page, lib: the library on it, ... }. Call stop() at the end.
async function start({ seed = null, dark = false, size = [1440, 900], page = null } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'prompts-handled-'));
  const ctx = await chromium.launchPersistentContext(home, { channel: 'chromium', headless: true, viewport: { width: size[0], height: size[1] }, colorScheme: dark ? 'dark' : 'light',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP * ~NOTFOUND'] });
  await ctx.route('https://claude.ai/**', (r) => r.fulfill({ contentType: 'text/html', body: page ?? standIn(dark) }));
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker'), errors = [];
  if (seed) await sw.evaluate((d) => chrome.storage.local.set(d), seed);
  const newTab = async () => { const t = await ctx.newPage(); t.on('pageerror', (e) => errors.push(String(e))); t.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text())); await t.goto('https://claude.ai/new'); await t.waitForTimeout(500); return t; };
  const p = await newTab(), tools = {
    ctx, sw, p, errors, newTab,
    wait: (ms = 300) => p.waitForTimeout(ms),
    button: (name, more = {}) => p.getByRole('button', { name, ...more }),
    // Opens the library, and agrees the first time it asks.
    async open() { await p.keyboard.press('Alt+KeyQ'); const yes = p.getByRole('button', { name: 'I agree, start' }), find = p.locator('#pl-find, #pl-title'); await yes.or(find).first().waitFor(); await p.waitForTimeout(250); if (await yes.isVisible()) await yes.click(); await p.waitForTimeout(200); },
    store: () => sw.evaluate(() => chrome.storage.local.get(null)),
    prompts: async () => (await tools.store()).library.folders.flatMap((f) => f.prompts),
    box: async () => (await p.locator('.box').innerText()).replace(/\s+/g, ' ').trim(),
    sent: () => p.evaluate(() => window.sent),
    blanks: () => p.locator('.field').evaluateAll((all) => all.map((f) => f.value)),
    shot: async (name, page = p) => { const dir = path.join(__dirname, '../../shots'); fs.mkdirSync(dir, { recursive: true }); await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: page !== p }); },
    // Saves a made-up key and puts the fake Claude in place.
    async claude(answer) {
      await sw.evaluate(fakeClaude); await tools.answer(answer);
      const s = await ctx.newPage(); await s.goto(`chrome-extension://${sw.url().split('/')[2]}/settings.html`); await s.fill('#key', `sk-ant-api03-${'x'.repeat(40)}`); await s.getByText('Save key').click(); await s.waitForTimeout(400); await s.close(); await p.bringToFront(); await p.evaluate(() => dispatchEvent(new Event('focus'))); await p.waitForTimeout(300);
    },
    answer: (answer, more = {}) => sw.evaluate((s) => { globalThis.STUB = { kind: 'ok', ...s }; }, { answer, ...more }),
    calls: () => sw.evaluate(() => globalThis.CALLS),
    async stop() { await ctx.close(); fs.rmSync(home, { recursive: true, force: true }); },
  };
  return tools;
}
// Runs one test with its own browser. A page error fails it, even when everything else went well.
const withLibrary = (options, run) => async () => { const r = await start(options); try { await run(r); require('assert/strict').deepEqual(r.errors, []); } finally { await r.stop(); } };
module.exports = { start, withLibrary, PROFILE, OLD_BUSINESS, EXT };
