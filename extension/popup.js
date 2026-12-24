// popup.js - settings + start/stop controls
const $ = (id) => document.getElementById(id);

async function getTab() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  return t;
}

async function load() {
  const s = await chrome.storage.local.get("cucat_cfg");
  const c = s.cucat_cfg || {};
  $.apiKey.value = c.apiKey || "";
  $.model.value = c.model || "gemini-1.5-flash";
  $.selQuestion.value = c.selQuestion || "";
  $.delayMin.value = c.delayMin != null ? c.delayMin : 700;
  $.delayMax.value = c.delayMax != null ? c.delayMax : 1400;
  $.ctrlNSubmit.checked = c.ctrlNSubmit !== false;
}

async function save() {
  const c = {
    apiKey: $.apiKey.value.trim(),
    model: $.model.value.trim() || "gemini-1.5-flash",
    selQuestion: $.selQuestion.value.trim(),
    delayMin: Math.max(0, parseInt($.delayMin.value, 10) || 0),
    delayMax: Math.max(0, parseInt($.delayMax.value, 10) || 0),
    ctrlNSubmit: $.ctrlNSubmit.checked,
  };
  await chrome.storage.local.set({ cucat_cfg: c });
  return c;
}

$.start.onclick = async () => {
  const c = await save();
  if (!c.apiKey) { $.status.textContent = "Enter a Gemini API key first."; return; }
  const t = await getTab();
  if (!t || t.url.startsWith("chrome")) { $.status.textContent = "Open the exam page first."; return; }
  try {
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] });
    await chrome.scripting.insertCSS({ target: { tabId: t.id }, files: ["styles.css"] });
    await chrome.tabs.sendMessage(t.id, { type: "START", config: c });
    $.status.textContent = "Started. Watch the exam tab (bottom-right overlay).";
  } catch (e) {
    $.status.textContent = "Error: " + e.message;
  }
};

$.stop.onclick = async () => {
  const t = await getTab();
  try { await chrome.tabs.sendMessage(t.id, { type: "STOP" }); $.status.textContent = "Stop sent."; }
  catch (e) { $.status.textContent = "Open the exam page first."; }
};

$.test.onclick = async () => {
  const t = await getTab();
  try { await chrome.tabs.sendMessage(t.id, { type: "TEST_SELECTORS" }); $.status.textContent = "Highlighted on page."; }
  catch (e) { $.status.textContent = "Open the exam page first."; }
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
