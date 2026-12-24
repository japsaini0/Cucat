# Cucat

A Chrome (MV3) extension that auto-solves **mock Cucat exams** as a practice and study aid.

> Built for **mock / practice** exams only.

## What it does

- Reads each question on the exam page, including image questions and image options.
- Asks your logged-in **gemini.google.com** for the answer, using a hidden background tab. No API key is needed.
- Matches Gemini's answer to the correct on-page option by content, so scrambled option letters don't matter.
- Clicks **Next** after each answer. At the end it opens a new tab and submits.
- Keeps the exam tab fullscreen. The Gemini tab is never activated.

## Repository layout

| Path | Contents |
|---|---|
| `extension/` | The Chrome extension (load this folder as unpacked) |
| `extension/README.md` | Install, setup, usage, and tuning guide |

## Quick start

1. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
2. Select the `extension/` folder.
3. Make sure you are logged into **gemini.google.com** in this Chrome profile.
4. Open the exam tab, go fullscreen (**F11**), then open the extension popup and click **Start**.

For details, see [`extension/README.md`](extension/README.md).

## Status

- Exam-site selectors are auto-detected for now. They will be tuned once an exam-page screenshot is available.

## Privacy

Question text and images are sent only to Google Gemini, through your own logged-in session. No external servers are used.
