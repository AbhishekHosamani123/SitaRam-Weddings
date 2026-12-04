/**
 * /admin — the main admin dashboard page. Static HTML + script; holds no
 * password and no data. Everything comes from /api/admin/* after login.
 *
 * Home  — couples that matter right now: paid websites and previews that are
 *         still open (unpaid previews disappear from here after 24 hours,
 *         when their data is erased).
 * Leads — everyone who ever filled a form: names + WhatsApp number, kept
 *         for follow-up even after the preview data is gone.
 * Edit  — details, photos, the hero video (Baraat) and on/off switches.
 */
export function renderAdminPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#f8eee8">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<title>Admin — SitaRam Weddings</title>
<link rel="icon" href="/favicon.ico" sizes="any">
<style>
@font-face{font-family:"Nichrome";src:url("/landing/fonts/nichrome-bold.woff") format("woff");font-weight:700;font-display:swap}
@font-face{font-family:"Neue Montreal";src:url("/landing/fonts/neuemontreal-regular.otf") format("opentype");font-weight:400;font-display:swap}
@font-face{font-family:"Neue Montreal";src:url("/landing/fonts/neuemontreal-medium.otf") format("opentype");font-weight:500;font-display:swap}
:root{color-scheme:light;--bg:#f8eee8;--blush:#f8e6da;--paper:#fdf8f5;--white:#fff;--ink:#000;--soft:#3b2a24;--muted:#7a645b;--brand:#ff5400;--peach:#ffb48f;
  --ok:#137a43;--okbg:#e2f3e8;--warn:#a85a00;--warnbg:#fff0dc;--bad:#b3261e;--badbg:#fde7e4;--line:rgba(0,0,0,.08);
  --fd:"Nichrome","Arial Narrow",Arial,sans-serif;--fu:"Neue Montreal",Arial,Helvetica,sans-serif;--g:clamp(16px,3vw,40px)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 var(--fu);-webkit-font-smoothing:antialiased}
