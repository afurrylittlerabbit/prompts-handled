// The only file that knows how to talk to Claude. Another AI could be added later as a file with the same parts: MODELS, DEFAULT_MODEL, LEVELS, DEFAULT_LEVEL, test() and run().
const Claude = (() => {
  // The one list of models. Every chat offers these, and a test checks that Settings does too. `price` compares them with each other and is never an amount. `cost` says the same to a screen reader.
  const MODELS = {
    'claude-haiku-5-5': { name: 'Haiku 5.5', price: '$', cost: 'costs the least' },
    'claude-sonnet-5-6': { name: 'Sonnet 5.6', price: '$$', cost: 'costs more' },
    'claude-opus-5-6': { name: 'Opus 5.6', price: '$$$', cost: 'costs the most' },
  };
  const DEFAULT_MODEL = 'claude-haiku-5-5';      // for anyone who hasn't picked one
  // How hard Claude thinks. Every model above takes all four, and medium is what each does when nothing is asked for (Anthropic's page about effort, read on January 2, 2027). Check both before adding a model. `hint` compares them and is never an amount.
  const LEVELS = {
    low: { name: 'Low', hint: 'Fastest, costs the least' },
    medium: { name: 'Medium', hint: 'The standard choice' },
    high: { name: 'High', hint: 'Slower, costs more' },
    max: { name: 'Max', hint: 'Slowest, costs the most' },
  };
  const DEFAULT_LEVEL = 'medium';
  const DEEP = ['high', 'max'];

  function howLong(seconds) {
    const [n, unit] = seconds < 90 ? [seconds, 'second'] : seconds < 5400 ? [seconds / 60, 'minute'] : seconds < 172800 ? [seconds / 3600, 'hour'] : [seconds / 86400, 'day'];
    return `${Math.ceil(n)} ${unit}${Math.ceil(n) === 1 ? '' : 's'}`;
  }

  // Turns Claude's error into plain words. Never passes on the server's own text.
  function explain(status, body, retryAfter, model) {
    const type = body?.error?.type ?? '', text = String(body?.error?.message ?? ''), detail = body?.error?.details?.error_code ?? '';
    const name = MODELS[model]?.name ?? 'this model';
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

  // Searching the web and reading pages both happen at Anthropic, so nothing else is contacted from here. "direct" keeps the results in the answer, where we can see which pages were used.
  const WEB = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: 4, allowed_callers: ['direct'] },
    { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 4, max_content_tokens: 15000, allowed_callers: ['direct'] },
  ];
  const ROUNDS = 5;               // a long search comes back in parts. This many at most
  const NO_WEB = /web (search|fetch)[^.]* not enabled/i;

  // Asks for an answer in a fixed shape and passes it on while it arrives. `web` lets Claude search.
  // Gives back { ok: true, text, pages } once the answer is complete, or { ok: false, code, message, ref }. `pages` holds the addresses that searches and pages really gave.
  // Give up after this long without a sign of life, or in total. While Claude thinks, Anthropic keeps sending empty events, so QUIET fits every level.
  // Anthropic counts on up to an hour for the longest answer there is (128,000 tokens) and stops a request itself after that. So a deep level gets the hour.
  const QUIET = 100000, LONGEST = 600000, LONGEST_DEEP = 3600000;
  async function run({ key, model, system, input, schema, effort, maxTokens, web = false, signal, onText, onStep }) {
    const own = new AbortController(), stop = () => own.abort();
    signal?.addEventListener('abort', stop);
    if (signal?.aborted) stop();
    let quiet, started = false, ref = null, tools = web ? WEB : null;
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(stop, QUIET); };
    const longest = setTimeout(stop, DEEP.includes(effort) ? LONGEST_DEEP : LONGEST), messages = [{ role: 'user', content: input }], pages = new Set();
    try {
      for (let round = 0; round < ROUNDS; round++) {
        alive();
        const res = await post(key, { model, max_tokens: maxTokens, stream: true, system, messages, ...(tools && { tools }), output_config: { effort, format: { type: 'json_schema', schema } } }, own.signal);
        ref = res.headers.get('request-id');
        if (!res.ok) {
          // An organization can switch searching off. Claude then helps without it.
          if (tools && res.status === 400 && NO_WEB.test((await res.clone().json().catch(() => null))?.error?.message)) { tools = null; continue; }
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
              if (b.type === 'server_tool_use') onStep?.(b.name === 'web_fetch' ? 'read' : 'search');
              if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const x of b.content) pages.add(x.url);
              if (b.type === 'web_fetch_tool_result' && b.content?.url) pages.add(b.content.url);
              if (/_tool_result$/.test(b.type)) onStep?.(null);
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
        // Halfway through a long search: give back exactly what came in, and Claude carries on.
        if (reason === 'pause_turn') { messages.push({ role: 'assistant', content: blocks.filter(Boolean) }); continue; }
        // Around a search Claude may write other text. The answer is always the last piece.
        if (reason === 'end_turn') return { ok: true, text: blocks.findLast((b) => b?.type === 'text')?.text ?? '', pages: [...pages] };
        if (reason === 'refusal') return fail('declined', 'Claude declined to write this. Change the wording and try again.', ref);
        if (reason === 'max_tokens' || reason === 'model_context_window_exceeded') return fail('too-long', `The answer got too long to finish. ${DEEP.includes(effort) ? 'Pick a lower thinking level' : 'Try a shorter prompt'}, or ask for less at once.`, ref);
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
  return { MODELS, DEFAULT_MODEL, LEVELS, DEFAULT_LEVEL, explain, test, run };
})();
if (typeof module !== 'undefined') module.exports = Claude;
