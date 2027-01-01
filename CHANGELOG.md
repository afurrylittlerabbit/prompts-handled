# Changelog

What changed for the person using it. Newest first.

## 2.1.0

January 1, 2027. Not in the Chrome Web Store yet. Tested on a stand-in for claude.ai with a fake Claude, not yet confirmed on the real site or with a real key.

**Your business is now a profile**
- A profile is one page that says how you do something: your business, your emails, your videos, your code, anything. You read it as normal headings and text, and you can change all of it.
- The businesses you saved became profiles. Every word is still there, and old backups still open.
- Any profile works with any prompt. Blanks such as your name and website still fill in, from the lines "Who signs:", "Website:" and "Business name:" on the page.

**Three ways to make one**
- Quick start: describe it or paste what you have. Claude asks up to three questions and writes the page.
- Interview me: Claude digs deeper, one question at a time. Skip a question, finish whenever you want, or leave and come back later.
- Write it yourself: no API key needed.
- Claude is told to use only what you gave it. An example on the page that isn't word for word yours is pointed out.

**Try it before you save**
- Ask for something you'd really use. Claude shows which parts could have come from anyone and asks about them, and your answers fix the page.
- Without an API key, Try it in chat puts your page and your request in the message box.
- Nothing goes into your prompts until you press Save. What you haven't finished waits under All profiles, also after a refresh.

**Hundreds of profiles**
- Folders, a search box, and the ones you used last on top.
- Prompts without blanks now say which profile goes with them.

**What gets sent**
- Claude now sees your whole profile when it writes or changes a prompt, including names and examples on it. Untick it on a prompt to leave it out. You'll be asked to agree to the new list.
- Claude no longer searches the web. It can open an address you give it.

**Restoring a backup**
- Add now also brings in a profile when you have another one with the same name. It gets "(from backup)" after its name.

## 2.0.0

January 1, 2027. Not in the Chrome Web Store yet. Tested on a stand-in for claude.ai with a fake Claude, not yet confirmed on the real site.

**One screen for each prompt**
- Fill it in, change it by chatting with Claude, edit it and use it in the same place. What you typed stays while you go back and forth.
- Undo and Redo for everything Claude changes.
- Unfinished prompts, and answers you typed, survive a refresh.

**Your business is in every prompt**
- "Voice" is now "business", with room for who signs, why people pick it, and facts to get right.
- It goes in front of every prompt, unless you untick it for that prompt.
- Fill in your business yourself, chat with Claude to do it, or mix the two. The form and the chat are side by side.
- Ask Claude to look your business up. It searches the web, fills in the boxes and shows which pages it used. You check it, and nothing is saved until you press Save. This needs your API key, and each search costs 1 cent on top of normal use.
- Claude now knows your business when it writes or changes a prompt. Who signs and your writing samples aren't sent, and nothing is when you untick the business. You'll be asked to agree to the new list of what gets sent.

**A new look**
- The colors now match digitalbeacon.one: near-black and warm off-white instead of teal, in light and in dark. The icon changed with them.
- What's selected has an outline, links are underlined, and the edges of buttons and boxes are easier to see.
- What Claude just changed is highlighted and underlined, instead of green. Amber is still your answer, red is still what was removed, and a dashed outline is still blank.
- Settings has a small link to Digital Beacon.

**Finding and using**
- A search box is ready as soon as it opens. Typing never runs a prompt anymore.
- It stops once at empty blanks, and when you typed another business's name.
- The next prompt replaces the last one in Claude's box, as long as you haven't added anything to it.
- A copy icon next to Put in chat copies the finished prompt, with your business and answers in it, so you can paste it anywhere.
- However many folders you have, only the folders scroll. New folder, Settings and the other options stay in place, and the list stays where you left it.

**Making prompts**
- Select words and press Make a blank. No codes to learn.
- Paste, drop a text file, or take what's in Claude's message box.

**Which Claude does the work**
- Haiku 5.5 is now one of the choices in Settings, and the standard one. It's fast and costs the least. If you picked another model yourself, that choice stays.

**Fixed**
- The example prompt wrote to your own business instead of your customer.
- Enter pressed twice could send the message.
- Changing a prompt erased the answers you had typed.
- Organize with Claude could send you to a button that isn't there anymore.

Prompts from 1.x are converted once. `{{Customer name}}` used to mean the business itself. In older prompts it becomes `{{Business name}}` if a voice was saved, and from now on it is an ordinary blank.

## 1.7.1

Handed in to the Chrome Web Store on December 31, 2026, as Unlisted.

- Naming a folder and pressing Enter closes the name box right away.
- Settings links to the privacy policy on digitalbeacon.one.