:focus-visible{outline:2.5px solid var(--brand);outline-offset:2px}
button,input,select,textarea{font:inherit;color:inherit}
a{color:inherit}
.hide{display:none!important}
.display{font-family:var(--fd);font-weight:700;text-transform:uppercase;line-height:.9;letter-spacing:.005em;margin:0}
.sub{color:var(--muted);font-size:13px}
.hint{color:var(--muted);font-size:13px;margin:0}
/* pills / buttons — same as the landing page */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:0 18px;border:0;border-radius:999px;background:var(--ink);color:#fff;cursor:pointer;text-decoration:none;font-weight:500;font-size:14px;white-space:nowrap;transition:background .2s,color .2s,box-shadow .2s}
.btn:hover{background:var(--brand)}.btn:disabled{opacity:.5;cursor:wait}
.btn.go{padding:0 5px 0 18px}.btn.go .dot{width:30px;height:30px;border-radius:50%;background:var(--brand);display:grid;place-items:center;transition:transform .3s}
.btn.go .dot svg{width:12px;height:12px}.btn.go:hover{background:var(--ink)}.btn.go:hover .dot{transform:rotate(-45deg)}
.btn.light{background:var(--white);color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}.btn.light:hover{background:var(--ink);color:#fff;box-shadow:none}
.btn.danger{background:var(--white);color:var(--bad);box-shadow:inset 0 0 0 1.5px rgba(179,38,30,.25)}.btn.danger:hover{background:var(--bad);color:#fff}
.btn.small{min-height:34px;padding:0 14px;font-size:13px}.btn.go.small{padding:0 4px 0 14px}.btn.go.small .dot{width:26px;height:26px}
.icon-btn{width:40px;height:40px;border-radius:50%;border:0;background:var(--white);display:grid;place-items:center;cursor:pointer;box-shadow:inset 0 0 0 1.5px var(--line);transition:background .2s,color .2s}
.icon-btn:hover{background:var(--ink);color:#fff}.icon-btn svg{width:17px;height:17px}.icon-btn:disabled{opacity:.5}
/* login */
.login{min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:var(--g)}
.login-card{width:100%;max-width:400px;background:var(--paper);border-radius:28px;padding:32px 28px}
.login-card img{height:38px;width:auto;display:block}
.login-card .display{font-size:64px;color:var(--brand);margin:26px 0 4px}
.login-card .field{margin-top:22px}.login-card .btn{width:100%;margin-top:6px;justify-content:space-between}
.err{color:var(--bad);min-height:1.4em;margin:10px 0 4px;font-size:14px}
/* form fields */
.field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}
.field input,.field textarea{width:100%;height:46px;padding:0 14px;border:1.5px solid var(--line);border-radius:14px;background:var(--white);color:var(--ink);font-size:15px;transition:border-color .2s}
.field input:focus,.field textarea:focus{border-color:var(--ink);outline:none}
.field textarea{height:auto;min-height:96px;padding:12px 14px;resize:vertical;line-height:1.4}
/* header */
.top{position:sticky;top:0;z-index:5;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;padding:12px var(--g);background:rgba(248,238,232,.9);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.top .brand{display:flex;align-items:center;gap:10px;min-width:0}
.top .brand img{height:32px;width:auto}
.top .brand span{font-size:12px;color:var(--muted);border-left:1.5px solid var(--line);padding-left:10px}
.top .tools{display:flex;gap:8px;justify-content:flex-end}
.tabs{display:inline-flex;gap:2px;background:var(--white);border-radius:999px;padding:4px;box-shadow:inset 0 0 0 1.5px var(--line)}
.tabs button{border:0;background:transparent;border-radius:999px;padding:8px 18px;cursor:pointer;font-weight:500;font-size:14px;display:inline-flex;gap:6px;align-items:center;transition:background .2s,color .2s}
.tabs button.on{background:var(--ink);color:#fff}
.tabs .count{min-width:20px;height:20px;padding:0 6px;border-radius:99px;background:var(--blush);color:var(--ink);font-size:11px;display:inline-grid;place-items:center}
.tabs button.on .count{background:var(--brand);color:#fff}
main{padding:12px var(--g) 80px;max-width:1240px;margin:0 auto}
.page-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:18px 0 20px}
.page-head .display{font-size:clamp(48px,7vw,84px);color:var(--brand)}
.page-head .hint{max-width:440px}
.notes{margin:16px 0 0;padding:12px 16px;border-radius:16px;background:var(--warnbg);color:var(--warn);font-size:14px}.notes:empty{display:none}
/* stats */
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:22px}
.stat{background:var(--paper);border-radius:22px;padding:16px 18px;display:flex;flex-direction:column;gap:4px}
.stat b{font-family:var(--fd);font-weight:700;font-size:44px;line-height:.9}
.stat.accent b{color:var(--brand)}
.stat span{color:var(--muted);font-size:13px;line-height:1.3}
/* toolbar */
.toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
.search{position:relative;flex:1 1 260px}
.search svg{position:absolute;left:15px;top:50%;width:16px;height:16px;transform:translateY(-50%);color:var(--muted);pointer-events:none}
.search input{width:100%;height:44px;padding:0 16px 0 40px;border:0;border-radius:999px;background:var(--white);box-shadow:inset 0 0 0 1.5px var(--line);font-size:15px}
.search input:focus{outline:none;box-shadow:inset 0 0 0 1.5px var(--ink)}
.filters{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;max-width:100%}
.filters::-webkit-scrollbar{display:none}
.chips{display:flex;gap:6px;flex:none}
.chip{flex:none;border:0;border-radius:999px;padding:0 14px;height:36px;background:transparent;box-shadow:inset 0 0 0 1.5px var(--line);cursor:pointer;font-size:13px;font-weight:500;transition:background .2s,color .2s}
.chip.on{background:var(--ink);color:#fff;box-shadow:none}
.chip-sep{flex:none;width:1.5px;background:var(--line);margin:6px 2px}
/* list */
.list{display:flex;flex-direction:column;gap:8px}
.item{display:grid;grid-template-columns:44px minmax(0,1.6fr) minmax(0,1fr) minmax(0,1.3fr) auto;gap:14px;align-items:center;background:var(--paper);border-radius:22px;padding:14px 16px;transition:background .2s}
.item:hover{background:var(--white)}
.avatar{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font-family:var(--fd);font-weight:700;font-size:18px;background:var(--blush);color:var(--ink)}
.avatar.baraat{background:var(--brand);color:#fff}
.who{min-width:0}.who .names{font-weight:500;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.who .sub{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wa{display:inline-flex;align-items:center;gap:6px;text-decoration:none;font-weight:500;color:var(--ink)}.wa svg{width:15px;height:15px;color:#1faa53;flex:none}
.phone a{color:var(--ink);text-decoration:none;font-weight:500;display:inline-flex;align-items:center;gap:6px}
.phone a svg{width:15px;height:15px;color:#1faa53}.phone a:hover{color:var(--brand)}
.state{display:flex;flex-direction:column;gap:4px;align-items:flex-start;min-width:0}
.badge{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;font-size:12px;font-weight:500;max-width:100%}
.badge:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
.paid{background:var(--okbg);color:var(--ok)}.unpaid{background:var(--warnbg);color:var(--warn)}.expired{background:#efe8e4;color:var(--muted)}.demo{background:#eceefe;color:#3946a8}.off{background:var(--badbg);color:var(--bad)}
.acts{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
.empty{text-align:center;color:var(--muted);padding:48px 16px;background:var(--paper);border-radius:22px}
/* edit sheet */
dialog{border:0;padding:0;border-radius:28px;width:min(880px,calc(100% - 32px));max-height:calc(100dvh - 40px);background:var(--bg);color:var(--ink);box-shadow:0 30px 90px rgba(0,0,0,.28)}
dialog::backdrop{background:rgba(20,10,5,.45);backdrop-filter:blur(4px)}
dialog[open]{animation:pop .25s cubic-bezier(.2,.9,.3,1)}
@keyframes pop{from{opacity:0;transform:translateY(16px) scale(.98)}to{opacity:1;transform:none}}
.ed-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;padding:18px 22px;background:rgba(248,238,232,.94);backdrop-filter:blur(12px)}
.ed-head .grow{flex:1;min-width:0}
.ed-head .display{font-size:34px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ed-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px}
.ed-links{display:flex;gap:6px}
.ed-body{padding:4px 22px 26px;display:grid;gap:12px}
.sec{background:var(--paper);border-radius:22px;padding:20px}
.sec-h{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:14px}
.sec-h h3{font-family:var(--fd);font-weight:700;text-transform:uppercase;font-size:24px;line-height:1;margin:0}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.grid2 .wide{grid-column:1/-1}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:14px}
.msg{font-size:13px;min-height:1.2em}.msg.bad{color:var(--bad)}.msg.good{color:var(--ok)}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}
.slot{position:relative;border-radius:16px;overflow:hidden;background:var(--blush);aspect-ratio:1}
.slot .img{position:absolute;inset:0;background:center/cover no-repeat}
.slot .lbl{position:absolute;left:8px;top:8px;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,.88);font-size:11px;font-weight:500}
.slot .acts{position:absolute;left:6px;right:6px;bottom:6px;display:flex;flex-wrap:nowrap;gap:4px;justify-content:stretch}
.slot .acts button{flex:1;min-width:0;min-height:30px;padding:0 6px;font-size:12px}
.slot .acts .btn.danger{flex:0 0 30px;padding:0}
.slot .img.none{display:grid;place-items:center;color:var(--muted);font-size:26px;font-weight:300}
.video video{width:100%;max-width:460px;aspect-ratio:16/9;object-fit:cover;border-radius:16px;background:#000;display:block}
.file{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.file input[type=file]{font-size:13px;max-width:100%}
.file input[type=file]::file-selector-button{border:0;border-radius:999px;padding:9px 14px;margin-right:10px;background:var(--white);box-shadow:inset 0 0 0 1.5px var(--line);cursor:pointer;font:500 13px var(--fu)}
.progress{height:6px;border-radius:9px;background:var(--blush);overflow:hidden;margin-top:12px}.progress i{display:block;height:100%;width:0;background:var(--brand);transition:width .2s}
.switch{display:inline-flex;align-items:center;gap:12px;cursor:pointer;font-weight:500}
.switch input{appearance:none;-webkit-appearance:none;width:46px;height:28px;border-radius:99px;background:#d9cfc9;position:relative;cursor:pointer;transition:background .2s;margin:0;flex:none}
.switch input:before{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .2s}
.switch input:checked{background:var(--ok)}.switch input:checked:before{transform:translateX(18px)}
/* tablet */
@media(max-width:1000px){
  .item{grid-template-columns:44px minmax(0,1fr) auto;grid-template-areas:"av who acts" "av phone acts" "av state acts";row-gap:6px}
  .item .avatar{grid-area:av;align-self:start}.item .who{grid-area:who}.item .phone{grid-area:phone}.item .state{grid-area:state}.item .acts{grid-area:acts;align-self:center}
}
/* phone */
@media(max-width:640px){
  .top{grid-template-columns:1fr auto;padding:10px 16px}
  .top .brand span{display:none}.top .brand img{height:28px}
  .top .tabs{grid-column:1/-1;grid-row:2;width:100%}.tabs button{flex:1;justify-content:center}
  main{padding:4px 16px 60px}
  .page-head{margin:12px 0 14px}
  .stats{grid-template-columns:1fr 1fr;gap:8px}.stat{padding:14px}.stat b{font-size:36px}
  .toolbar{flex-direction:column;align-items:stretch}.search{flex:none}.filters{margin:0 -16px;padding:0 16px}
  .item{grid-template-columns:40px minmax(0,1fr);grid-template-areas:"av who" "av phone" "av state" "acts acts";padding:14px;gap:4px 12px}
  .avatar{width:40px;height:40px;font-size:16px}
  .item .acts{justify-content:flex-start;margin-top:8px}
  .item .acts .btn{flex:1}
  dialog{width:100%;max-width:100%;height:100dvh;max-height:100dvh;border-radius:0;margin:0}
  dialog[open]{animation:sheet .28s cubic-bezier(.2,.9,.3,1)}
  @keyframes sheet{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
  .ed-head{padding:14px 16px;flex-wrap:wrap}.ed-head .display{font-size:28px}
  .ed-links{order:3;width:100%}.ed-links .btn{flex:1}
  .ed-body{padding:0 12px 24px}.sec{padding:16px;border-radius:20px}
  .grid2{grid-template-columns:1fr}
  .photos{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style>
</head>
<body>
<section class="login hide" id="login">
  <form class="login-card" id="loginForm">
    <img src="/landing/logo.webp" alt="SitaRam Weddings" width="640" height="187">
    <h1 class="display">Admin</h1>
    <p class="hint">Couples, leads and their websites.</p>
    <label class="field"><span>Password</span><input type="password" id="pw" autocomplete="current-password" required autofocus></label>
    <p class="err" id="loginErr" role="alert"></p>
    <button class="btn go" type="submit" id="loginBtn">Log in<span class="dot"><svg viewBox="0 0 12 12" fill="none" stroke="#fff" stroke-width="1.8" aria-hidden="true"><path d="M2 10 10 2M4 2h6v6"/></svg></span></button>
  </form>
</section>

<section class="hide" id="app">
  <header class="top">
    <div class="brand"><img src="/landing/logo.webp" alt="SitaRam Weddings" width="640" height="187"><span>Admin</span></div>
    <div class="tabs" id="tabs" role="tablist"><button class="on" data-tab="home" role="tab">Home<span class="count" id="cHome"></span></button><button data-tab="leads" role="tab">Leads<span class="count" id="cLeads"></span></button></div>
    <div class="tools">
      <button class="icon-btn" id="refresh" type="button" title="Refresh" aria-label="Refresh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg></button>
      <button class="icon-btn" id="logout" type="button" title="Log out" aria-label="Log out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/></svg></button>
    </div>
  </header>
  <main>
    <p class="notes" id="notes"></p>
    <section id="homeTab">
      <div class="page-head"><h1 class="display">Couples</h1><p class="hint">Paid websites and previews still inside their 24 hours. Unpaid previews leave this page when their data is erased; the couple stays in Leads.</p></div>
      <div class="stats" id="stats"></div>
      <div class="toolbar">
        <label class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="q" type="search" placeholder="Search name or number" aria-label="Search couples"></label>
        <div class="filters">
          <div class="chips" id="fTpl"><button class="chip on" data-v="all">All</button><button class="chip" data-v="ram-mandir">Ram Mandir</button><button class="chip" data-v="baraat">Baraat</button></div>
          <span class="chip-sep"></span>
          <div class="chips" id="fPay"><button class="chip on" data-v="all">Any status</button><button class="chip" data-v="paid">Paid</button><button class="chip" data-v="unpaid">Preview open</button></div>
        </div>
      </div>
      <div class="list" id="rows"></div>
    </section>
    <section id="leadsTab" class="hide">
      <div class="page-head"><h1 class="display">Leads</h1><button class="btn light small" id="csv" type="button">Download CSV</button></div>
      <p class="hint" style="margin:-8px 0 18px">Everyone who filled a form. Names and numbers stay here for follow-up, even after an unpaid preview is erased.</p>
      <div class="toolbar">
        <label class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="lq" type="search" placeholder="Search name or number" aria-label="Search leads"></label>
        <div class="filters">
          <div class="chips" id="lTpl"><button class="chip on" data-v="all">All</button><button class="chip" data-v="ram-mandir">Ram Mandir</button><button class="chip" data-v="baraat">Baraat</button></div>
          <span class="chip-sep"></span>
          <div class="chips" id="lPay"><button class="chip on" data-v="all">Any status</button><button class="chip" data-v="paid">Paid</button><button class="chip" data-v="unpaid">Not paid</button></div>
        </div>
      </div>
      <div class="list" id="leadRows"></div>
    </section>
  </main>
</section>

<dialog id="editor" aria-labelledby="edTitle">
  <div class="ed-head"><div class="grow"><h2 class="display" id="edTitle">Edit</h2><div class="ed-meta" id="edSub"></div></div><span id="edLinks" class="ed-links"></span><button class="icon-btn" type="button" id="edClose" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
  <div class="ed-body" id="edBody"></div>
</dialog>

<script>
(function(){
  "use strict";
  var $=function(id){return document.getElementById(id)};
  var ORIGIN=location.origin;
  var SLOTS=["groom-1","groom-2","bride-1","bride-2","frames-1","frames-2","frames-3","frames-4","frames-5","frames-6","frames-7","frames-8","frames-9","frames-10"];
  var REQUIRED={"groom-1":1,"bride-1":1};
  var state={data:null,tab:"home",tpl:"all",pay:"all",q:"",ltpl:"all",lpay:"all",lq:"",rows:[],leads:[],editKey:null};
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  function fmt(d){if(!d)return "";var t=new Date(d);return isNaN(t)?"":t.toLocaleString("en-IN",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}
  function day(d){if(!d)return "";var t=new Date(d+"T00:00:00");return isNaN(t)?d:t.toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short",year:"numeric"})}
  function digits(p){return String(p||"").replace(/\\D/g,"")}
  function waLink(p){var d=digits(p);if(!d)return "";if(d.length===10)d="91"+d;return '<a class="wa" target="_blank" rel="noopener" href="https://wa.me/'+d+'"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.7-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.2-.2-.5-.3Z"/></svg>'+esc(p)+'</a>'}
  function initials(n){var p=String(n||"").split("&").map(function(x){return x.trim()}).filter(Boolean);if(p.length<2)p=String(n||"").trim().split(" ").filter(Boolean);return esc(((p[0]||"?").charAt(0)+((p[1]||"").charAt(0))).toUpperCase())}
  function slotName(s){var p=s.split("-");return p[0][0].toUpperCase()+p[0].slice(1)+" "+p[1]}
  function siteUrl(slug){return ORIGIN+"/"+encodeURIComponent(slug)+"/"}

  async function api(path,opts){
    var r=await fetch("/api/admin/"+path,Object.assign({credentials:"same-origin"},opts||{}));
    if(r.status===401){showLogin();throw new Error("Please log in again.")}
    var j=await r.json().catch(function(){return {}});
    if(!r.ok)throw new Error(j.error||("HTTP "+r.status));
    return j;
  }
  function post(path,body){return api(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})}
  function showLogin(){$("app").classList.add("hide");$("login").classList.remove("hide");if($("editor").open)$("editor").close();setTimeout(function(){$("pw").focus()},50)}
  function showApp(){$("login").classList.add("hide");$("app").classList.remove("hide")}

  $("loginForm").addEventListener("submit",async function(e){
    e.preventDefault();$("loginErr").textContent="";$("loginBtn").disabled=true;
    try{
      var r=await fetch("/api/admin/login",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:$("pw").value})});
      var j=await r.json().catch(function(){return {}});
      if(!r.ok)throw new Error(j.error||"Login failed.");
      $("pw").value="";await load();
    }catch(err){$("loginErr").textContent=err.message}
    finally{$("loginBtn").disabled=false}
  });
  $("logout").addEventListener("click",async function(){try{await fetch("/api/admin/logout",{method:"POST",credentials:"same-origin"})}catch(_){}showLogin()});
  $("refresh").addEventListener("click",function(){load()});
  $("tabs").addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;state.tab=b.dataset.tab;Array.from($("tabs").children).forEach(function(x){x.classList.toggle("on",x===b)});$("homeTab").classList.toggle("hide",state.tab!=="home");$("leadsTab").classList.toggle("hide",state.tab!=="leads")});
  [["fTpl","tpl"],["fPay","pay"],["lTpl","ltpl"],["lPay","lpay"]].forEach(function(p){
    $(p[0]).addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;state[p[1]]=b.dataset.v;Array.from($(p[0]).children).forEach(function(x){x.classList.toggle("on",x===b)});render()});
  });
  $("q").addEventListener("input",function(){state.q=this.value.trim().toLowerCase();render()});
  $("lq").addEventListener("input",function(){state.lq=this.value.trim().toLowerCase();render()});

  async function load(){
    $("refresh").disabled=true;
    try{state.data=await api("data");showApp();build();render();if($("editor").open&&state.editKey)openEditor(state.editKey,true)}
    catch(err){if($("login").classList.contains("hide"))$("notes").textContent=err.message}
    finally{$("refresh").disabled=false}
  }

  // ---------- build Home rows (active) and Leads rows (everyone) ----------
  function build(){
    var d=state.data,now=Date.now(),rows=[],leads=[];
    if(d.ramMandir){
      var rm=d.ramMandir,used={};
      rm.leads.forEach(function(lead){
        var drafts=rm.drafts.filter(function(x){return x.lead_id===lead.id});
        var sd=drafts.find(function(x){return x.couple_slug});
        var open=drafts.find(function(x){return x.status==="unpaid"&&Date.parse(x.expires_at)>now})||drafts.find(function(x){return x.status==="paid"});
        var paid=lead.payment_status==="paid"||drafts.some(function(x){return x.status!=="unpaid"});
        var couple=sd&&rm.couples.find(function(c){return c.slug===sd.couple_slug});
        if(sd)used[sd.couple_slug]=1;
        var st=paid?(sd?(couple&&!couple.active?"Paid · switched off":"Paid · live"):"Paid · not published yet"):(open?"Preview open until "+fmt(open.expires_at):"Not paid · preview erased");
        var cls=paid?(couple&&!couple.active?"off":"paid"):(open?"unpaid":"expired");
        var row={key:"rm-"+lead.id,tpl:"ram-mandir",names:lead.couple_names,phone:lead.phone,created:lead.created_at,paidAt:lead.paid_at,paid:paid,status:st,cls:cls,
          url:sd?siteUrl(sd.couple_slug):"",preview:open&&!sd?"/api/admin/preview/ram-mandir/"+open.id:"",lead:lead,couple:couple,active:paid||!!open};
        leads.push(row);if(row.active)rows.push(row);
      });
      rm.couples.forEach(function(c){
        if(used[c.slug])return;
        var paid=c.payment_status==="paid";
        rows.push({key:"rc-"+c.id,tpl:c.template||"ram-mandir",names:c.title||c.slug,phone:c.contact,created:c.created_at,paidAt:c.paid_at,paid:paid||c.demo,
          status:(c.demo?"Demo site":(paid?"Paid · live":"Live · not marked paid"))+(c.active?"":" · switched off"),cls:!c.active?"off":(c.demo?"demo":(paid?"paid":"unpaid")),
          url:siteUrl(c.slug),preview:"",couple:c,extra:"Added by "+(c.source||"admin"),active:true});
      });
    }
    if(d.baraat){
      var b=d.baraat;
      b.leads.forEach(function(lead){
        var drafts=b.drafts.filter(function(x){return x.lead_id===lead.id});
        var site=b.sites.find(function(s){return s.lead_id===lead.id});
        var open=drafts.find(function(x){return (x.status==="unpaid"||x.status==="draft")&&Date.parse(x.expires_at)>now})||drafts.find(function(x){return x.status==="paid"});
        var paid=lead.status==="paid"||!!site;
        var draft=!site?open:null;
        var details=(site&&site.details)||(draft&&draft.details)||null;
        var ownVideo=site?!!site.hero_video_url:!!(draft&&draft.details&&draft.details.media&&draft.details.media.hero);
        var st=paid?(site?(!site.active?"Paid · switched off":(ownVideo?"Paid · live · own video":"Paid · live · needs video")):"Paid · publishing"):
          (open?(open.status==="draft"?"Still filling the form":"Preview open until "+fmt(open.expires_at)+(ownVideo?" · own video":"")):"Not paid · preview erased");
        var cls=paid?(site&&!site.active?"off":(site&&!ownVideo?"unpaid":"paid")):(open?"unpaid":"expired");
        var row={key:"b-"+lead.id,tpl:"baraat",names:lead.groom_name+" & "+lead.bride_name,phone:lead.whatsapp,created:lead.created_at,paidAt:lead.paid_at,paid:paid,status:st,cls:cls,
          url:site&&site.active?siteUrl(site.slug):"",preview:draft&&draft.status!=="draft"||draft&&Object.keys(draft.photos||{}).length?"/api/admin/preview/baraat/"+draft.id:"",
          wedding:lead.wedding_date,details:details,site:site,draft:draft,lead:lead,count:lead.drafts_count,active:paid||!!open};
        leads.push(row);if(row.active)rows.push(row);
      });
    }
    var by=function(a,b){return String(b.created||"").localeCompare(String(a.created||""))};
    state.rows=rows.sort(by);state.leads=leads.sort(by);
  }
  function filter(list,tpl,pay,q){
    return list.filter(function(r){
      if(tpl!=="all"&&r.tpl!==tpl)return false;
      if(pay==="paid"&&!r.paid)return false;
      if(pay==="unpaid"&&r.paid)return false;
      if(q&&(String(r.names)+" "+digits(r.phone)+" "+String(r.phone)).toLowerCase().indexOf(q)<0)return false;
      return true;
    });
  }
  function rowHtml(r,leadsView){
    var acts=[];
    if(r.url)acts.push('<a class="btn small" target="_blank" rel="noopener" href="'+esc(r.url)+'">Website</a>');
    if(r.preview)acts.push('<a class="btn light small" target="_blank" rel="noopener" href="'+esc(r.preview)+'">Preview</a>');
    if(!leadsView||r.lead)acts.push('<button class="btn light small" type="button" data-edit="'+esc(r.key)+'">Edit</button>');
    var sub=[r.tpl==="baraat"?"Baraat":"Ram Mandir"];
    if(r.wedding)sub.push("Wedding "+day(r.wedding));
    if(r.extra)sub.push(r.extra);
    if(leadsView&&r.count>1)sub.push("filled "+r.count+" times");
    var when=(leadsView?"Filled ":"Created ")+fmt(r.created)+(r.paidAt?" · paid "+fmt(r.paidAt):"");
    return '<div class="item"><div class="avatar'+(r.tpl==="baraat"?" baraat":"")+'" aria-hidden="true">'+initials(r.names)+'</div>'+
      '<div class="who"><div class="names">'+esc(r.names)+'</div><div class="sub">'+esc(sub.join(" · "))+'</div></div>'+
      '<div class="phone">'+(waLink(r.phone)||'<span class="sub">No number</span>')+'</div>'+
      '<div class="state"><span class="badge '+r.cls+'">'+esc(r.status)+'</span><span class="sub">'+esc(when)+'</span></div>'+
      '<div class="acts">'+acts.join("")+'</div></div>';
  }
  function render(){
    var d=state.data;if(!d)return;
    $("notes").textContent=(d.errors||[]).join(" · ");
    var all=state.rows,paid=all.filter(function(r){return r.paid}).length;
    $("cHome").textContent=all.length;$("cLeads").textContent=state.leads.length;
    var needVideo=all.filter(function(r){return r.site&&!r.site.hero_video_url}).length;
    $("stats").innerHTML=[[paid,"Paid websites","accent"],[all.length-paid,"Previews open now"],[needVideo,"Baraat sites waiting for their video"],[state.leads.filter(function(r){return !r.paid}).length,"Leads who did not pay"]]
      .map(function(s){return '<div class="stat '+(s[2]||"")+'"><b>'+s[0]+'</b><span>'+s[1]+'</span></div>'}).join("");
    var rows=filter(all,state.tpl,state.pay,state.q);
    $("rows").innerHTML=rows.length?rows.map(function(r){return rowHtml(r,false)}).join(""):'<div class="empty">Nothing here right now.</div>';
    var lr=filter(state.leads,state.ltpl,state.lpay,state.lq);
    $("leadRows").innerHTML=lr.length?lr.map(function(r){return rowHtml(r,true)}).join(""):'<div class="empty">No leads match.</div>';
  }
  $("csv").addEventListener("click",function(){
    var lr=filter(state.leads,state.ltpl,state.lpay,state.lq);
    var cell=function(v){v=String(v==null?"":v);return /[",\\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
    var csv=[["Template","Couple","Phone","Wedding date","Filled the form","Status"]].concat(lr.map(function(r){return [r.tpl==="baraat"?"Baraat":"Ram Mandir",r.names,r.phone,r.wedding||"",fmt(r.created),r.status]}))
      .map(function(a){return a.map(cell).join(",")}).join("\\n");
    var a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="sitaram-leads.csv";a.click();setTimeout(function(){URL.revokeObjectURL(a.href)},1000);
  });

  // ---------- edit panel ----------
  function findRow(key){return state.rows.concat(state.leads).find(function(r){return r.key===key})}
  function ref(r){return r.site?{slug:r.site.slug}:(r.draft?{draftId:r.draft.id}:null)}
  function q(ref){return ref.slug?"slug="+encodeURIComponent(ref.slug):"draft="+encodeURIComponent(ref.draftId)}
  function photoSrc(r,slot){
    if(r.site)return (r.site.photos||{})[slot]||"";
    if(r.draft&&(r.draft.photos||{})[slot])return "/api/admin/baraat-photo/"+r.draft.id+"/"+slot+"?v="+encodeURIComponent(r.draft.photos[slot]);
    return "";
  }
  function setMsg(id,text,kind){var el=$(id);if(el){el.textContent=text||"";el.className="msg"+(kind?" "+kind:"")}}

  function openEditor(key,keepOpen){
    var r=findRow(key);
    if(!r){if($("editor").open)$("editor").close();return}
    state.editKey=key;
    $("edTitle").textContent=r.names;
    $("edSub").innerHTML='<span class="sub">'+(r.tpl==="baraat"?"Baraat":"Ram Mandir")+'</span><span class="badge '+r.cls+'">'+esc(r.status)+'</span>'+(r.phone?'<span class="phone">'+waLink(r.phone)+'</span>':"");
    $("edLinks").innerHTML=(r.url?'<a class="btn small" target="_blank" rel="noopener" href="'+esc(r.url)+'">Website</a>':"")+(r.preview?'<a class="btn light small" target="_blank" rel="noopener" href="'+esc(r.preview)+'">Preview</a>':"");
    var html="";
    if(r.tpl==="baraat")html=baraatEditor(r);else html=ramEditor(r);
    $("edBody").innerHTML=html;
    if(!keepOpen&&!$("editor").open)$("editor").showModal();
  }
  $("edClose").addEventListener("click",function(){$("editor").close()});
  $("editor").addEventListener("close",function(){state.editKey=null});

  function input(name,label,value,type,extra){return '<label class="field'+(extra||"")+'"><span>'+esc(label)+'</span><input name="'+name+'" type="'+(type||"text")+'" value="'+esc(value||"")+'"></label>'}

  function baraatEditor(r){
    var d=r.details||{},target=ref(r);
    var out="";
    if(!target){
      return '<div class="sec"><div class="sec-h"><h3>Contact</h3></div><p class="sub">This couple did not pay and their preview data was erased after 24 hours. Only the lead is kept:</p>'+
        '<div class="grid2"><div><div class="sub">Groom &amp; bride</div><div class="names">'+esc(r.names)+'</div></div><div><div class="sub">WhatsApp</div>'+(waLink(r.phone)||"—")+'</div></div></div>';
    }
    out+='<form class="sec" id="detForm"><div class="sec-h"><h3>Details</h3></div><div class="grid2">'+
      input("groom","Groom's name",d.groom)+input("bride","Bride's name",d.bride)+
      input("whatsapp","WhatsApp number",d.whatsapp,"tel")+input("date","Wedding date",d.date,"date")+
      input("venueName","Venue name",d.venueName)+input("venueAddress","Venue address",d.venueAddress)+
      input("venueLink","Venue map link (optional)",d.venueLink,"url"," wide")+
      '<label class="field wide"><span>About the couple (optional)</span><textarea name="about" maxlength="600">'+esc(d.about||"")+'</textarea></label>'+
      '</div><div class="row"><button class="btn" type="submit">Save details</button><span class="msg" id="detMsg"></span></div></form>';
    out+='<div class="sec"><div class="sec-h"><h3>Photos</h3><span class="sub">Groom 1 &amp; Bride 1 are required</span></div><div class="photos">'+
      SLOTS.map(function(s){var src=photoSrc(r,s);return '<div class="slot"><div class="img'+(src?"":" none")+'" style="'+(src?"background-image:url(&quot;"+esc(src)+"&quot;)":"")+'">'+(src?"":"+")+'</div><span class="lbl">'+esc(slotName(s))+'</span><div class="acts"><button class="btn light small" type="button" data-photo="'+s+'">'+(src?"Replace":"Add")+'</button>'+(src&&!REQUIRED[s]?'<button class="btn danger small" type="button" data-photo-remove="'+s+'" aria-label="Remove">×</button>':"")+'</div></div>'}).join("")+
      '</div><input type="file" accept="image/*" id="photoInput" hidden><div class="msg" id="photoMsg" style="margin-top:8px"></div></div>';
    var media=r.site?{hero:r.site.hero_video_url,poster:r.site.hero_poster_url}:((r.draft&&r.draft.details&&r.draft.details.media)||{});
    out+='<div class="sec video"><div class="sec-h"><h3>Hero video</h3></div>'+
      (media.hero?'<p class="hint" style="margin-bottom:12px">Their own video is showing'+(r.site?" on the live website.":" in their preview, and moves to the website when they pay.")+'</p><video controls muted playsinline preload="metadata" src="'+esc(media.hero)+'"'+(media.poster?' poster="'+esc(media.poster)+'"':"")+'></video>':
        '<p class="hint">Still the sample Ram &amp; Sita video. Make theirs in Flow and upload the MP4 here'+(r.site?"":" — it shows in their preview straight away and moves to the website when they pay")+'.</p>')+
      '<div class="row file"><input type="file" accept="video/mp4" id="vidMain" aria-label="Hero video MP4"><button class="btn go small" type="button" id="vidUpload">Upload<span class="dot"><svg viewBox="0 0 12 12" fill="none" stroke="#fff" stroke-width="1.8" aria-hidden="true"><path d="M2 10 10 2M4 2h6v6"/></svg></span></button></div>'+
      '<p class="hint" style="margin-top:14px">Optional smaller copy for phones (720p MP4)</p><div class="row file" style="margin-top:6px"><input type="file" accept="video/mp4" id="vid720" aria-label="Phone copy MP4"></div>'+
      '<div class="progress hide" id="vidProg"><i></i></div><div class="msg" id="vidMsg" style="margin-top:6px"></div>'+
      (media.hero?'<div class="row"><button class="btn danger small" type="button" id="vidClear">Go back to the sample video</button></div>':"")+'</div>';
    if(r.site){
      out+='<div class="sec"><div class="sec-h"><h3>Website</h3></div><label class="switch"><input type="checkbox" id="siteActive"'+(r.site.active?" checked":"")+'> Website is online</label><p class="hint">Switch it off to hide '+esc(siteUrl(r.site.slug))+' from guests (it answers "not found" until you switch it back on).</p><div class="msg" id="actMsg"></div></div>';
    }
    return out;
  }

  function ramEditor(r){
    var out="";
    if(r.lead){
      out+='<form class="sec" id="rmLeadForm"><div class="sec-h"><h3>Lead</h3></div><div class="grid2">'+input("couple_names","Couple names",r.lead.couple_names)+input("phone","Phone / WhatsApp",r.lead.phone,"tel")+
        '</div><div class="row"><button class="btn" type="submit">Save</button><span class="msg" id="rmLeadMsg"></span></div></form>';
    }
    if(r.couple){
      out+='<form class="sec" id="rmCoupleForm"><div class="sec-h"><h3>Website</h3></div><div class="grid2">'+input("title","Page title",r.couple.title," wide")+input("contact","Contact number",r.couple.contact,"tel")+
        '<label class="switch wide"><input type="checkbox" name="active"'+(r.couple.active?" checked":"")+'> Website is online</label>'+
        '</div><p class="hint">The wording, photos and events on the page are edited in the website builder.</p><div class="row"><button class="btn" type="submit">Save</button><span class="msg" id="rmCoupleMsg"></span></div></form>';
    }
    if(!out)out='<div class="sec"><p class="sub">Nothing to edit here.</p></div>';
    if(r.lead&&!r.couple&&!r.preview&&!r.paid)out+='<div class="sec"><p class="sub">The preview data was erased after 24 hours. Only the lead is kept.</p></div>';
    return out;
  }

  // shrink a photo before upload (longest side 1600 px, JPEG)
  function compress(file){
    return new Promise(function(resolve){
      var url=URL.createObjectURL(file),img=new Image();
      img.onload=function(){try{var k=Math.min(1,1600/Math.max(img.width,img.height)),c=document.createElement("canvas");c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext("2d").drawImage(img,0,0,c.width,c.height);c.toBlob(function(b){URL.revokeObjectURL(url);resolve(b||file)},"image/jpeg",.82)}catch(_){URL.revokeObjectURL(url);resolve(file)}};
      img.onerror=function(){URL.revokeObjectURL(url);resolve(file)};img.src=url;
    });
  }
  function posterFrom(file){
    return new Promise(function(resolve){
      var v=document.createElement("video"),url=URL.createObjectURL(file),done=false;
      function finish(b){if(done)return;done=true;URL.revokeObjectURL(url);resolve(b)}
      v.muted=true;v.playsInline=true;v.preload="auto";v.src=url;
      v.addEventListener("loadeddata",function(){v.currentTime=Math.min(0.3,(v.duration||1)/4)});
      v.addEventListener("seeked",function(){try{var c=document.createElement("canvas");c.width=v.videoWidth;c.height=v.videoHeight;c.getContext("2d").drawImage(v,0,0);c.toBlob(finish,"image/jpeg",.85)}catch(_){finish(null)}});
      v.addEventListener("error",function(){finish(null)});setTimeout(function(){finish(null)},15000);
    });
  }
  function sendRaw(path,blob,onProgress){
    return new Promise(function(resolve,reject){
      var x=new XMLHttpRequest();x.open("POST","/api/admin/"+path);
      x.setRequestHeader("Content-Type",blob.type||"application/octet-stream");
      x.upload.onprogress=function(e){if(e.lengthComputable&&onProgress)onProgress(e.loaded/e.total)};
      x.onload=function(){var j={};try{j=JSON.parse(x.responseText)}catch(_){}
        if(x.status===401){showLogin();return reject(new Error("Please log in again."))}
        x.status>=200&&x.status<300?resolve(j):reject(new Error(j.error||("HTTP "+x.status)))};
      x.onerror=function(){reject(new Error("Upload failed — check your connection."))};x.send(blob);
    });
  }

  var pendingSlot=null;
  $("edBody").addEventListener("submit",async function(e){
    e.preventDefault();
    var r=findRow(state.editKey);if(!r)return;
    var f=e.target,data=Object.fromEntries(new FormData(f).entries()),btn=f.querySelector("button[type=submit]");btn.disabled=true;
    try{
      if(f.id==="detForm"){setMsg("detMsg","Saving…");await post("baraat/details",Object.assign({details:data},ref(r)));setMsg("detMsg","Saved.","good")}
      if(f.id==="rmLeadForm"){setMsg("rmLeadMsg","Saving…");await post("ram-mandir/update",{kind:"lead",id:r.lead.id,fields:data});setMsg("rmLeadMsg","Saved.","good")}
      if(f.id==="rmCoupleForm"){setMsg("rmCoupleMsg","Saving…");data.active=!!f.querySelector("[name=active]").checked;await post("ram-mandir/update",{kind:"couple",id:r.couple.id,fields:data});setMsg("rmCoupleMsg","Saved.","good")}
      await load();
    }catch(err){setMsg(f.id==="detForm"?"detMsg":f.id==="rmLeadForm"?"rmLeadMsg":"rmCoupleMsg",err.message,"bad")}
    finally{btn.disabled=false}
  });
  $("edBody").addEventListener("click",async function(e){
    var r=findRow(state.editKey);if(!r)return;
    var b=e.target.closest("[data-photo]");
    if(b){pendingSlot=b.dataset.photo;$("photoInput").value="";$("photoInput").click();return}
    var rm=e.target.closest("[data-photo-remove]");
    if(rm&&confirm("Remove this photo from their "+(r.site?"website":"preview")+"?")){
      setMsg("photoMsg","Removing…");
      try{await post("baraat/photo-remove",Object.assign({slot:rm.dataset.photoRemove},ref(r)));await load();setMsg("photoMsg","Removed.","good")}catch(err){setMsg("photoMsg",err.message,"bad")}
      return;
    }
    if(e.target.id==="vidUpload")return uploadVideo(r);
    if(e.target.id==="vidClear"&&confirm("Show the sample Ram & Sita video again?")){
      try{await post("baraat-media/clear",ref(r));await load()}catch(err){setMsg("vidMsg",err.message,"bad")}
    }
  });
  $("edBody").addEventListener("change",async function(e){
    var r=findRow(state.editKey);if(!r)return;
    if(e.target.id==="photoInput"&&pendingSlot){
      var file=e.target.files[0];if(!file)return;
      setMsg("photoMsg","Uploading "+pendingSlot.replace("-"," ")+"…");
      try{var blob=await compress(file);await sendRaw("baraat/photo?"+q(ref(r))+"&slot="+pendingSlot,blob);await load();setMsg("photoMsg","Photo updated.","good")}
      catch(err){setMsg("photoMsg",err.message,"bad")}
      pendingSlot=null;
    }
    if(e.target.id==="siteActive"){
      var on=e.target.checked;
      try{await post("baraat/active",{slug:r.site.slug,active:on});await load();setMsg("actMsg",on?"The website is online.":"The website is switched off.","good")}
      catch(err){e.target.checked=!on;setMsg("actMsg",err.message,"bad")}
    }
  });
  async function uploadVideo(r){
    var file=$("vidMain").files[0],f720=$("vid720").files[0],btn=$("vidUpload"),prog=$("vidProg"),bar=prog.querySelector("i");
    if(!file){setMsg("vidMsg","Choose the MP4 video first.","bad");return}
    if(file.size>50*1024*1024||(f720&&f720.size>50*1024*1024)){setMsg("vidMsg","Videos must be under 50 MB.","bad");return}
    btn.disabled=true;prog.classList.remove("hide");var where=q(ref(r));
    try{
      setMsg("vidMsg","Uploading video…");
      await sendRaw("baraat-media?"+where+"&kind=hero",file,function(p){bar.style.width=Math.round(p*100)+"%"});
      if(f720){setMsg("vidMsg","Uploading the phone copy…");bar.style.width="0";await sendRaw("baraat-media?"+where+"&kind=hero720",f720,function(p){bar.style.width=Math.round(p*100)+"%"})}
      setMsg("vidMsg","Making the poster image…");
      var poster=await posterFrom(file);if(poster)await sendRaw("baraat-media?"+where+"&kind=poster",poster);
      await load();
      setMsg("vidMsg",r.site?"Done — the website shows the new video within a minute.":"Done — it shows in their preview now and moves to the website when they pay.","good");
    }catch(err){setMsg("vidMsg",err.message,"bad")}
    finally{if($("vidUpload"))$("vidUpload").disabled=false}
  }
  document.addEventListener("click",function(e){var b=e.target.closest("[data-edit]");if(b)openEditor(b.dataset.edit)});
  load();
})();
</script>
</body>
</html>`;
}
