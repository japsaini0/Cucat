// content.js - Cucat Mock Auto-Solver
// Injected on demand into the exam tab. Extracts the question (text or image),
// asks Gemini (via background.js) for the correct OPTION TEXT, matches that text
// back to the real on-page option (this is what defeats the bad/scrambled option
// labeling), clicks it, then presses Next. Everything happens in-page so the
// exam tab never leaves fullscreen and never opens a popup/tab.

(function () {
  if (window.__cucatInjected) return;
  window.__cucatInjected = true;

  const APP = { running: false, stop: false, answered: 0, cfg: defaults(), lastSig: "" };

  /* ---------------- helpers ---------------- */
  function defaults() {
    return {
      model: "gemini-1.5-flash",
      selQuestion: "",
      delayMin: 700,
      delayMax: 1400,
      ctrlNSubmit: true,
      maxImages: 4,
    };
  }
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  function rand(a, b) { return Math.floor(a + Math.random() * (b - a)); }
  function normWs(s) { return (s || "").replace(/\s+/g, " ").trim(); }
  function norm(s) {
    return (s || "").toLowerCase().replace(/[.,;:()"'’`\-_]/g, "").replace(/\s+/g, " ").trim();
  }
  function notHidden(el) {
    if (!el) return false;
    const s = getComputedStyle(el);
    return s.display !== "none" && s.visibility !== "hidden";
  }
  function isDisplayed(el) {
    if (!el || !notHidden(el)) return false;
    if (parseFloat(getComputedStyle(el).opacity) <= 0) return false;
    return el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  }

  /* ---------------- overlay UI ---------------- */
  let overlay;
  function buildOverlay() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.id = "cucat-overlay";
    overlay.innerHTML =
      '<div class="cucat-head">🤖 Cucat Auto-Solver <span id="cucat-count">0</span></div>' +
      '<div id="cucat-status">Idle</div>' +
      '<div id="cucat-log"></div>' +
      '<button id="cucat-stop" type="button">Stop</button>';
    document.documentElement.appendChild(overlay);
    overlay.querySelector("#cucat-stop").addEventListener("click", requestStop);
  }
  function setStatus(msg) {
    if (overlay) overlay.querySelector("#cucat-status").textContent = msg;
    pushStatus(msg);
  }
  function setCount(n) {
    if (overlay) overlay.querySelector("#cucat-count").textContent = n;
  }
  function log(msg) {
    if (!overlay) return;
    const l = overlay.querySelector("#cucat-log");
    const line = document.createElement("div");
    line.textContent = "• " + msg;
    l.prepend(line);
    while (l.childNodes.length > 8) l.removeChild(l.lastChild);
  }
  function pushStatus(msg) {
    try { chrome.runtime.sendMessage({ type: "STATUS", text: msg, answered: APP.answered }); } catch (e) {}
  }

  /* ---------------- image helpers ---------------- */
  function canvasData(img) {
    return new Promise((res) => {
      try {
        const max = 1024;
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) return res(null);
        const sc = Math.min(1, max / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * sc));
        const ch = Math.max(1, Math.round(h * sc));
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        const ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0, cw, ch);
        const durl = cv.toDataURL("image/jpeg", 0.85);
        res({ mime: "image/jpeg", b64: durl.split(",")[1] });
      } catch (e) { res(null); }
    });
  }
  function blobToB64(blob) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res((fr.result.split(",")[1]));
      fr.onerror = rej;
      fr.readAsDataURL(blob);
    });
  }
  async function processImage(img) {
    const c = await canvasData(img);
    if (c) return c;
    try {
      const r = await fetch(img.src, { mode: "cors" });
      const blob = await r.blob();
      const b64 = await blobToB64(blob);
      return { mime: blob.type || "image/jpeg", b64 };
    } catch (e) { return null; }
  }
  async function getImagesIn(zone, excludeSrc) {
    if (!zone) return [];
    const out = [];
    for (const im of zone.querySelectorAll("img")) {
      if (excludeSrc && excludeSrc.has(im.src)) continue;
      if (!notHidden(im)) continue;
      const d = await processImage(im);
      if (d) out.push(d);
    }
    return out;
  }

  /* ---------------- option extraction ---------------- */
  function closestLabel(inp) {
    if (inp.id) {
      const l = document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(inp.id) : inp.id) + '"]');
      if (l) return l;
    }
    if (inp.labels && inp.labels.length) return inp.labels[0];
    let p = inp.parentElement;
    while (p) {
      if (p.tagName === "LABEL") return p;
      p = p.parentElement;
    }
    return null;
  }
  function getOptionText(inp) {
    let t = "";
    const l = closestLabel(inp);
    if (l) t = l.textContent;
    if (!normWs(t)) t = inp.getAttribute("aria-label") || inp.value || "";
    return normWs(t);
  }
  function clickInput(inp) {
    try {
      inp.click();
      inp.checked = true;
      inp.dispatchEvent(new Event("click", { bubbles: true }));
      inp.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (e) {}
    const lab = closestLabel(inp);
    if (lab) try { lab.click(); } catch (e) {}
  }
  function clickEl(el) {
    try {
      el.click();
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    } catch (e) {}
  }

  function getOptions(qBlock) {
    const inputs = Array.from(
      qBlock.querySelectorAll('input[type=radio]:not([disabled]), input[type=checkbox]:not([disabled])')
    ).filter(notHidden);
    if (inputs.length) {
      return inputs.map((inp) => ({
        el: inp,
        text: getOptionText(inp),
        images: [],
        click: () => clickInput(inp),
      }));
    }
    const clickables = Array.from(
      qBlock.querySelectorAll('[role=radio],[role=option],button,.option,.choice,.ans,.answer,li')
    ).filter((el) => isDisplayed(el) && normWs(el.textContent));
    if (clickables.length >= 2) {
      return clickables.map((el) => ({
        el,
        text: normWs(el.textContent),
        images: [],
        click: () => clickEl(el),
      }));
    }
    return [];
  }

  function getQuestionText(qBlock) {
    const clone = qBlock.cloneNode(true);
    clone.querySelectorAll(
      'input, label, [role=radio],[role=option],.option,.choice,.ans,.answer, button, img'
    ).forEach((n) => n.remove());
    return normWs(clone.textContent).slice(0, 6000);
  }

  /* ---------------- locate question / buttons ---------------- */
  function firstVisibleInput() {
    return Array.from(
      document.querySelectorAll('input[type=radio]:not([disabled]), input[type=checkbox]:not([disabled])')
    ).find(notHidden);
  }
  function locateQuestion() {
    if (APP.cfg.selQuestion) {
      const e = document.querySelector(APP.cfg.selQuestion);
      if (e && notHidden(e)) return e;
    }
    const inp = firstVisibleInput();
    if (inp) {
      let el = inp;
      while (el && el !== document.body) {
        if (el.querySelectorAll('input[type=radio],input[type=checkbox]').length >= 2) return el;
        el = el.parentElement;
      }
      return inp.closest("form") || inp.parentElement;
    }
    const opts = document.querySelectorAll('[role=radio],[role=option],.option,.choice,.ans,.answer');
    if (opts.length >= 2) {
      let el = opts[0];
      while (el && el !== document.body) {
        if (el.querySelectorAll('[role=radio],[role=option],.option,.choice,.ans,.answer').length >= 2) return el;
        el = el.parentElement;
      }
      return opts[0].parentElement;
    }
    return null;
  }
  function allButtons() {
    return Array.from(
      document.querySelectorAll('button, a[href], input[type=button], input[type=submit], [role=button]')
    ).filter(isDisplayed);
  }
  function btnText(b) {
    return normWs(b.textContent || b.value || b.getAttribute("aria-label") || "");
  }
  function findNextButton() {
    return allButtons().find((b) => /next|continue|proceed|forward|save\s*&\s*next/i.test(btnText(b)));
  }
  function findSubmitButton() {
    return allButtons().find((b) => /submit|finish|end\s*test|end\s*quiz|complete|done/i.test(btnText(b)));
  }
  function questionSignature(qBlock) {
    const opts = getOptions(qBlock);
    return norm(getQuestionText(qBlock)) + "||" + opts.map((o) => norm(o.text)).join("|");
  }

  /* ---------------- answer matching ---------------- */
  function similarity(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.includes(b) || b.includes(a)) return 0.92;
    const A = a.split(/\s+/), B = b.split(/\s+/);
    const setB = new Set(B);
    let common = 0;
    A.forEach((t) => { if (setB.has(t)) common++; });
    const union = new Set([...A, ...B]).size;
    return common / (union || 1);
  }
  function matchAnswer(ans, opts) {
    const a = (ans || "").trim();
    if (/^\d+$/.test(a)) {
      const i = parseInt(a, 10) - 1;
      if (i >= 0 && i < opts.length) return i;
    }
    if (/^[a-z]$/i.test(a)) {
      const i = a.toLowerCase().charCodeAt(0) - 97;
      if (i >= 0 && i < opts.length) return i;
    }
    let best = -1, bestScore = 0;
    opts.forEach((o, i) => {
      const s = similarity(a, o.text);
      if (s > bestScore) { bestScore = s; best = i; }
    });
    return bestScore >= 0.45 ? best : -1;
  }

  /* ---------------- core solve ---------------- */
  async function solveCurrentQuestion(qBlock) {
    const opts = getOptions(qBlock);
    if (!opts.length) { setStatus("No options found"); return false; }

    const optSrc = new Set();
    for (const o of opts) {
      o.images = await getImagesIn(closestLabel(o.el) || o.el, null);
      o.images.forEach((im) => {});
      const zone = closestLabel(o.el) || o.el;
      zone.querySelectorAll("img").forEach((im) => optSrc.add(im.src));
    }

    const qText = getQuestionText(qBlock);
    const qImgs = await getImagesIn(qBlock, optSrc);

    setStatus("Asking Gemini… (Q" + (APP.answered + 1) + ")");
    let ans;
    try {
      const r = await chrome.runtime.sendMessage({
        type: "SOLVE",
        payload: {
          model: APP.cfg.model,
          questionText: qText,
          images: qImgs,
          options: opts.map((o) => ({ text: o.text, images: o.images })),
          maxImages: APP.cfg.maxImages,
        },
      });
      if (!r) throw new Error("No response from background (is the popup open / key set?)");
      if (r.error) throw new Error(r.error);
      ans = r.answer;
    } catch (e) {
      log("AI error: " + e.message);
      setStatus("AI error — skipping");
      return "skip";
    }
    if (!ans) { log("Empty answer — skipping"); return "skip"; }
    log("AI → " + ans.slice(0, 70));

    const idx = matchAnswer(ans, opts);
    if (idx < 0) { log("No on-page option matched the answer"); setStatus("No match — skipping"); return "skip"; }
    opts[idx].click();
    setStatus("Selected option " + (idx + 1) + "/" + opts.length);
    return true;
  }

  /* ---------------- navigation ---------------- */
  async function waitForChange(oldSig) {
    const t = Date.now();
    while (Date.now() - t < 9000) {
      const q = locateQuestion();
      if (!q) return true; // question gone (submitted / results)
      if (questionSignature(q) !== oldSig) return true;
      await sleep(300);
    }
    return false;
  }
  async function advance(oldSig) {
    const next = findNextButton();
    if (next) {
      clickEl(next);
      const changed = await waitForChange(oldSig);
      return changed ? "next" : "unchanged";
    }
    const sub = findSubmitButton();
    if (sub) { clickEl(sub); return "submit"; }
    return "none";
  }

  /* ---------------- run loops ---------------- */
  async function runSequential() {
    let guard = 0;
    while (APP.running && !APP.stop) {
      if (guard++ > 500) { setStatus("Safety cap reached"); break; }
      const q = locateQuestion();
      if (!q) { setStatus("No question found — stopping"); break; }
      const sig = questionSignature(q);
      const res = await solveCurrentQuestion(q);
      if (res === false) break;
      if (res !== "skip") { APP.answered++; setCount(APP.answered); }
      else { log("Skipped Q" + (APP.answered + 1)); }

      const adv = await advance(sig);
      if (adv === "submit") { setStatus("✅ Submitted"); break; }
      if (adv === "none") {
        const sub = findSubmitButton();
        if (sub) { clickEl(sub); setStatus("✅ Submitted (final)"); break; }
        setStatus("No Next / Submit — stopping"); break;
      }
      if (adv === "unchanged") {
        // clicked Next but page didn't change → treat as last question
        const sub = findSubmitButton();
        if (sub) { clickEl(sub); setStatus("✅ Submitted (last)"); break; }
        setStatus("Last question reached — stopping"); break;
      }
      await sleep(rand(APP.cfg.delayMin, APP.cfg.delayMax));
    }
  }

  async function runBulk() {
    let blocks = APP.cfg.selQuestion
      ? Array.from(document.querySelectorAll(APP.cfg.selQuestion)).filter(notHidden)
      : findAllQuestionBlocks();
    if (!blocks.length) return runSequential();
    for (let i = 0; i < blocks.length && APP.running && !APP.stop; i++) {
      await solveCurrentQuestion(blocks[i]);
      APP.answered++; setCount(APP.answered);
      await sleep(rand(APP.cfg.delayMin, APP.cfg.delayMax));
    }
    const sub = findSubmitButton();
    if (sub) { clickEl(sub); setStatus("✅ Bulk done / submitted"); }
    else setStatus("Bulk done (no submit button found)");
  }

  function findAllQuestionBlocks() {
    const groups = {};
    document.querySelectorAll('input[type=radio]:not([disabled]),input[type=checkbox]:not([disabled])').forEach((inp) => {
      if (!inp.name) return;
      (groups[inp.name] = groups[inp.name] || []).push(inp);
    });
    const blocks = [];
    Object.values(groups).forEach((arr) => {
      if (arr.length < 2) return;
      let el = arr[0];
      while (el && el !== document.body) {
        if (el.querySelectorAll('input[type=radio],input[type=checkbox]').length === arr.length) {
          blocks.push(el); break;
        }
        el = el.parentElement;
      }
    });
    return blocks;
  }

  function decideMode() {
    if (APP.cfg.selQuestion && document.querySelectorAll(APP.cfg.selQuestion).length > 1) return runBulk();
    const names = new Set(
      Array.from(document.querySelectorAll('input[type=radio]:not([disabled]),input[type=checkbox]:not([disabled])'))
        .map((i) => i.name).filter(Boolean)
    );
    if (names.size > 1) return runBulk();
    return runSequential();
  }

  function start() {
    if (APP.running) return;
    APP.running = true; APP.stop = false; APP.answered = 0;
    buildOverlay(); setCount(0); setStatus("Starting…");
    decideMode().then(finish);
  }
  function requestStop() { APP.stop = true; APP.running = false; setStatus("Stopping…"); }
  function finish() {
    APP.running = false;
    pushStatus("finished");
    log("Finished. Answered " + APP.answered + " questions.");
  }

  /* ---------------- selector highlighting (debug) ---------------- */
  function clearHighlights() {
    document.querySelectorAll(".cucat-hl-q,.cucat-hl-opt,.cucat-hl-next,.cucat-hl-sub")
      .forEach((e) => e.classList.remove("cucat-hl-q", "cucat-hl-opt", "cucat-hl-next", "cucat-hl-sub"));
  }
  function mark(el, cls) { if (el && notHidden(el)) el.classList.add(cls); }
  function testSelectors() {
    clearHighlights();
    const q = locateQuestion();
    if (q) mark(q, "cucat-hl-q");
    if (q) getOptions(q).forEach((o) => mark(o.el, "cucat-hl-opt"));
    mark(findNextButton(), "cucat-hl-next");
    mark(findSubmitButton(), "cucat-hl-sub");
    pushStatus("Highlighted options on page (green=Q, blue=options, orange=Next, red=Submit)");
  }

  /* ---------------- key handling (Ctrl+N submit, Esc stop) ---------------- */
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === "n" || e.key === "N")) {
      if (APP.running && APP.cfg.ctrlNSubmit) {
        const sub = findSubmitButton();
        if (sub) { try { e.preventDefault(); } catch (_) {} clickEl(sub); setStatus("Ctrl+N → submitted"); }
      }
    }
    if (e.key === "Escape" && APP.running) requestStop();
  }, true);

  /* ---------------- messaging ---------------- */
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "START") { APP.cfg = Object.assign(defaults(), msg.config || {}); start(); }
    else if (msg.type === "STOP") { requestStop(); }
    else if (msg.type === "TEST_SELECTORS") { testSelectors(); }
  });
})();
