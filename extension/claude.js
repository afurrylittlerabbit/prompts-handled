// The only file that knows how to talk to Claude. Another AI could be added later as a file with the same parts: MODELS, DEFAULT_MODEL, test() and run().
const Claude = (() => {
  const MODELS = { 'claude-haiku-5-5': 'Haiku 5.5', 'claude-sonnet-5-6': 'Sonnet 5.6', 'claude-opus-5-6': 'Opus 5.6' };
  const DEFAULT_MODEL = 'claude-haiku-5-5';      // for anyone who hasn't picked one in Settings

  function howLong(seconds) {
    const [n, unit] = seconds < 90 ? [seconds, 'second'] : seconds < 5400 ? [seconds / 60, 'minute'] : seconds < 172800 ? [seconds / 3600, 'hour'] : [seconds / 86400, 'day'];
    return `${Math.ceil(n)} ${unit}${Math.ceil(n) === 1 ? '' : 's'}`;
  }

  // Turns Claude's error into plain words. Never passes on the server's own text.
  function explain(status, body, retryAfter, model) {
    const type = body?.error?.type ?? '', text = String(body?.error?.message ?? ''), detail = body?.error?.details?.error_code ?? '';
    const name = MODELS[model] ?? 'this model';
    if (/credit balance is too low/i.test(text) || status === 402 || type === 'billing_error') return ['no-credit', "Your key works, but there's no API credit left, or there's a billing problem. Add or claim credit, then try again."];
    if (detail === 'enforced_spend_limit_reached' || /usage limit|spend limit/i.test(text)) return ['limit', "This key has reached its spending limit. Raise the limit in the Claude Console, or wait until it resets."];
    if (status === 429) return ['busy', Number(retryAfter) > 0 ? `Too many requests in a short time. Wait ${howLong(Number(retryAfter))} and try again.` : 'This key has reached a limit for now. Wait a few minutes and try again. If it keeps happening, check your limits in the Claude Console.'];
    if ([400, 401, 403].includes(status) && /workspace[-_ ]id/i.test(text)) return ['workspace', "This key covers a whole organization, which won't work here. Make a new key and set its Scope to one workspace."];
    if (status === 401 && /CORS/i.test(text)) return ['blocked', "Your Claude organization doesn't allow keys to be used from a browser. Ask its admin, or make a key in a different organization."];
    if (status === 401) return ['bad-key', "Claude didn't accept this key. It may be mistyped, turned off or expired. Copy it again, or make a new key."];
    if (status === 403) return ['not-allowed', `This key isn't allowed to use ${name}. Try another model, or make a new key.`];
    if (status === 404) return ['no-model', `This key can't use ${name}. Try another model.`];
    if (status === 413) return ['too-long', 'That was too long for Claude. Shorten it and try again.'];
    if (status === 529 || type === 'overloaded_error') return ['busy', 'Claude is very busy right now. Wait a minute and try again.'];
    if (status === 504 || type === 'timeout_error') return ['slow', 'Claude took too long to answer. Try again.'];
    if (status >= 500) return ['down', 'Claude is having a problem on its side. Try again in a few minutes.'];
    return ['other', `Claude couldn't do that (error ${status}). Try again.`];
  }

  const TYPES = { invalid_request_error: 400, authentication_error: 401, billing_error: 402, permission_error: 403, not_found_error: 404, request_too_large: 413, rate_limit_error: 429, api_error: 500, timeout_error: 504, overloaded_error: 529 };
  const fail = (code, message, ref = null) => ({ ok: false, code, message, ref: /^req_\w{1,60}$/.test(ref) ? ref : null });
  const SLOW = 'Claude took too long to answer. Try again.';

  const post = (key, body, signal) => fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify(body),
  });
  async function refused(res, model) {
    const body = await res.json().catch(() => null);
    const [code, message] = explain(res.status, body, res.headers.get('retry-after'), model);
    return fail(code, message, body?.request_id ?? res.headers.get('request-id'));
  }

  // The smallest real request there is, to see whether a key works.
  async function test({ key, model, signal }) {
    try {
      const res = await post(key, { model, max_tokens: 64, messages: [{ role: 'user', content: 'Reply with OK.' }] }, signal);
      if (!res.ok) return await refused(res, model);
      const body = await res.json();
      return Array.isArray(body?.content) ? { ok: true } : fail('other', "Claude's answer couldn't be read. Try again.");
    } catch (e) {
      if (signal?.aborted) return fail('slow', SLOW);
      return e instanceof SyntaxError ? fail('other', "Claude's answer couldn't be read. Try again.") : fail('offline', "Couldn't reach Claude. Check your internet connection and try again.");
    }
  }

  // Searching and reading web pages happen at Anthropic, so nothing else is contacted from here. "direct" keeps what was read in the answer.
  // While talking, only pages on `sites`, the ones the person gave, can be opened. `search` is for when they asked to have something looked up.
  const DIRECT = { allowed_callers: ['direct'] };
  const webTools = ({ sites, search }) => [search && { type: 'web_search_20260318', name: 'web_search', max_uses: 5, ...DIRECT }, { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 6, max_content_tokens: 12000, ...(!search && { allowed_domains: sites }), ...DIRECT }].filter(Boolean);
  const ROUNDS = 6;               // a long read comes back in parts. This many at most
  const NO_WEB = /web (search|fetch)[^.]* not enabled/i;
  const NO_SEARCH = 'Web search is switched off for your Claude organization. Its admin can switch it on in the Claude Console. You can also give Claude a web address, or paste the text.';

  // Asks for an answer in a fixed shape and passes it on while it arrives. `web` says what Claude may open: { sites } or { search: true }.
  // Gives back { ok: true, text, web: { read, missed, seen, off } } once the answer is complete, or { ok: false, code, message, ref }.
  const QUIET = 100000, LONGEST = 600000;      // give up after this long without a sign of life, or in total
  async function run({ key, model, system, input, schema, effort, maxTokens, web = null, signal, onText, onStep }) {
    const own = new AbortController(), stop = () => own.abort();
    signal?.addEventListener('abort', stop);
    if (signal?.aborted) stop();
    let quiet, started = false, ref = null, tools = web ? webTools(web) : null;
    const asked = {}, used = { read: [], missed: [], seen: [], off: false };      // what really was opened, what wouldn't open, what the searches gave, and whether opening pages is switched off
    let searchBroke = false;
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(stop, QUIET); };
    const longest = setTimeout(stop, LONGEST), messages = [{ role: 'user', content: input }];
    try {
      for (let round = 0; round < ROUNDS; round++) {
        alive();
        const res = await post(key, { model, max_tokens: maxTokens, stream: true, system, messages, ...(tools && { tools }), output_config: { effort, format: { type: 'json_schema', schema } } }, own.signal);
        ref = res.headers.get('request-id');
        if (!res.ok) {
          // An organization can switch reading web pages off. Claude then helps without it.
          const off = tools && res.status === 400 && NO_WEB.exec((await res.clone().json().catch(() => null))?.error?.message ?? '')?.[1].toLowerCase();
          if (off === 'search') return fail('no-search', NO_SEARCH);
          if (off) { used.off = true; tools = tools.filter((t) => t.name !== 'web_fetch'); if (!tools.length) tools = null; continue; }
          return await refused(res, model);
        }
        let rest = '', reason = null;
        const blocks = [], typed = [];
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          alive();
          const lines = (rest + value).split(/\r?\n/);
          rest = lines.pop();
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const e = JSON.parse(line.slice(5)), d = e.delta, at = e.index ?? 0;
            if (e.type === 'error') { const [code, message] = explain(TYPES[e.error?.type] ?? 500, e, null, model); return fail(code, message, e.request_id ?? ref); }
            if (e.type === 'message_start') { started = true; onText?.(''); }
            if (e.type === 'content_block_start') {
              const b = blocks[at] = e.content_block;
              if (b.type === 'server_tool_use') { asked[b.id] = b; onStep?.(b.name === 'web_search' ? 'search' : 'read'); }
              if (/_tool_result$/.test(b.type)) onStep?.(null);
              if (b.type === 'web_search_tool_result') { if (Array.isArray(b.content)) used.seen.push(...b.content.filter((x) => x?.url).map((x) => ({ url: x.url, title: x.title ?? '' }))); else searchBroke = true; }
              if (b.type === 'web_fetch_tool_result') { const url = b.content?.url ?? asked[b.tool_use_id]?.input?.url; if (b.content?.type === 'web_fetch_result') used.read.push(url); else if (url && b.content?.error_code !== 'max_uses_exceeded') used.missed.push(url); }
            }
            if (e.type === 'content_block_delta') {
              const b = blocks[at] ??= { type: 'text', text: '' };
              if (d.type === 'text_delta') { b.text += d.text; onText?.(b.text); }
              if (d.type === 'thinking_delta') b.thinking = (b.thinking ?? '') + d.thinking;
              if (d.type === 'signature_delta') b.signature = (b.signature ?? '') + d.signature;
              if (d.type === 'input_json_delta') typed[at] = (typed[at] ?? '') + d.partial_json;
              if (d.type === 'citations_delta') (b.citations ??= []).push(d.citation);
            }
            if (e.type === 'content_block_stop' && typed[at]) blocks[at].input = JSON.parse(typed[at]);
            if (e.type === 'message_delta' && d?.stop_reason) reason = d.stop_reason;
          }
        }
        // Halfway through a long read: give back exactly what came in, and Claude carries on.
        if (reason === 'pause_turn') { messages.push({ role: 'assistant', content: blocks.filter(Boolean) }); continue; }
        // Around a page it reads, Claude may write other text. The answer is always the last piece.
        if (reason === 'end_turn') {
          if (searchBroke && !used.seen.length) return fail('busy', "The web search didn't work just now. Wait a minute and try again.", ref);
          return { ok: true, text: blocks.findLast((b) => b?.type === 'text')?.text ?? '', web: used };
        }
        if (reason === 'refusal') return fail('declined', 'Claude declined to write this. Change the wording and try again.', ref);
        if (reason === 'max_tokens' || reason === 'model_context_window_exceeded') return fail('too-long', 'The answer got too long to finish. Try a shorter prompt, or ask for less at once.', ref);
        if (reason) return fail('other', "Claude's answer couldn't be used. Try again.", ref);
        return fail('cut', 'The connection to Claude was lost partway. Try again.', ref);
      }
      return fail('slow', SLOW, ref);
    } catch (e) {
      if (signal?.aborted) return fail('stopped', 'Stopped.');
      if (own.signal.aborted) return fail('slow', SLOW, ref);
      if (e instanceof SyntaxError) return fail('other', "Claude's answer couldn't be read. Try again.", ref);
      return started ? fail('cut', 'The connection to Claude was lost partway. Try again.', ref) : fail('offline', "Couldn't reach Claude. Check your internet connection and try again.");
    } finally {
      clearTimeout(quiet); clearTimeout(longest); signal?.removeEventListener('abort', stop); own.abort();
    }
  }
  return { MODELS, DEFAULT_MODEL, explain, test, run };
})();
if (typeof module !== 'undefined') module.exports = Claude;
