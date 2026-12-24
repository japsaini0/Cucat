# Cucat Mock Auto-Solver (Chrome extension)

A study aid that **auto-solves mock Cucat aptitude / soft-skills exams** so you can
spend your third-year time on the actual subjects instead of clicking through a
practice test. It reads each question (text **or** image), asks **your logged-in
Gemini** (the same one you open with **Alt+G**) for the correct option, selects it
on the page, and presses **Next**.

> ⚠️ Built for **mock / practice** exams only.

---

## How it works (and why fullscreen stays)

You **do not** need a Gemini API key. The extension opens **gemini.google.com in a
hidden background tab** (the same account/session you're already logged into) and:

1. Extracts the question (text or image) from the exam page.
2. Pastes the question + the exact on-page options into Gemini (and attaches the
   image if the question is a picture).
3. Reads Gemini's answer back from that background tab.
4. Matches the answer to the real on-page option and clicks it.
5. Presses **Next**.

Crucially, the Gemini tab is **never activated or focused** — the exam tab stays
fullscreen and active the whole time. The extension only *scripts* the Gemini tab
in the background; it never switches to it or opens a new window.

---

## 1. Install (load unpacked)

1. `chrome://extensions` → enable **Developer mode**.
2. **Load unpacked** → select this `extension/` folder.
3. Pin the 🤖 icon.

Works in Chrome / Edge / Brave (Chromium MV3).

## 2. One-time setup

- Be **logged into gemini.google.com** in this Chrome profile (the background tab
  inherits your session — same as pressing Alt+G).
- No API key needed.

## 3. Run

1. Open your mock exam in its own tab and go fullscreen (**F11**).
2. Click the extension icon → **▶ Start**.
3. Watch the bottom-right overlay (step + answered count).
4. Everything runs in-page + hidden Gemini tab → fullscreen never breaks.
5. When done it auto-clicks **Submit**. You can also press **Ctrl+N** to submit
   (the extension intercepts it to click Submit first). **Esc** stops.

### Verify the Gemini connection
Click **Test Gemini** in the popup. It opens the background tab, sends a probe
("Reply with exactly the word: OK"), reads the reply, and shows it. If it works,
the solver will work.

---

## How the "bad optioning" problem is handled

You mentioned the exam sometimes labels options terribly — the picture says one
thing but the clickable options say stuff like `a) c` or `c) b`. This extension is
built to defeat that:

- It does **not** trust option letters (`a`, `b`, `c`…) — letters get shuffled.
- It sends Gemini **the exact on-page option texts** and asks for the **verbatim
  text** of the correct option.
- It **fuzzy-matches** that text back to the real clickable option and clicks it.

So whether the page shows `a) Paris / b) London` or scrambles to `a) c / b) a`,
the solver picks by **content**, not by label. Image-only options are handled by
sending the option images to Gemini and returning the option **number**.

---

## Advanced / tuning

Open the popup → **Advanced**:

| Setting | Purpose |
|---|---|
| **Question container (CSS)** | Force a selector for the question box. Leave blank for auto-detect. |
| **Delay min / max** | Randomized pause between actions (ms). |
| **Submit on Ctrl+N** | Intercept Ctrl+N to click Submit first. |
| **Gemini selectors** | Input / Send / Generating / Response CSS. Usually auto; tweak only if Gemini's UI changes. |

### Debugging selectors (no coding)
- **Highlight exam** → colors the exam page: green = question, blue = options,
  orange = Next, red = Submit.
- **Test Gemini** → confirms the background Gemini tab can be read.

---

## Files

| File | Role |
|---|---|
| `manifest.json` | MV3 config (adds `tabs` + gemini.google.com host perm) |
| `background.js` | Opens/manages the hidden Gemini tab, pastes + reads answers |
| `content.js` | Runs in the exam tab: extract → ask Gemini → click → Next |
| `popup.html` / `popup.js` / `popup.css` | Settings + Start/Stop |
| `styles.css` | In-page overlay + highlight outlines |

---

## Limitations / notes

- **Image questions**: the question picture is attached to Gemini's chat (best
  effort). If the exam serves images cross-origin without CORS, attachment may
  fail and the solver falls back to text only. Tell me and I can add a
  screenshot fallback.
- **Gemini UI changes**: the response/input selectors may need a tweak when Google
  updates Gemini. Use **Test Gemini** + the selector fields to adapt; or paste a
  screenshot and I'll adjust.
- **Multiple questions on one page**: auto-detected (answers all, then Submit).
  Set the question selector if it mis-detects.

## Privacy
Nothing leaves your browser except to Google's Gemini (to get the answer). No API
key, no external servers. The Gemini tab uses your existing login.
