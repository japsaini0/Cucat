// background.js - service worker
// Talks to Google Gemini and relays status. All network calls happen here so the
// exam page never opens a tab/popup (keeps fullscreen intact).

let lastStatus = { text: "Idle", answered: 0 };

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "STATUS") {
    lastStatus = { text: msg.text || "…", answered: msg.answered || 0 };
    return;
  }
  if (msg.type === "GET_STATUS") {
    send(lastStatus);
    return;
  }
  if (msg.type === "SOLVE") {
    handleSolve(msg.payload)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ error: e.message }));
    return true; // keep channel open for async response
  }
});

async function getApiKey() {
  const s = await chrome.storage.local.get("cucat_cfg");
  return s.cucat_cfg && s.cucat_cfg.apiKey;
}

function buildParts(p) {
  const parts = [];
  const optHasImages = (p.options || []).some(
    (o) => (o.images && o.images.length) && !(o.text && o.text.trim())
  );

  let instr =
    "You are answering a multiple-choice exam question (this is a practice / mock exam aid). ";
  if (optHasImages) {
    instr +=
      "The answer options are IMAGES shown below (numbered 1..N in the OPTIONS list). " +
      "Pick the correct option. Respond with ONLY the option NUMBER (1-based), and nothing else.";
  } else {
    instr +=
      "Below are the EXACT selectable answer options as they appear on the page. " +
      "Choose the single correct one. Respond with ONLY that option's exact text, copied " +
      "verbatim (no quotes, no letter/number prefix, no explanation). " +
      "If you can only determine a letter, respond with that single letter.";
  }
  parts.push({ text: instr });

  if (p.questionText && p.questionText.trim()) {
    parts.push({ text: "QUESTION TEXT:\n" + p.questionText.trim().slice(0, 6000) });
  }

  (p.images || [])
    .slice(0, p.maxImages || 4)
    .forEach((im) => {
      if (im && im.b64) parts.push({ inline_data: { mime_type: im.mime, data: im.b64 } });
    });

  let optList = "";
  (p.options || []).forEach((o, i) => {
    const t = o.text && o.text.trim() ? o.text.trim() : "[image option " + (i + 1) + "]";
    optList += i + 1 + ". " + t + "\n";
    (o.images || []).slice(0, 1).forEach((im) => {
      if (im && im.b64) parts.push({ inline_data: { mime_type: im.mime, data: im.b64 } });
    });
  });

  parts.push({
    text: "OPTIONS:\n" + optList + "\nANSWER (verbatim option text, or option number):",
  });
  return parts;
}

async function handleSolve(payload) {
  const key = await getApiKey();
  if (!key) throw new Error("No Gemini API key set. Open the extension popup and paste one.");
  const model = payload.model || "gemini-1.5-flash";
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) +
    ":generateContent?key=" +
    encodeURIComponent(key);

  const body = {
    contents: [{ role: "user", parts: buildParts(payload) }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 256, topP: 1, topK: 1 },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("Gemini HTTP " + res.status + ": " + t.slice(0, 220));
  }

  const data = await res.json();
  const cand = data && data.candidates && data.candidates[0];
  if (!cand || !cand.content) {
    if (cand && cand.finishReason === "SAFETY") throw new Error("Gemini blocked the response (safety).");
    throw new Error("Gemini returned no answer.");
  }
  const answer = cand.content.parts
    .map((p) => p.text || "")
    .join("")
    .trim();
  return { answer };
}
