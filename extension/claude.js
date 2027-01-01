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

  // Asks for an answer in a fixed shape and passes it on while it arrives.
  // Gives back { ok: true, text } once the answer is complete, or { ok: false, code, message, ref }.
  const QUIET = 100000, LONGEST = 600000;      // give up after this long without a sign of life, or in total
  async function run({ key, model, system, input, schema, effort, maxTokens, signal, onText }) {
    const own = new AbortController(), stop = () => own.abort();
    signal?.addEventListener('abort', stop);
    if (signal?.aborted) stop();
    let quiet, text = '', reason = null, started = false;
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(stop, QUIET); };
    const longest = setTimeout(stop, LONGEST);
    let ref = null;
    try {
      alive();
      const res = await post(key, { model, max_tokens: maxTokens, stream: true, system, messages: [{ role: 'user', content: input }], output_config: { effort, format: { type: 'json_schema', schema } } }, own.signal);
      ref = res.headers.get('request-id');
      if (!res.ok) return await refused(res, model);
      let rest = '';
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        alive();
        const lines = (rest + value).split(/\r?\n/);
        rest = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const e = JSON.parse(line.slice(5));
          if (e.type === 'error') { const [code, message] = explain(TYPES[e.error?.type] ?? 500, e, null, model); return fail(code, message, e.request_id ?? ref); }
          if (e.type === 'message_start') { started = true; onText?.(''); }
          if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') { text += e.delta.text; onText?.(text); }
          if (e.type === 'message_delta' && e.delta?.stop_reason) reason = e.delta.stop_reason;
        }
      }
      if (reason === 'end_turn') return { ok: true, text };
      if (reason === 'refusal') return fail('declined', 'Claude declined to write this. Change the wording and try again.', ref);
      if (reason === 'max_tokens' || reason === 'model_context_window_exceeded') return fail('too-long', 'The answer got too long to finish. Try a shorter prompt, or ask for less at once.', ref);
      if (reason) return fail('other', "Claude's answer couldn't be used. Try again.", ref);
      return fail('cut', 'The connection to Claude was lost partway. Try again.', ref);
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
