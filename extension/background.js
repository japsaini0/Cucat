// background.js - service worker
// Orchestrates a HIDDEN background gemini.google.com tab. The exam tab stays
// fullscreen/active the entire time; we never activate the Gemini tab, never open
// a window, and never call alert(). All Gemini interaction happens via
// chrome.scripting.executeScript on that background tab.

const DEFAULT_GEMINI_SEL = {
  input: 'div[contenteditable="true"]',
  send: 'button[aria-label*="Send" i], button[aria-label*="Submit" i]',
  generating: 'button[aria-label*="Stop" i], button[aria-label*="Cancel" i]',
  response:
    'div.model-response, .model-response, [data-message-author="model"], message-content, .response-content',
};

let lastStatus = { text: "Idle", answered: 0 };
let lastCfg = { geminiSel: DEFAULT_GEMINI_SEL };
let geminiTabId = null;
let geminiAskCount = 0;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* ---------------- messaging ---------------- */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "STATUS") {
    lastStatus = { text: msg.text || "…", answered: msg.answered || 0 };
    return;
  }
  if (msg.type === "GET_STATUS") {
    send(lastStatus);
    return;
  }
  if (msg.type === "START") {
    lastCfg = Object.assign({ geminiSel: DEFAULT_GEMINI_SEL }, msg.config || {});
    if (!lastCfg.geminiSel) lastCfg.geminiSel = DEFAULT_GEMINI_SEL;
    // pre-open the Gemini tab so the first question is fast
    ensureGeminiTab(lastCfg).catch(() => {});
    return;
  }
  if (msg.type === "STOP") {
    closeGeminiTab();
    return;
  }
  if (msg.type === "SOLVE_GEMINI") {
    solveViaGemini(msg.payload, lastCfg)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ error: e.message }));
    return true;
  }
  if (msg.type === "GEMINI_TEST") {
    handleGeminiTest(lastCfg)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ error: e.message }));
    return true;
  }
});

/* ---------------- Gemini tab lifecycle ---------------- */
async function ensureGeminiTab(cfg) {
  if (geminiTabId != null) {
    try {
      const t = await chrome.tabs.get(geminiTabId);
      if (t) return geminiTabId;
    } catch (e) {
      geminiTabId = null;
    }
  }
  // active:false -> the exam tab stays focused & fullscreen
  const tab = await chrome.tabs.create({ url: "https://gemini.google.com/", active: false });
  geminiTabId = tab.id;
  try { await chrome.tabs.update(geminiTabId, { autoDiscardable: false }); } catch (e) {}
  const ok = await waitForInput(20000);
  if (!ok) {
    throw new Error("Gemini tab didn't load. Are you logged into gemini.google.com in this profile?");
  }
  return geminiTabId;
}

async function waitForInput(timeout) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      const r = await chrome.scripting.executeScript({
        target: { tabId: geminiTabId },
        func: () => !!document.querySelector('div[contenteditable="true"], textarea, [role="textbox"]'),
      });
      if (r && r[0] && r[0].result) return true;
    } catch (e) {}
    await sleep(400);
  }
  return false;
}

// Start a fresh chat so previous questions don't bleed context.
async function newChat(cfg) {
  try {
    const r = await chrome.scripting.executeScript({
      target: { tabId: geminiTabId },
      func: () => {
        const b = [...document.querySelectorAll("button, a")].find((x) =>
          (x.getAttribute("aria-label") || x.textContent || "").match(/new chat/i)
        );
        if (b) { b.click(); return true; }
        return false;
      },
    });
    if (r && r[0] && r[0].result) {
      await sleep(900);
      await waitForInput(8000);
      return;
    }
  } catch (e) {}
  try {
    await chrome.tabs.update(geminiTabId, { url: "https://gemini.google.com/" });
    await waitForInput(10000);
  } catch (e) {}
}

function closeGeminiTab() {
  if (geminiTabId != null) {
    try { chrome.tabs.remove(geminiTabId); } catch (e) {}
    geminiTabId = null;
    geminiAskCount = 0;
  }
}

