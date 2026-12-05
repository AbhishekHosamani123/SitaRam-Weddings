/*
 * Background music for the wedding templates (Ram Mandir + Baraat).
 *
 * Include once, just before </body>:
 *   <script src="/mirror/music/bg-music.js" data-src="/mirror/music/wedding-song.m4a?v=1" defer></script>
 *
 * Built so the page never waits for the song:
 *   - nothing is downloaded until the page has finished loading (then idle);
 *   - the song streams, so it starts after the first few seconds arrive,
 *     even on a slow connection;
 *   - browsers block sound until the visitor interacts, so playback is tried
 *     once on its own and otherwise starts on the first tap / click / key;
 *   - if the song file is missing or fails, the player removes itself silently;
 *   - a small round button mutes / unmutes; the choice is remembered.
 * Thumbnails (aria-hidden iframes on the home page) never play.
 */
(function () {
  "use strict";
  var me = document.currentScript;
  var SRC = (me && me.getAttribute("data-src")) || "/mirror/music/wedding-song.m4a?v=1";
  var VOLUME = 0.55;
  var KEY = "sr-bg-music-muted";

  var frame = null;
  try { frame = window.frameElement; } catch (e) { /* cross-origin parent */ }
  if (frame && (frame.getAttribute("aria-hidden") === "true" || frame.tabIndex === -1)) return;
  var inFrame = window.top !== window.self;
  if (window.__srBgMusic) return;
  window.__srBgMusic = true;

  var muted = false;
  try { muted = localStorage.getItem(KEY) === "1"; } catch (e) { /* storage blocked */ }

  var audio, btn, started = false, failed = false, pausedByHide = false, fadeTimer = 0;

  function css() {
    var s = document.createElement("style");
    s.textContent =
      ".sr-music{position:fixed;left:16px;bottom:16px;z-index:2147483000;width:44px;height:44px;border-radius:50%;" +
      "border:1px solid rgba(255,255,255,.55);background:rgba(20,12,6,.55);color:#fff;display:flex;align-items:center;" +
      "justify-content:center;padding:0;cursor:pointer;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);" +
      "box-shadow:0 4px 14px rgba(0,0,0,.25);opacity:0;transform:scale(.8);transition:opacity .35s,transform .35s}" +
      ".sr-music.on{opacity:1;transform:scale(1)}.sr-music svg{width:20px;height:20px;fill:currentColor}" +
      ".sr-music .bars{display:flex;gap:2px;align-items:flex-end;height:16px}" +
      ".sr-music .bars i{display:block;width:3px;background:#fff;border-radius:1px;height:4px}" +
      ".sr-music.playing .bars i{animation:srbar .9s ease-in-out infinite}" +
      ".sr-music.playing .bars i:nth-child(2){animation-delay:.2s}.sr-music.playing .bars i:nth-child(3){animation-delay:.4s}" +
      "@keyframes srbar{0%,100%{height:4px}50%{height:16px}}" +
      "@media (prefers-reduced-motion:reduce){.sr-music.playing .bars i{animation:none;height:10px}}";
    document.head.appendChild(s);
  }

  var ICON_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/></svg>';
  var ICON_ON = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>';

  function render() {
    if (!btn) return;
    var playing = audio && !audio.paused && !muted;
    btn.innerHTML = playing ? ICON_ON : ICON_OFF;
    btn.classList.toggle("playing", playing);
    btn.setAttribute("aria-pressed", playing ? "true" : "false");
    btn.setAttribute("aria-label", playing ? "Mute background music" : "Play background music");
    btn.title = btn.getAttribute("aria-label");
  }

  function fadeTo(target, done) {
    clearInterval(fadeTimer);
    fadeTimer = setInterval(function () {
      var v = audio.volume + (target > audio.volume ? 0.05 : -0.08);
      if ((target > audio.volume && v >= target) || (target <= audio.volume && v <= target)) {
        audio.volume = Math.max(0, Math.min(1, target));
        clearInterval(fadeTimer);
        if (done) done();
      } else audio.volume = Math.max(0, Math.min(1, v));
    }, 60);
  }

  function play() {
    if (!audio || failed || muted) return Promise.resolve(false);
    audio.volume = 0;
    var p = audio.play();
    return Promise.resolve(p).then(function () {
      started = true;
      fadeTo(VOLUME);
      render();
      return true;
    }, function () { render(); return false; });
  }

  function pause() {
    if (!audio || audio.paused) return;
    fadeTo(0, function () { audio.pause(); render(); });
  }

  var GESTURES = ["pointerdown", "touchend", "click", "keydown"];
  function onGesture(e) {
    if (btn && e && btn.contains(e.target)) return; // the button handles itself
    if (started || muted || failed) return unbind();
    play().then(function (ok) { if (ok) unbind(); });
  }
  function bind() { GESTURES.forEach(function (t) { window.addEventListener(t, onGesture, { capture: true, passive: true }); }); }
  function unbind() { GESTURES.forEach(function (t) { window.removeEventListener(t, onGesture, { capture: true }); }); }

  function giveUp() {
    failed = true;
    unbind();
    if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
  }

  function setup() {
    audio = new Audio();
    audio.loop = true;
    audio.preload = "auto";
    audio.setAttribute("playsinline", "");
    audio.addEventListener("error", giveUp);
    audio.addEventListener("pause", render);
    audio.addEventListener("playing", render);
    audio.src = SRC;

    css();
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sr-music";
    render();
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!audio.paused && !muted) {
        muted = true;
        pause();
      } else {
        muted = false;
        play();
      }
      try { localStorage.setItem(KEY, muted ? "1" : "0"); } catch (err) { /* ignore */ }
      render();
    });
    document.body.appendChild(btn);
    // show the button once the browser knows the song exists
    audio.addEventListener("loadedmetadata", function () { btn.classList.add("on"); }, { once: true });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        if (!audio.paused) { pausedByHide = true; audio.pause(); }
      } else if (pausedByHide) {
        pausedByHide = false;
        if (!muted) audio.play().catch(function () {});
      }
    });

    if (muted) return;
    bind();
    // Try once without waiting (allowed on many desktops after earlier visits);
    // inside the editor/preview frame wait for a tap instead.
    if (!inFrame) play().then(function (ok) { if (ok) unbind(); });
  }

  // Start after the page has loaded, or 4 s after the HTML is ready if images
  // are still trickling in on a slow connection — whichever comes first.
  var queued = false;
  function whenIdle() {
    if (queued) return;
    queued = true;
    var go = function () { if (document.body) setup(); };
    if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 2500 });
    else setTimeout(go, 400);
  }
  if (document.readyState === "complete") whenIdle();
  else {
    window.addEventListener("load", whenIdle, { once: true });
    var later = function () { setTimeout(whenIdle, 4000); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", later, { once: true });
    else later();
  }
})();
