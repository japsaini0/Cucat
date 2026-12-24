# Cucat Mock Auto-Solver (Chrome extension)

A study aid that **auto-solves mock Cucat aptitude / soft-skills exams** so you can
spend your third-year time on the actual subjects instead of clicking through a
practice test. It reads each question (text **or** image), asks **Google Gemini**
for the correct option, selects it on the page, and presses **Next**. At the end it
clicks **Submit** (and you can also press **Ctrl+N** to submit).

> ⚠️ Built for **mock / practice** exams only. The point is to save time on
> low-stakes practice, not to cheat on real graded tests.

---

## 1. Install (load unpacked)

1. Open `chrome://extensions`
2. Toggle **Developer mode** (top-right)
3. Click **Load unpacked** → select this `extension/` folder
4. Pin the 🤖 icon if you like

Works in Chrome / Edge / Brave (any Chromium MV3 browser).

## 2. Get a Gemini API key (free)

1. Go to https://aistudio.google.com/apikey
2. Create a key (free tier, includes vision)
3. Paste it into the extension popup → **Gemini API key**

## 3. Run

1. Open your mock exam **in its own tab** and go fullscreen (F11).
2. Click the extension icon, then **▶ Start**.
3. Watch the bottom-right overlay: it shows the current step and answered count.
4. The solver works **entirely in-page** — no popups, no new tabs — so fullscreen
   never breaks.
5. When all questions are done it auto-clicks **Submit**. You can also press
   **Ctrl+N** at any time to submit (the extension intercepts it to click Submit
   first). **Esc** stops the solver.

---

## How the "bad optioning" problem is handled

You mentioned the exam sometimes labels options terribly — the picture says one
thing but the clickable options say stuff like `a) c` or `c) b`. This extension is
built specifically to defeat that:

- It does **not** trust option letters (`a`, `b`, `c`…). Letters get shuffled, so a
  letter-based answer would be wrong half the time.
- Instead it sends Gemini **the exact on-page option texts** and asks it to return
  the **verbatim text** of the correct option.
- It then **fuzzy-matches** that text back to the real clickable option and clicks it.

So whether the page shows `a) Paris / b) London / c) Rome` or scrambles them to
`a) c / b) a / c) b`, the solver picks by **content**, not by label. Image-only
options are handled by sending the option images to Gemini and returning the option
**number**.

---

## Advanced / tuning

Open the extension popup → **Advanced / selectors**:

| Setting | Purpose |
|---|---|
| **Question container (CSS)** | Force a specific selector for the question box. Leave blank for auto-detect. |
| **Delay min / max** | Randomized pause between actions (ms) so it looks human and avoids rate limits. |
| **Submit on Ctrl+N** | Intercept Ctrl+N to click Submit before the new window opens. |

### Debugging selectors (no coding needed)

Click **Highlight** on the popup while the exam is open. The page gets colored
outlines: **green** = detected question, **blue** = detected options,
**orange** = Next button, **red** = Submit button. If something is missed, paste the
selector into the **Question container** field.

---

## Files

| File | Role |
|---|---|
| `manifest.json` | MV3 extension config |
| `background.js` | Calls Gemini, relays status (all network here) |
| `content.js` | Runs in the exam tab: extract → solve → click → Next |
| `popup.html` / `popup.js` / `popup.css` | Settings + Start/Stop |
| `styles.css` | In-page overlay + highlight outlines |

---

## FAQ

**It skipped a question.** Gemini returned an answer that didn't match any on-page
option (or the image couldn't be read). The question is left blank and it moves on.
Check the overlay log.

**Images come back blank.** The exam serves images cross-origin without CORS. The
extension tries canvas capture then a CORS fetch; if both fail it solves from text
only. Tell me and I can add a screenshot fallback.

**The Next button isn't detected.** Use **Highlight** to confirm, then give me the
button's text/selector (or a screenshot) and I'll adjust the matcher.

**Multiple questions on one page?** The extension auto-detects bulk mode (answers
all, then clicks Submit). If it mis-detects, set the question selector.

---

## Privacy

Your API key is stored **locally** in `chrome.storage.local` (never leaves your
browser except to Google's Gemini API). Questions/options are sent to Gemini to be
answered. Nothing is uploaded anywhere else.
