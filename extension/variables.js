// Variable syntax:
//   {{Client name}}                      free text
//   {{Audience = homeowners}}            free text with a starting value
//   {{Tone: friendly | formal | blunt}}  pick from a list
// The same name used twice is asked for once.
//
// Left alone as ordinary text, so prompts can mention other tools' codes:
//   {{#posts}}  {{/posts}}  {{include:slug}}   anything not shaped like the three above
//   \{{title}}                               a backslash in front; the backslash is dropped
const PLVars = (() => {
  const TOKEN = /(\\?)\{\{([^{}]+)\}\}/g;
  const keyOf = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');

  function readToken(inner) {
    if (!/^\s*[\p{L}\p{N}]/u.test(inner)) return null;
    const colon = inner.indexOf(':');
    if (colon > 0 && inner.includes('|', colon)) {
      const options = inner.slice(colon + 1).split('|').map((s) => s.trim()).filter(Boolean);
      return { name: inner.slice(0, colon).trim(), options, start: options[0] ?? '' };
    }
    const eq = inner.indexOf('=');
    if (colon > 0 && (eq < 0 || colon < eq)) return null;
    if (eq > 0) return { name: inner.slice(0, eq).trim(), options: null, start: inner.slice(eq + 1).trim() };
    return { name: inner.trim(), options: null, start: '' };
  }

  function list(body) {
    const found = new Map();
    for (const [, slash, inner] of body.matchAll(TOKEN)) {
      const v = !slash && readToken(inner);
      if (!v) continue;
      const key = keyOf(v.name);
      const seen = found.get(key);
      if (!seen) found.set(key, { key, ...v });
      else if (!seen.options && !seen.start && (v.options || v.start)) Object.assign(seen, { options: v.options, start: v.start });
    }
    return [...found.values()];
  }

  // Splits the body into plain text and variable pieces, so values are never re-read as variables.
  function pieces(body) {
    const out = [];
    let last = 0;
    for (const m of body.matchAll(TOKEN)) {
      const v = !m[1] && readToken(m[2]);
      if (!v && !m[1]) continue;
      if (m.index > last) out.push({ text: body.slice(last, m.index) });
      if (!v) { last = m.index + 1; continue; }       // drop the backslash, keep the braces
      out.push({ key: keyOf(v.name), name: v.name });
      last = m.index + m[0].length;
    }
    if (last < body.length) out.push({ text: body.slice(last) });
    return out;
  }

  const fill = (body, values) => pieces(body).map((p) => p.text ?? values[p.key] ?? '').join('');
  return { list, pieces, fill };
})();
if (typeof module !== 'undefined') module.exports = PLVars;