/* ---------------- solve via Gemini web UI ---------------- */
function buildPrompt(p) {
  const optHasImgs = (p.options || []).some(
    (o) => o.images && o.images.length && !(o.text && o.text.trim())
  );
  let s = "You are answering a multiple-choice exam question (practice / mock aid). ";
  if (optHasImgs) {
    s +=
      "The answer options are IMAGES shown below (numbered 1..N in the OPTIONS list). " +
      "Pick the correct one. Respond with ONLY the option NUMBER (1-based), nothing else.";
  } else {
    s +=
      "Below are the EXACT selectable answer options as they appear on the page. " +
      "Choose the single correct one. Respond with ONLY that option's exact text, copied " +
      "verbatim (no quotes, no letter/number prefix, no explanation). " +
      "If you can only determine a letter, respond with that single letter.";
  }
  if (p.questionText && p.questionText.trim()) s += "\n\nQUESTION TEXT:\n" + p.questionText.trim().slice(0, 6000);
  let opt = "";
  (p.options || []).forEach((o, i) => {
    opt += i + 1 + ". " + (o.text && o.text.trim() ? o.text.trim() : "[image option " + (i + 1) + "]") + "\n";
  });
  s += "\n\nOPTIONS:\n" + opt + "\nANSWER (verbatim option text, or option number):";
  return s;
}

async function solveViaGemini(payload, cfg) {
  const tabId = await ensureGeminiTab(cfg);
  if (geminiAskCount > 0) await newChat(cfg);
  geminiAskCount++;
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    func: geminiSolve,
    args: [
      {
        prompt: buildPrompt(payload),
        imageB64: payload.images && payload.images[0] && payload.images[0].b64,
        imageMime: payload.images && payload.images[0] && payload.images[0].mime,
        sel: cfg.geminiSel || DEFAULT_GEMINI_SEL,
      },
    ],
  });
  const ans = res && res[0] && res[0].result;
  return { answer: (ans && ans.answer) || "" };
}

async function handleGeminiTest(cfg) {
  const tabId = await ensureGeminiTab(cfg);
  await newChat(cfg);
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    func: geminiSolve,
    args: [{ prompt: "Reply with exactly the word: OK", imageB64: null, imageMime: null, sel: cfg.geminiSel || DEFAULT_GEMINI_SEL }],
  });
  const ans = res && res[0] && res[0].result;
  return { text: (ans && ans.answer) || "" };
}

/* ---------------- injected into the Gemini tab (self-contained) ---------------- */
async function geminiSolve(arg) {
  const { prompt, imageB64, imageMime, sel } = arg;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (s) => { try { return document.querySelector(s); } catch (e) { return null; } };
  const findBtn = (re) =>
    [...document.querySelectorAll("button, [role=button]")].find((b) =>
      (b.getAttribute("aria-label") || b.textContent || "").match(re)
    );

  function latestResponse() {
    const list =
      (sel.response ||
        "div.model-response, .model-response, [data-message-author=\"model\"], message-content, .response-content")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    let nodes = [];
    for (const s of list) {
      try { nodes = nodes.concat([...document.querySelectorAll(s)]); } catch (e) {}
    }
    if (!nodes.length) return "";
    const last = nodes[nodes.length - 1];
    return (last.innerText || last.textContent || "").trim();
  }

  function setInputValue(el, text) {
    el.focus();
    if (el.isContentEditable || el.tagName === "DIV") {
      el.innerText = text;
    } else {
      const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, text);
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  let input = q(sel.input) || q('div[contenteditable="true"]') || q("textarea") || q('[role="textbox"]');
  if (!input) throw new Error("Gemini input not found");
  input.focus();

  // attach the question image (best-effort)
  if (imageB64) {
    try {
      const fi = document.querySelector('input[type=file]');
      if (fi) {
        const resp = await fetch("data:" + (imageMime || "image/png") + ";base64," + imageB64);
        const blob = await resp.blob();
        const ext = (imageMime || "image/png").split("/")[1] || "png";
        const file = new File([blob], "question." + ext, { type: imageMime || "image/png" });
        const dt = new DataTransfer();
        dt.items.add(file);
        try { fi.files = dt.files; } catch (e) {}
        fi.dispatchEvent(new Event("change", { bubbles: true }));
        await wait(1000);
      }
    } catch (e) {}
  }

  setInputValue(input, prompt);
  await wait(400);

  const sendBtn = q(sel.send) || findBtn(/send|submit/i);
  if (sendBtn) sendBtn.click();
  else input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await wait(700);

  // wait for generation to finish, then read the latest model response
  const t0 = Date.now();
  let last = "";
  let stable = 0;
  while (Date.now() - t0 < 45000) {
    const gen = q(sel.generating) || findBtn(/stop|cancel/i);
    const txt = latestResponse();
    if (txt && txt === last) stable++;
    else { stable = 0; last = txt; }
    if (!gen && txt && txt.length > 1 && stable >= 2) return { answer: txt };
    await wait(500);
  }
  return { answer: last || "" };
}
