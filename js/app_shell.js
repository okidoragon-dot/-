/* MIDNIGHT CALENDAR ARENA: the home-screen app (PWA) shell. Only the app build's index.html loads this file (tools/build_pwa.py
   adds <script src="js/app_shell.js" defer> to its head); the published web page and the project page never do. See docs/PWA.md.

   - registers ./sw.js (scope ./) where a service worker can run (navigator.serviceWorker, read inside try: Firefox with cookies
     blocked throws; https, or http on localhost) and asks once per start for persistent storage (navigator.storage.persist())
   - a new version waiting: the first row of SETTINGS says 「新しいバージョンがあります」 + 「更新」, the HOME gear gets a red dot,
     and HOME tells it once with a two-line notice (taps go through it; it gives way at once to the game's own toast, a sheet or
     another screen). The row never appears while SETTINGS is on screen, only as it opens. Nothing floats over the game's buttons (a
     bottom banner did, and covered PRESS START, LIVE START, the MOON DRAW rows ...). 「更新」 stops a running 「オフライン用に
     すべて保存」, lets the new version take over, and the page reloads once it has. A reload never starts while a battle or a
     song is on. Closing the app and opening it again also starts the new version.
   - SETTINGS gets an 「アプリ」 block (inserted at run time before 「セーブデータを消す」, index.html is not changed): on iPhone /
     iPad outside the app first the hint to add it to the home screen, then 「オフライン用にすべて保存」 with progress and the
     storage estimate (refreshed after the install and each time SETTINGS opens). Where no service worker can run, the block says
     「この環境ではオフライン保存を使えません」 and the button is off.
   - a phone held sideways shows 「縦向きでお楽しみください」 (iOS cannot lock the orientation): only when the DEVICE is turned
     (screen.orientation / window.orientation), never because a keyboard made the page short, never while a text field has focus.
   App-only state stays in memory: no localStorage, sessionStorage, IndexedDB or cookies. */
