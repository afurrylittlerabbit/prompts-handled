---
name: Prompts Handled
description: Your own prompts, with your business in them, one shortcut away.
colors:
  near-black: "#0e0e0e"
  near-black-hover: "#33322f"
  off-white: "#f4f2ed"
  ink: "#1a1917"
  stone: "#5f5d57"
  paper: "#ffffff"
  linen: "#f7f5f1"
  line: "rgba(26, 25, 23, 0.14)"
  edge: "#827f78"
  hover: "#ebe8e1"
  tint: "#f1eee8"
  amber-answer: "#ffe3a1"
  changed: "#e6e1d6"
  red-removed: "#fbe3df"
  brick: "#a92f1e"
  beacon-red: "#ff2d3f"
  dark-changed: "#34322d"
  dark-main: "#f4f2ed"
  dark-main-hover: "#ffffff"
  dark-on-main: "#0e0e0e"
  dark-ground: "#0e0e0e"
  dark-raised: "#131313"
  dark-ink: "#e8e6e1"
  dark-stone: "#a19f99"
  dark-line: "rgba(232, 230, 225, 0.12)"
  dark-edge: "#7a7872"
  dark-hover: "#262522"
  dark-tint: "#1c1b19"
typography:
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "18px"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  note:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  key:
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 600
rounded:
  mark: "4px"
  control: "8px"
  row: "10px"
  panel: "14px"
spacing:
  tight: "8px"
  group: "15px"
  pane: "20px"
components:
  button-main:
    backgroundColor: "{colors.near-black}"
    textColor: "{colors.off-white}"
    rounded: "{rounded.control}"
    padding: "6px 13px"
    height: "36px"
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "6px 13px"
    height: "36px"
  answer-mark:
    backgroundColor: "{colors.amber-answer}"
    rounded: "{rounded.mark}"
    padding: "1px 3px"
  row-selected:
    backgroundColor: "{colors.hover}"
    borderColor: "{colors.edge}"
    rounded: "{rounded.row}"
---

# Design System: Prompts Handled

## Overview
A quiet panel over someone else's page. The person is in the middle of a task in Claude, so the panel stays calm, shows the prompt as a document they can read, and always offers one next step.

**Key Characteristics:** the black and warm off-white of digitalbeacon.one, color used only for meaning, light and dark. Until the person picks light or dark, the panel follows the page underneath and the settings page follows the computer. Once picked, both wear it.

## Colors
Black and off-white do the work. Every color says something about the text it sits on. The dark colors are the website's own, and light is the same set turned around.

