// popup.js - settings + start/stop controls
const $ = (id) => document.getElementById(id);

const DEFAULTS = {
  input: 'div[contenteditable="true"]',
  send: 'button[aria-label*="Send" i], button[aria-label*="Submit" i]',
  generating: 'button[aria-label*="Stop" i], button[aria-label*="Cancel" i]',
  response:
    'div.model-response, .model-response, [data-message-author="model"], message-content, .response-content',
};

async function getTab() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  return t;
}

async function load() {
  const s = await chrome.storage.local.get("cucat_cfg");
  const c = s.cucat_cfg || {};
  $.selQuestion.value = c.selQuestion || "";
  $.delayMin.value = c.delayMin != null ? c.delayMin : 900;
  $.delayMax.value = c.delayMax != null ? c.delayMax : 1600;
  $.ctrlNSubmit.checked = c.ctrlNSubmit !== false;
  const g = c.geminiSel || {};
  $.gsel_input.value = g.input || DEFAULTS.input;
  $.gsel_send.value = g.send || DEFAULTS.send;
  $.gsel_gen.value = g.generating || DEFAULTS.generating;
  $.gsel_resp.value = g.response || DEFAULTS.response;
}

async function save() {
  const c = {
    selQuestion: $.selQuestion.value.trim(),
    delayMin: Math.max(0, parseInt($.delayMin.value, 10) || 0),
    delayMax: Math.max(0, parseInt($.delayMax.value, 10) || 0),
    ctrlNSubmit: $.ctrlNSubmit.checked,
    geminiSel: {
      input: $.gsel_input.value.trim(),
      send: $.gsel_send.value.trim(),
      generating: $.gsel_gen.value.trim(),
      response: $.gsel_resp.value.trim(),
    },
  };
  await chrome.storage.local.set({ cucat_cfg: c });
  return c;
}

async function sendToExam(type, payload) {
  const t = await getTab();
  if (!t || t.url.startsWith("chrome")) throw new Error("Open the exam page first.");
  await chrome.tabs.sendMessage(t.id, { type, ...(payload || {}) });
}

$.start.onclick = async () => {
  const c = await save();
  const t = await getTab();
  if (!t || t.url.startsWith("chrome")) { $.status.textContent = "Open the exam page first."; return; }
  try {
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] });
    await chrome.scripting.insertCSS({ target: { tabId: t.id }, files: ["styles.css"] });
    await chrome.tabs.sendMessage(t.id, { type: "START", config: c });
    // also start the hidden Gemini background tab via the service worker
    try { await chrome.runtime.sendMessage({ type: "START", config: c }); } catch (e) {}
    $.status.textContent = "Started. Watch the exam tab (bottom-right overlay).";
  } catch (e) {
    $.status.textContent = "Error: " + e.message;
  }
};

$.stop.onclick = async () => {
  try { await sendToExam("STOP"); } catch (e) { $.status.textContent = "Open the exam page first."; return; }
  try { await chrome.runtime.sendMessage({ type: "STOP" }); } catch (e) {}
  $.status.textContent = "Stop sent.";
};

$.test.onclick = async () => {
  try { await sendToExam("TEST_SELECTORS"); $.status.textContent = "Highlighted on exam page."; }
  catch (e) { $.status.textContent = "Open the exam page first."; }
};

$.testGemini.onclick = async () => {
  $.status.textContent = "Testing Gemini connection…";
  try {
    const r = await chrome.runtime.sendMessage({ type: "GEMINI_TEST" });
    if (r && r.error) $.status.textContent = "Gemini error: " + r.error;
    else $.status.textContent = "Gemini replied: “" + (r && r.text ? r.text.slice(0, 60) : "(empty)") + "”";
  } catch (e) {
    $.status.textContent = "Gemini error: " + e.message;
  }
};

// live status from the content script (relayed through background)
setInterval(async () => {
  const t = await getTab();
  if (!t) return;
  try {
    const r = await chrome.runtime.sendMessage({ type: "GET_STATUS" });
    if (r && r.text) $.status.textContent = r.text + (r.answered ? " (" + r.answered + ")" : "");
  } catch (e) {}
}, 1000);

load();
