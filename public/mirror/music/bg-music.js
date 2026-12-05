/*
 * Background music for the wedding templates (Ram Mandir + Baraat), played
 * through the official YouTube embed — no audio file is hosted on this site.
 *
 * Include once, just before </body>:
 *   <script src="/mirror/music/bg-music.js?v=2" data-youtube="VIDEO_ID" defer></script>
 *
 * How it behaves:
 *   - nothing loads until the page itself has loaded (or 4 s after the HTML on
 *     a slow connection), so the website is never slowed down;
 *   - the YouTube player starts muted (browsers allow that) and the sound is
 *     switched on at the visitor's first tap / click / key press — browsers
 *     do not allow a page to start sound before the visitor interacts;
 *   - a small round button mutes / unmutes; the choice is remembered;
 *   - pauses while the tab is in the background, loops at the end;
 *   - if YouTube cannot be reached or refuses, the player removes itself;
 *   - home-page thumbnails (aria-hidden iframes) never load it.
 */
(function () {
  "use strict";
  var me = document.currentScript;
  var VIDEO = (me && me.getAttribute("data-youtube")) || "";
  if (!/^[A-Za-z0-9_-]{11}$/.test(VIDEO)) return;
  var VOLUME = 60;
  var KEY = "sr-bg-music-muted";

  var frame = null;
  try { frame = window.frameElement; } catch (e) { /* cross-origin parent */ }
  if (frame && (frame.getAttribute("aria-hidden") === "true" || frame.tabIndex === -1)) return;
  if (window.__srBgMusic) return;
  window.__srBgMusic = true;

  var userMuted = false;
  try { userMuted = localStorage.getItem(KEY) === "1"; } catch (e) { /* storage blocked */ }

  var player = null, ready = false, audible = false, failed = false;
  var wantSound = false, firstSound = true, pausedByHide = false, btn = null;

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
      "@media (prefers-reduced-motion:reduce){.sr-music.playing .bars i{animation:none;height:10px}}" +
      // the player has to stay in the page to keep playing; it is kept out of sight and out of the way
      ".sr-music-yt{position:fixed;left:0;bottom:0;width:200px;height:200px;opacity:0;pointer-events:none;z-index:-1;overflow:hidden}";
    document.head.appendChild(s);
  }

  var ICON_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/></svg>';
  var ICON_ON = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>';

  function render() {
    if (!btn) return;
    btn.innerHTML = audible ? ICON_ON : ICON_OFF;
    btn.classList.toggle("playing", audible);
    btn.setAttribute("aria-pressed", audible ? "true" : "false");
    btn.setAttribute("aria-label", audible ? "Mute background music" : "Play background music");
    btn.title = btn.getAttribute("aria-label");
  }

  function soundOn() {
    wantSound = true;
    if (!ready || failed) return;
    try {
      player.unMute();
      player.setVolume(VOLUME);
      if (firstSound) { firstSound = false; player.seekTo(0, true); }
      player.playVideo();
    } catch (e) { /* player not usable */ }
    confirmSound(700);
  }

  // Sound counts as on only once the player really plays unmuted; until then
  // every further tap tries again.
  function confirmSound(delay) {
    setTimeout(function () {
      if (failed || !wantSound || userMuted) return;
      var ok = false;
      try { var st = player.getPlayerState(); ok = (st === 1 || st === 3) && !player.isMuted(); } catch (e) { /* ignore */ }
      audible = ok;
      if (ok) unbind(); else bind();
      render();
    }, delay);
  }

  function soundOff() {
    wantSound = false;
    audible = false;
    if (ready) { try { player.mute(); player.pauseVideo(); } catch (e) { /* ignore */ } }
    render();
  }

  var GESTURES = ["pointerdown", "pointerup", "mousedown", "touchend", "click", "keydown"];
  function onGesture(e) {
    if (btn && e && btn.contains(e.target)) return; // the button handles itself
    if (userMuted || failed || audible) return unbind();
    wantSound = true;
    if (!btn) setup(); // tapped before the page finished loading: start now
    else soundOn();
  }
  function bind() { GESTURES.forEach(function (t) { window.addEventListener(t, onGesture, { capture: true, passive: true }); }); }
  function unbind() { GESTURES.forEach(function (t) { window.removeEventListener(t, onGesture, { capture: true }); }); }

  function giveUp() {
    failed = true;
    audible = false;
    unbind();
    if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
    var box = document.querySelector(".sr-music-yt");
    if (box && box.parentNode) box.parentNode.removeChild(box);
  }

  function createPlayer() {
    var box = document.createElement("div");
    box.className = "sr-music-yt";
    box.setAttribute("aria-hidden", "true");
    var host = document.createElement("div");
    box.appendChild(host);
    document.body.appendChild(box);
    player = new YT.Player(host, {
      width: 200,
      height: 200,
      videoId: VIDEO,
      host: "https://www.youtube-nocookie.com",
      playerVars: {
        autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, rel: 0,
        loop: 1, playlist: VIDEO, playsinline: 1, iv_load_policy: 3,
        origin: location.origin
      },
      events: {
        onReady: function () {
          ready = true;
          try { player.getIframe().setAttribute("tabindex", "-1"); player.getIframe().title = "Background music"; } catch (e) { /* ignore */ }
          btn.classList.add("on");
          if (userMuted) { try { player.pauseVideo(); } catch (e) { /* ignore */ } return; }
          if (wantSound) return soundOn();
          tryWithSound();
        },
        onStateChange: function (ev) {
          if (ev.data === 0) { try { player.seekTo(0, true); player.playVideo(); } catch (e) { /* ignore */ } }
          // the browser may refuse sound and leave the player paused
          if (ev.data === 2 && audible && !document.hidden) { audible = false; render(); bind(); }
          if (ev.data === 1 && wantSound && !audible) { try { if (!player.isMuted()) { audible = true; render(); } } catch (e) { /* ignore */ } }
        },
        onError: giveUp
      }
    });
  }

  // Start with sound straight away. Browsers allow that only for some visitors
  // (e.g. someone who has already interacted with the site); when it is
  // refused the player is left paused or muted, so fall back to playing muted
  // and switch the sound on at the first tap.
  function tryWithSound() {
    try {
      player.unMute();
      player.setVolume(VOLUME);
      player.playVideo();
    } catch (e) { /* ignore */ }
    setTimeout(function () {
      if (failed || wantSound || userMuted) return;
      var ok = false;
      try { var st = player.getPlayerState(); ok = (st === 1 || st === 3) && !player.isMuted(); } catch (e) { /* ignore */ }
      if (ok) {
        firstSound = false;
        wantSound = true;
        audible = true;
        unbind();
        render();
      } else {
        try { player.mute(); player.playVideo(); } catch (e) { /* ignore */ }
      }
    }, 1500);
  }

  function loadApi() {
    if (window.YT && window.YT.Player) return createPlayer();
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (typeof prev === "function") { try { prev(); } catch (e) { /* ignore */ } }
      createPlayer();
    };
    var s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = giveUp;
    document.head.appendChild(s);
  }

  function setup() {
    if (btn) return;
    css();
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sr-music";
    render();
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      unbind();
      if (audible) { userMuted = true; soundOff(); }
      else { userMuted = false; soundOn(); }
      try { localStorage.setItem(KEY, userMuted ? "1" : "0"); } catch (err) { /* ignore */ }
    });
    document.body.appendChild(btn);

    document.addEventListener("visibilitychange", function () {
      if (!ready || failed) return;
      try {
        if (document.hidden) {
          if (audible) { pausedByHide = true; player.pauseVideo(); }
        } else if (pausedByHide) {
          pausedByHide = false;
          player.playVideo();
        }
      } catch (e) { /* ignore */ }
    });

    loadApi();
  }

  // listen for the first tap right away, even while the page is loading
  if (!userMuted) bind();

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