### Primary
- **Near-black** (#0e0e0e; off-white #f4f2ed in dark): the strongest contrast on the screen. Without a color of its own, each use has its own shape:
  - **Next step:** the one filled button. On hover it turns #33322f, or white in dark.
  - **Current selection:** a tinted ground and a thin edge all around, never the tint alone. A picked tab has heavier words and a bar under it. A picked model has a heavy edge.
  - **Keyboard focus:** a 2px ring with a gap. The gap is wider on a filled button, because the ring is the same color. In a message, the ring takes the color of the words.
  - **Links:** always underlined.

### Neutral
- **Paper** and **linen** (#0e0e0e and #131313 in dark): where the person types, and where they read.
- **Stone**: helper text.
- **Edge**: around everything that can be pressed or typed in. **Line** only divides, and is too faint for a control.

### Named Rules
**The Three Marks Rule.** Amber is the person's answer. A stone highlight with a solid underline is what Claude just changed. A dashed outline is a variable that is still empty. None of them is used for anything else.

**The One Red Rule.** The website's red (#ff2d3f) is only the filled-in blank inside the icon. The logo at the bottom right of home contains the icon, and the bar above the message box borrows that drawing, so the red is in the code exactly once, in the logo's mark in `library.js`, and nowhere else. Never a button, a link or a selection: pale red already means removed, and brick red means wrong or delete.

**The Contrast Rule.** Text at least 4.5:1 on every ground. Focus rings and the edges of controls at least 3:1. A test measures this in both modes.

## Typography
The system face, so the panel feels native on every computer. In the panel: 18 for titles, 16 in the search box, 15 for everything read or pressed, 13 for notes, 12 for key names. The settings page reads at 16, with a 24 heading.

## Layout
Home: 216px of folders, then the list. Only the folders scroll, with a bar that always shows when there are more. All prompts, New folder and the options below them never move. A prompt: 42% for filling in or chatting, 58% for the document. Panel at most 1080 by 740, in the middle of the window until it is dragged. At 760px and below the folders become a wrapping row and the two halves stack.

## Elevation & Depth
Flat inside. Only things that float cast a shadow: the panel, menus, questions, messages, and the bar above Claude's message box. A shadow doesn't show on black, so in dark, menus and questions have a clear edge as well.

## Shapes
Controls 8px, rows 10px, the panel 14px, marks 4px.

The icon is a near-black tile with off-white lines. Its one red piece is a filled-in blank.

The logo is the icon redrawn at 23px, then the name in the system face at 15, set tight: Prompts bold in ink, Handled regular in stone. In dark the tile turns off-white and its lines near-black, like the main button. The red stays. It is not a button or a link.

## Components
- **Main button:** filled near-black, off-white in dark, named for the next step. On a prompt it is always at the bottom right. Elsewhere it sits with what it acts on.
- **Rows:** title, then what the prompt asks for. The selected row is tinted, with a thin edge, and Enter uses it.
- **Document:** the finished prompt as it goes into the chat. Codes are never shown outside the text editor.
- **Choices:** the kinds of a profile and the ways to build one are buttons. A picked one has the tinted ground and a dark edge, and heavier words. Business, Persona and Brand voice can be picked together. Custom stands alone.
- **Ways to chat:** the same row of three small buttons above the chat of a profile and of a prompt. Once a prompt has tabs and the window is narrow, the row moves up beside them, and in the smallest windows it goes back under them.
- **Switch:** Dark mode, among the options below the folders. Off is an outlined track with an edge-colored thumb, on is filled near-black, off-white in dark. It shows the look on screen, also when nobody picked it. The way back to following Claude is in Settings.
- **Model button:** small and quiet, under the message box, so the box and Send stay as they are. On a new prompt it sits beside Write it for me. Its menu opens upward with three short rows: the name, its price mark and a check on the picked one.
- **Thinking level button:** right beside the model button, with the same look and the same kind of menu. It shows only the picked level. The menu has four short rows: Low, Medium, High and Max, a few words about speed and cost, and a check on the picked one. In a low window the two buttons stand under each other beside Send, so the message box keeps its width.
- **Type of prompt:** above the message box on a new prompt, and nowhere else. An outlined button with the picked name, and a short line that says when to pick it. Its list floats above the panel, so all seven fit in a narrow or low window: name, that same line, and a check on the picked one. Picking one puts the cursor back in the message box.
- **Card in the list:** one at a time, above the rows, for something worth doing once: the backup first, then a profile. It goes away once answered.
- **Backup line:** under Back up now and Restore. It says that automatic backup is on, or what is wrong with one underlined word that fixes it. Red only when it stopped by itself.
- **Bar above the message box:** 8px above Claude's box, at its right edge. Only our mark while nothing is typed. Then a grip, Add to library and Optimize, in 13px bold words, each 32px high. White, or black in dark, with a clear edge, because it sits on someone else's page. It never covers a window or menu of Claude's.
- **What the bar opens:** the library itself, never a card of its own. Our mark opens home, Add to library the prompt screen and Optimize the New prompt screen, both with the message in them. What happened is said in one line by the bar, with Undo.
- **Replace my message:** the main button on a prompt that came from the bar, as long as that message is still in Claude's box. With unsaved changes it says Save and replace my message.
- **Grip of the library:** the same dots as on the bar, at the left of the top bar on every screen. The empty part of the top bar drags it too. The grip always stays in the window, but half of the library can go off the right side or the bottom, so the chat behind it can be read on a laptop too. Pressing the grip twice puts it back in the middle. Where the two halves of a screen are stacked there is no grip.
- **Messages:** sit above the bottom buttons, never over them. Deleting a prompt, folder or profile offers Undo. Discarding unsaved work and removing the key ask first instead.

## Do's and Don'ts
### Do:
- **Do** keep filling in, changing and using a prompt on one screen.
- **Do** say what happens in plain words: variable, profile, put in chat.
### Don't:
- **Don't** show {{codes}} to someone who isn't editing the text.
- **Don't** let a single letter key run or insert a prompt.
- **Don't** put a second filled button beside the next step on a prompt.