(function () {
  var N = window.navigator, SW = null;
  try { SW = N.serviceWorker || null; } catch (e) { SW = null; }   /* SecurityError in Firefox with cookies blocked */
  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var OFF = !SW || !(location.protocol === "https:" || (location.protocol === "http:" && LOCAL));   /* no offline storage here */

  /* screens where a banner may show and a reload may happen (app.js SCR); every other screen is a battle, a song, a scene */
  var CALM = { title: 1, menu: 1, stages: 1, gallery: 1, songs: 1, settings: 1, draw: 1, chars: 1, chr: 1, mission: 1 };
  /* the game's sheets, dialogs and the picture viewer (index.html: .sheet = #tSheet #hSheet #dpause, .nsheet, .dwsheet,
     .ss-sheet, .lv-sheet, #viewer) */
  var MODAL = ".sheet,.nsheet,.dwsheet,.ss-sheet,.lv-sheet,#viewer,[role=dialog],[aria-modal=true]";
  var REG = null, WAIT = null, ASKED = false, NEWER = false, TOLD = false, RELOADING = false, HAD = false;
  var RUN = false, LAST = null, CHECKED = Date.now(), TICK = 0, PREP = false, FAIL = "", PEND = 0, EST = 0;
  var SEEN = 0, DOG = 0;   /* the last progress of a running 「すべて保存」, and its watchdog */
  var FREE = 0;   /* since when HOME has been free (no sheet, not 鑑賞): the update toast waits for 2 s of it */
  try { HAD = !!(SW && SW.controller); } catch (e) {}

  function $(id) { return document.getElementById(id); }
  function app() { return window.__app || null; }
  function cur() { var a = app(); try { return a && a.cur ? a.cur() : "title"; } catch (e) { return "title"; } }
  function calm() { return CALM[cur()] === 1; }
  function se(k) { var a = app(); try { if (a && a.se) a.se(k); } catch (e) {} }
  function toast(main, sub, ms) {
    var a = app();
    try { if (a && a.toast) { a.toast(main, sub, ms); return; } } catch (e) {}
    var t = box();
    t.textContent = main; t.className = ""; t.hidden = false;
    clearTimeout(t._t); clearInterval(t._w); t._w = 0;
    t._t = setTimeout(function () { t.hidden = true; }, ms || 1800);
  }
  function box() {
    var t = $("apxToast");
    if (!t) {
      t = document.createElement("div"); t.id = "apxToast"; t.setAttribute("role", "status"); t.setAttribute("aria-live", "polite");
      ($("app") || document.body).appendChild(t);
    }
    return t;
  }
  function notice(main, sub, ms) {   /* two lines, each kept whole (the game's toast would break 「設定から」 in two) */
    var t = box(), g = $("toast");
    t.innerHTML = "<b></b><small></small>";
    t.firstChild.textContent = main; t.lastChild.textContent = sub;
    t.className = "two"; t.hidden = false;
    clearTimeout(t._t); clearInterval(t._w);
    t._t = setTimeout(function () { t.hidden = true; t.className = ""; clearInterval(t._w); t._w = 0; }, ms || 1800);
    /* it gives way at once to the game's own toast (same place: a tap's answer must not be hidden under it), a sheet or another
       screen */
    t._w = setInterval(hush, 150);
    if (g && !t._mo && window.MutationObserver) {
      t._mo = new MutationObserver(hush);
      t._mo.observe(g, { attributes: true, attributeFilter: ["hidden"], childList: true });
    }
  }
  function hush() {
    var t = $("apxToast");
    if (!t || t.hidden || t.className !== "two") return;
    if (cur() === "menu" && !busy() && !modal() && !viewing() && document.visibilityState !== "hidden") return;
    clearTimeout(t._t); clearInterval(t._w); t._w = 0;
    t.hidden = true; t.className = "";
  }
  function mb(n) { n = (n || 0) / 1048576; return (n < 10 ? n.toFixed(1) : Math.round(n)) + " MB"; }
  function size(n) { return n >= 1073741824 ? (n / 1073741824).toFixed(1) + " GB" : mb(n); }
  function ios() { return /iPad|iPhone|iPod/.test(N.userAgent) || (N.platform === "MacIntel" && N.maxTouchPoints > 1); }
  function standalone() {
    try { if (N.standalone === true || window.matchMedia("(display-mode: standalone)").matches) return true; } catch (e) {}
    return false;
  }
  function ctl() { try { return SW ? SW.controller : null; } catch (e) { return null; } }
  function modal() {
    var l = document.querySelectorAll(MODAL), i;
    for (i = 0; i < l.length; i++) if (!l[i].hidden && l[i].getClientRects().length) return true;
    return false;
  }

  /* ---------- look (the SETTINGS panel reuses index.html's .xf / .xfb / .xfm / .xfh) ---------- */
  var CSS =
    "#apxDot{position:absolute;right:-2px;top:-2px;width:9px;height:9px;border-radius:50%;background:#ff2d55;" +
    "box-shadow:0 0 6px #ff2d55;pointer-events:none}" +
    ".apxu{flex:none;display:flex;align-items:center;gap:10px;margin:0;padding:6px 6px 6px 12px;background:rgba(255,45,85,.12);" +
    "box-shadow:inset 2px 0 0 #ff2d55,inset 0 0 0 1px rgba(255,45,85,.3)}.apxu[hidden]{display:none}" +
    ".apxu span{flex:1;min-width:0;font-size:13px;font-weight:900;line-height:1.4;color:#f4f1ea;word-break:keep-all;overflow-wrap:anywhere}" +
    ".apxu button{flex:none;min-height:44px;padding:0 20px;font-weight:900;font-size:14px;color:#120c06;background:var(--g2,#d9b46a);" +
    "clip-path:polygon(7px 0,100% 0,calc(100% - 7px) 100%,0 100%)}.apxu button:disabled{opacity:.5}" +
    ".apx .apxh{margin:0;font-size:12.5px;font-weight:900;letter-spacing:.06em;color:var(--mute,#a49eb2)}" +
    ".apx .xfh:empty{display:none}" +
    ".apx .apxi{margin:0;padding:8px 10px;font-size:12.5px;font-weight:700;line-height:1.6;color:#f4f1ea;background:rgba(217,180,106,.12);" +
    "box-shadow:inset 2px 0 0 var(--g2,#d9b46a)}.apx .apxi:empty{display:none}" +
    "#apxToast{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);z-index:150;padding:12px 22px;background:#000;" +
    "font-weight:900;font-size:15px;text-align:center;pointer-events:none;border-bottom:3px solid var(--g2,#d9b46a);max-width:calc(100% - 24px)}" +
    "#apxToast[hidden]{display:none}" +
    "#apxToast.two{padding:11px 20px 12px;animation:apxIn .25s ease-out}" +
    "#apxToast.two b{display:block;font-size:16px;line-height:1.35;white-space:nowrap}" +
    "#apxToast.two small{display:block;margin-top:3px;font-size:12.5px;font-weight:700;line-height:1.35;color:#cfcbd8;white-space:nowrap}" +
    "@keyframes apxIn{from{opacity:0;transform:translate(-50%,-50%) scale(1.12)}to{opacity:1;transform:translate(-50%,-50%)}}" +
    "#apxRot{display:none}" +
    "#apxRot.on{position:fixed;inset:0;z-index:400;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;" +
    "background:rgba(8,7,11,.96);color:#f4f1ea;text-align:center}" +
    "#apxRot svg{width:46px;height:46px;fill:none;stroke:var(--g2,#d9b46a);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}" +
    "#apxRot p{margin:0;font-size:15px;font-weight:900;letter-spacing:.08em}";

  function style() {
    var s = document.createElement("style");
    s.id = "apxCss"; s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ---------- 縦向き ---------- */
  function sideways() {   /* the device itself is turned (not the page: an on-screen keyboard makes the page short and wide) */
    try { var o = screen.orientation; if (o && typeof o.type === "string") return o.type.indexOf("landscape") === 0; } catch (e) {}
    if (typeof window.orientation === "number") return Math.abs(window.orientation) === 90;
    return window.innerWidth > window.innerHeight && window.innerHeight <= 520;
  }
  function typing() {
    var a = document.activeElement;
    if (!a) return false;
    if (a.isContentEditable || a.tagName === "TEXTAREA" || a.tagName === "SELECT") return true;
    return a.tagName === "INPUT" && !/^(button|checkbox|radio|range|submit|reset|file|color|image|hidden)$/i.test(a.type || "");
  }
  function coarse() { try { return window.matchMedia("(pointer:coarse)").matches; } catch (e) { return false; } }
  function turn() {
    var d = $("apxRot");
    if (!d) return;
    var on = coarse() && sideways() && window.innerHeight <= 520 && !typing();
    if (d.classList.contains("on") !== on) d.classList.toggle("on", on);
  }
  function turnSoon() { setTimeout(turn, 120); }
  function rotate() {
    var d = document.createElement("div");
    d.id = "apxRot"; d.setAttribute("aria-live", "polite");
    d.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="15" y="5" width="18" height="32" rx="3"/><path d="M21 32h6"/>' +
      '<path d="M8 30a16 16 0 0 0 9 12"/><path d="M14 43l3-1-1-3"/></svg><p>縦向きでお楽しみください</p>';
    document.body.appendChild(d);
    window.addEventListener("resize", turnSoon);
    window.addEventListener("orientationchange", turnSoon);
    try { if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener("change", turnSoon); } catch (e) {}
    document.addEventListener("focusin", turn);
    document.addEventListener("focusout", turnSoon);
    turn();
  }

  /* ---------- a new version ---------- */
  /* no floating banner: it covered game buttons on calm screens (PRESS START, LIVE START, the MOON DRAW rows, MISSION ...).
     The first row of SETTINGS is 「更新」, the HOME gear gets a red dot, and HOME says it once with a two-line notice
     (pointer-events none: a tap goes to the button under it; it gives way to the game's own toast) */
  function want() { return !!(WAIT || NEWER) && !RELOADING; }
  /* the 「更新」 row. While SETTINGS is on screen it only appears as SETTINGS opens (force): appearing later, it would push the
     list down 65 px under the player's finger (iOS Safari does not hold the scroll position) */
  function row(force) {
    var u = $("apxU"), on = want();
    if (!u || u.hidden === !on) return;
    if (on && onSettings() && !force) return;
    u.hidden = !on;
  }
  function dot(on) {
    var g = document.querySelector("#menu .hgear"), d = $("apxDot");
    if (on && g && !d) { d = document.createElement("i"); d.id = "apxDot"; d.setAttribute("aria-hidden", "true"); g.appendChild(d); }
    else if (!on && d && d.parentNode) d.parentNode.removeChild(d);
  }
  function viewing() { var m = $("menu"); return !!m && m.classList.contains("clean"); }   /* HOME 鑑賞: the picture alone */
  function busy() { var t = $("toast"); return !!t && !t.hidden; }   /* the game's own toast is showing */
  function tick() {
    var on = want();
    row(false);
    dot(on);
    if (on && !TOLD) {
      /* HOME opens its login-bonus sheets one after another: wait until it has been free for 2 s */
      if (cur() !== "menu" || modal() || viewing() || busy() || document.visibilityState === "hidden") FREE = 0;
      else if (!FREE) FREE = Date.now();
      else if (Date.now() - FREE >= 2000) { TOLD = true; notice("新しいバージョンがあります", "設定から更新できます", 3400); }
    }
    if (!on || TOLD) { clearInterval(TICK); TICK = 0; return; }
    if (!TICK) TICK = setInterval(tick, 500);   /* until HOME shows: say it there once */
  }
  function waiting(w) { WAIT = w; tick(); }
  /* the reload waits for a calm screen: it never cuts a battle or a song */
  function reload() {
    if (RELOADING) return;
    if (!calm()) { setTimeout(reload, 1500); return; }
    RELOADING = true;
    location.reload();
  }
  function update() {
    var go = $("apxUpdGo");
    se("decide");
    if (NEWER && !(REG && REG.waiting)) { reload(); return; }   /* another window already switched to the new version */
    var w = (REG && REG.waiting) || WAIT;
    if (!w) { reload(); return; }
    ASKED = true;
    if (go) { go.disabled = true; go.textContent = "更新中…"; }
    /* the running version stops 「すべて保存」 at once (the new one can only take over when it has); the new one is told
       again below and passes it on itself */
    var c = ctl();
    if (c) try { c.postMessage({ type: "stop" }); } catch (e) {}
    /* a moment later: the tap itself may start loading sounds, and a switch that comes in the same instant as a request of the
       page could stall in Chrome until the next page load (seen in testing) */
    setTimeout(function () { try { w.postMessage({ type: "skip" }); } catch (e) { reload(); } }, 400);
    setTimeout(function () { if (!RELOADING) reload(); }, 8000);   /* the switch did not come: load again anyway */
  }

  /* ---------- register ---------- */
  function persist() {
    var s = N.storage;
    if (!s || !s.persist) return;
    (s.persisted ? s.persisted() : Promise.resolve(false)).then(function (p) { return p || s.persist(); }).catch(function () {});
  }
  function track(w) {   /* an installing worker: waiting (an update), taken over (the first install) or failed */
    if (!w || w._apx) return;
    w._apx = 1;
    PREP = !ctl(); FAIL = ""; paint();
    w.addEventListener("statechange", function () {
      if (w.state === "installed" && ctl()) waiting(w);
      if (w.state === "installed" || w.state === "activated") { PREP = false; paint(); store(); }
      if (w.state === "redundant" && !w._ok) { PREP = false; if (!ctl() && !FAIL) FAIL = "net"; paint(); store(); }
      if (w.state === "installed") w._ok = 1;
    });
  }
  function register() {
    if (OFF || REG) return;
    PREP = true; paint();
    var r;
    try { r = SW.register("./sw.js", { scope: "./", updateViaCache: "none" }); } catch (e) { r = Promise.reject(e); }
    r.then(function (reg) {
      if (!reg) throw new Error("no registration");   /* a browser that blocks service workers may answer without one */
      REG = reg;
      persist();
      if (reg.waiting && ctl()) waiting(reg.waiting);
      if (reg.installing) track(reg.installing); else if (!reg.waiting) PREP = false;
      reg.addEventListener("updatefound", function () { track(reg.installing); });
      paint(); store();
      if (ctl()) stat();
    }).catch(function () { OFF = true; PREP = false; paint(); });
  }
  function retry() {   /* after a failed install: try again (the button) */
    FAIL = ""; PREP = true; paint();
    /* a first install that failed leaves no registration behind (the browser removes it): register again */
    if (!REG || !(REG.active || REG.waiting)) { REG = null; register(); return; }
    REG.update().then(function () {
      if (REG.installing) track(REG.installing); else if (!ctl() && !REG.waiting && !REG.active) { PREP = false; FAIL = "net"; paint(); }
    }, function () { PREP = false; FAIL = "net"; paint(); });
  }
  /* an app that stays open in the background does not navigate, so look for a new version when it comes back (30 min at most) */
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible") return;
    if (REG && Date.now() - CHECKED > 1800000) { CHECKED = Date.now(); REG.update().catch(function () {}); }
    if (RUN || onSettings()) stat();   /* while saving: the worker may have been stopped while the app was away */
    if (onSettings()) store();
  });

  /* ---------- SETTINGS 「アプリ」 ---------- */
  function onSettings() { var s = $("settings"); return !!s && !s.hidden; }
  function block() {
    var set = document.querySelector("#settings .set");
    if (!set || $("apx")) return;
    var d = document.createElement("div");
    d.className = "xf apx"; d.id = "apx";
    d.innerHTML = '<p class="apxh">アプリ</p>' +
      '<p class="apxi" id="apxIos"></p>' +
      '<div class="xfb"><button type="button" id="apxAll">オフライン用にすべて保存</button></div>' +
      '<p class="xfm" id="apxM" role="status" aria-live="polite"></p>' +
      '<p class="xfh" id="apxSt"></p>';
    var r = $("sReset");
    if (r && r.parentNode === set) set.insertBefore(d, r); else set.appendChild(d);
    /* the 「更新」 row is the first thing in SETTINGS: the HOME notice sends the player here, and the アプリ block is below the fold
       on small phones */
    var u = document.createElement("div");
    u.className = "apxu"; u.id = "apxU"; u.hidden = true;
    u.innerHTML = '<span>新しいバージョンがあります</span><button type="button" id="apxUpdGo">更新</button>';
    set.insertBefore(u, set.firstChild);
    /* iPhone / iPad in Safari: the home-screen app has its own storage, so what is saved here does not move there */
    if (ios() && !standalone()) {
      $("apxIos").textContent = "Safari で保存したデータはアプリに移りません。先にホーム画面に追加してください（進行は引き継ぎコードで移せます）";
    }
    $("apxAll").onclick = function () { se("decide"); all(); };
    $("apxUpdGo").onclick = update;
    if (window.MutationObserver) {
      new MutationObserver(function () {
        if (!onSettings()) return;
        row(true);
        if (want()) set.scrollTop = 0;   /* SETTINGS keeps its scroll position: the 「更新」 row at the top would be out of view */
        stat(); store();
      })
        .observe($("settings"), { attributes: true, attributeFilter: ["hidden"] });
    }
    paint(); store(); tick();
  }
  function worker() { var c = ctl(); return c || (REG && REG.active) || null; }
  function ask(type) {
    var w = worker();
    if (!w) return false;
    try { w.postMessage({ type: type }); return true; } catch (e) { return false; }
  }
  function stat() { if (!$("apx")) return; if (RUN) { SEEN = 0; dog(); } else ask("stat"); }
  /* a browser may stop the worker in the middle of a round (iOS in the background, memory pressure): it forgets the job and
     sends nothing more. No progress for 20 s: ask again (a running job only answers with its progress, a restarted worker
     starts a new round) */
  function dog() {
    if (!RUN) { clearInterval(DOG); DOG = 0; return; }
    if (!DOG) DOG = setInterval(dog, 5000);
    if (ASKED || RELOADING || PEND || Date.now() - SEEN < 20000) return;
    SEEN = Date.now();
    if (!ask("all")) { RUN = false; paint(); }
  }
  function all() {
    if (RUN || OFF) return;
    if (!worker()) { if (FAIL || !REG) retry(); else { msg("準備中です…"); } return; }
    if (!ask("all")) { msg("準備中です…"); return; }
    RUN = true; PEND = 0; SEEN = Date.now(); dog(); paint();
  }
  function msg(t, bad) { var m = $("apxM"); if (!m) return; m.textContent = t; m.className = "xfm" + (bad ? " bad" : ""); }
  function prog(d) {
    var was = RUN;
    LAST = d; SEEN = Date.now();
    if (d.run) { RUN = true; if (PEND) { clearTimeout(PEND); PEND = 0; } }   /* the save goes on: no give-up timer */
    else if (d.more && RUN) {
      if (ASKED || RELOADING) RUN = false;   /* the update reloads the page: the player can start again after it */
      else if (d.halt) {   /* a newer version is taking over: go on with it (controllerchange), or give up after 12 s */
        clearTimeout(PEND);
        PEND = setTimeout(function () { PEND = 0; RUN = false; paint(); store(); }, 12000);
      } else ask("all");   /* one round ended after its time slice: go on where it stopped */
    } else RUN = false;
    if (RUN && !DOG) dog();
    paint();
    if (RUN && onSettings() && Date.now() - EST > 5000) store();
    if (was && !RUN) {
      store();
      if (d.err === "quota") toast("空き容量が足りません", "OFFLINE", 2400);
      else if (!d.err && d.done >= d.total) toast("オフライン用に保存しました", "OFFLINE", 2000);
    }
  }
  function paint() {
    var b = $("apxAll"), d = LAST;
    if (!b) return;
    if (OFF) {
      b.disabled = true; b.textContent = "オフライン用にすべて保存";
      msg("この環境ではオフライン保存を使えません", true);
      return;
    }
    if (RUN) {
      b.disabled = true; b.textContent = "保存中…";
      if (d) msg("保存中 " + d.done + " / " + d.total + "（" + mb(d.bytes) + " / " + mb(d.size) + "）");
      return;
    }
    b.disabled = false; b.textContent = "オフライン用にすべて保存";
    if (!worker()) {
      if (FAIL === "quota") msg("端末の空き容量が足りないため、オフライン保存を準備できませんでした", true);
      else if (FAIL) msg("オフライン保存を準備できませんでした。通信の良い場所でもう一度お試しください", true);
      else if (PREP) { b.disabled = true; msg("準備中です…"); }
      else msg("");
      return;
    }
    if (!d) { msg(""); return; }
    if (d.err === "quota") msg("端末の空き容量が足りないため、途中で止めました（" + d.done + " / " + d.total + "）", true);
    else if (d.err) msg("保存できなかったファイルがあります（" + d.done + " / " + d.total + "）。通信の良い場所でもう一度お試しください", true);
    else if (d.done >= d.total) { b.disabled = true; b.textContent = "すべて保存済み"; msg("通信なしでも遊べます（" + d.total + " ファイル・" + mb(d.size) + "）"); }
    else msg("保存済み " + d.done + " / " + d.total + "（" + mb(d.bytes) + " / " + mb(d.size) + "）");
  }
  function store() {
    var s = N.storage, el = $("apxSt");
    if (!el || !s || !s.estimate) return;
    EST = Date.now();
    s.estimate().then(function (e) {
      if (!e || !(e.usage >= 0)) return;
      el.textContent = "この端末で使用中 " + size(e.usage) + (e.quota ? "（使える目安 " + size(e.quota) + "）" : "");
    }, function () {});
  }

  /* ---------- start ---------- */
  function hook() {
    SW.addEventListener("controllerchange", function () {
      var later = false;
      if (PEND) { clearTimeout(PEND); PEND = 0; if (RUN && !ASKED) { later = true; SEEN = Date.now(); setTimeout(function () { if (!ask("all")) { RUN = false; paint(); } }, 300); } }
      if (!HAD) { HAD = true; PREP = false; FAIL = ""; if (!later) stat(); store(); paint(); return; }   /* the first install took
                                                                               this page (a save that goes on is asked once, above) */
      if (ASKED) { reload(); return; }
      NEWER = true; WAIT = null; tick();          /* switched from another window: offer the reload here too */
      if (!later) stat();   /* (a save that goes on is asked once, above) */
      store();
    });
    SW.addEventListener("message", function (e) {
      var d = e.data || {};
      if (d.type === "prog") prog(d);
      else if (d.type === "installfail" && !ctl()) { PREP = false; FAIL = d.err === "quota" ? "quota" : "net"; paint(); store(); }
    });
    if (SW.startMessages) SW.startMessages();
  }
  function start() {
    style();
    rotate();
    block();
    if (OFF) { paint(); return; }
    try { hook(); } catch (e) { OFF = true; paint(); return; }
    /* the first visit downloads the start-up files itself: the worker comes 2 s after the page has loaded, so it takes them
       from the browser's cache instead of the network */
    if (ctl()) register();
    else if (document.readyState === "complete") setTimeout(register, 2000);
    else window.addEventListener("load", function () { setTimeout(register, 2000); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
