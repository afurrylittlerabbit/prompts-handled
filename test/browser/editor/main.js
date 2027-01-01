// A stand-in for Claude's message box that uses the same kind of editor (Tiptap, built on ProseMirror).
import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
window.sent = 0;
const Send = Extension.create({ name: 'send', priority: 1000, addKeyboardShortcuts: () => ({ Enter: () => { window.sent++; return true; } }) });
window.ed = new Editor({ element: document.querySelector('#slot'), content: '', autofocus: false, extensions: [StarterKit, Send], editorProps: { attributes: { class: 'box', 'data-testid': 'chat-input', 'aria-label': 'Write your prompt to Claude' } } });
window.lines = () => { const out = []; window.ed.state.doc.descendants((n) => { if (n.isTextblock) { out.push(n.textContent); return false; } }); return out; };
// Puts text in the way library.js asks for it.
window.put = (text) => new Promise((done) => {
  const id = String(Math.random()), got = (e) => { const d = JSON.parse(e.detail); if (d.id === id) { document.removeEventListener('prompt-library:result', got); done(d.result); } };
  document.addEventListener('prompt-library:result', got);
  document.dispatchEvent(new CustomEvent('prompt-library:insert', { detail: JSON.stringify({ id, text }) }));
});
