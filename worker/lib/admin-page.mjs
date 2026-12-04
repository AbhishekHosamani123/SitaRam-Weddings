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
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<title>Admin — SitaRam Weddings</title>
<link rel="icon" href="/favicon.ico" sizes="any">
<style>
@font-face{font-family:"Nichrome";src:url("/landing/fonts/nichrome-bold.woff") format("woff");font-weight:700;font-display:swap}
@font-face{font-family:"Neue Montreal";src:url("/landing/fonts/neuemontreal-regular.otf") format("opentype");font-weight:400;font-display:swap}
@font-face{font-family:"Neue Montreal";src:url("/landing/fonts/neuemontreal-medium.otf") format("opentype");font-weight:500;font-display:swap}
:root{--bg:#f8eee8;--bg2:#f8e6da;--paper:#fffdfb;--ink:#000;--soft:#3b2a24;--muted:#7a645b;--brand:#ff5400;--ok:#137a43;--warn:#b26a00;--bad:#b3261e;--line:rgba(0,0,0,.1);
  --fd:"Nichrome","Arial Narrow",Arial,sans-serif;--fu:"Neue Montreal",Arial,Helvetica,sans-serif}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 var(--fu)}
:focus-visible{outline:2.5px solid var(--brand);outline-offset:2px}
button,input,select,textarea{font:inherit}
.hide{display:none!important}
.login{min-height:100vh;display:grid;place-items:center;padding:20px}
.card{background:var(--paper);border-radius:24px;padding:28px;box-shadow:0 10px 40px rgba(0,0,0,.08)}
.login .card{width:100%;max-width:380px}
.login img{height:40px;width:auto;display:block;margin-bottom:18px}
h1,h2{font-family:var(--fd);text-transform:uppercase;font-weight:700;line-height:.95;margin:0}
h1{font-size:40px}h2{font-size:28px}h3{margin:0 0 8px;font-size:16px}
.field{display:flex;flex-direction:column;gap:5px;font-size:13px;color:var(--muted)}
.field input,.field textarea{height:42px;padding:0 12px;border:1.5px solid var(--line);border-radius:10px;background:#fff;color:var(--ink);font-size:15px}
.field textarea{height:auto;min-height:84px;padding:10px 12px;resize:vertical}
.login .field{margin-top:18px;font-size:15px;color:var(--ink)}.login .field input{height:46px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 16px;border:0;border-radius:999px;background:var(--ink);color:#fff;cursor:pointer;text-decoration:none;font-weight:500;white-space:nowrap}
.btn:hover{background:var(--brand)}.btn:disabled{opacity:.5;cursor:wait}
.btn.light{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}.btn.light:hover{background:var(--ink);color:#fff}
.btn.danger{background:#fff;color:var(--bad);box-shadow:inset 0 0 0 1.5px rgba(179,38,30,.35)}.btn.danger:hover{background:var(--bad);color:#fff}
.btn.small{min-height:32px;padding:0 12px;font-size:13px}
.err{color:var(--bad);min-height:1.4em;margin:10px 0 0;font-size:14px}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px clamp(14px,3vw,32px);background:rgba(248,238,232,.94);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.top img{height:34px;width:auto}.top .grow{flex:1}.top .tag{font-family:var(--fd);text-transform:uppercase;font-size:22px}
.tabs{display:inline-flex;gap:4px;background:#fff;border-radius:999px;padding:4px;box-shadow:inset 0 0 0 1.5px var(--line)}
.tabs button{border:0;background:transparent;border-radius:999px;padding:7px 18px;cursor:pointer;font-weight:500}
.tabs button.on{background:var(--ink);color:#fff}
.tabs .count{opacity:.6;font-weight:400;margin-left:4px}
main{padding:20px clamp(14px,3vw,32px) 60px;max-width:1400px;margin:0 auto}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.stat{background:var(--paper);border-radius:18px;padding:16px 18px}
.stat b{display:block;font-family:var(--fd);font-size:40px;line-height:1}.stat span{color:var(--muted);font-size:13px}
.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:20px 0 10px}
.seg{display:inline-flex;background:#fff;border-radius:999px;padding:3px;box-shadow:inset 0 0 0 1.5px var(--line)}
.seg button{border:0;background:transparent;border-radius:999px;padding:6px 14px;cursor:pointer}
.seg button.on{background:var(--ink);color:#fff}
.search{flex:1;min-width:200px;height:40px;padding:0 14px;border:1.5px solid var(--line);border-radius:999px;background:#fff}
.notes{margin:12px 0 0;padding:10px 14px;border-radius:12px;background:#fff3e0;color:var(--warn);font-size:14px}.notes:empty{display:none}
.hint{color:var(--muted);font-size:13px;margin:4px 0 0}
table{width:100%;border-collapse:separate;border-spacing:0 8px}
th{text-align:left;font-weight:500;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:0 12px}
td{background:var(--paper);padding:12px;vertical-align:top}
td:first-child{border-radius:14px 0 0 14px}td:last-child{border-radius:0 14px 14px 0}
.names{font-weight:500}.sub{color:var(--muted);font-size:13px}
.tpl{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:500;background:var(--bg2)}
.tpl.baraat{background:#ffe2cf;color:#a33a00}
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:500}
.badge:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
.paid{background:#e3f5ea;color:var(--ok)}.unpaid{background:#fff3e0;color:var(--warn)}.expired{background:#f1ecea;color:var(--muted)}.demo{background:#eef0ff;color:#3946a8}.off{background:#fde8e6;color:var(--bad)}
.actions{display:flex;flex-wrap:wrap;gap:6px}
.wa{color:var(--ok);text-decoration:none;font-weight:500}
.empty{text-align:center;color:var(--muted);padding:40px}
/* edit panel */
dialog{border:0;padding:0;border-radius:24px;width:min(980px,calc(100% - 24px));max-height:calc(100vh - 32px);background:var(--paper);box-shadow:0 24px 80px rgba(0,0,0,.3)}
dialog::backdrop{background:rgba(0,0,0,.45);backdrop-filter:blur(3px)}
.ed-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;padding:18px 22px;background:var(--paper);border-bottom:1px solid var(--line)}
.ed-head .grow{flex:1}
.ed-body{padding:20px 22px 26px;display:grid;gap:22px}
.sec{background:#fff;border-radius:18px;padding:18px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.grid2 .wide{grid-column:1/-1}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px}
.msg{font-size:13px;min-height:1.2em}.msg.bad{color:var(--bad)}.msg.good{color:var(--ok)}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:10px}
.slot{background:var(--bg);border-radius:14px;padding:6px;display:flex;flex-direction:column;gap:6px}
.slot .img{aspect-ratio:1;border-radius:10px;background:var(--bg2) center/cover no-repeat;display:grid;place-items:center;color:var(--muted);font-size:12px}
.slot .lbl{font-size:12px;color:var(--muted);text-align:center}
.slot .acts{display:flex;gap:4px}.slot .acts button{flex:1;min-height:28px;padding:0 6px;font-size:12px}
.video video{width:100%;max-width:420px;border-radius:12px;background:#000;display:block;margin-top:8px}
.video input[type=file]{max-width:100%;font-size:13px}
.progress{height:6px;border-radius:9px;background:var(--bg2);overflow:hidden;margin-top:10px}.progress i{display:block;height:100%;width:0;background:var(--brand);transition:width .2s}
.switch{display:inline-flex;align-items:center;gap:8px;cursor:pointer}
@media(max-width:860px){
  thead{display:none}table,tbody,tr,td{display:block;width:100%}
  tr.r{background:var(--paper);border-radius:16px;margin-bottom:10px;padding:6px 0}
  td{background:transparent;padding:6px 14px}td:first-child,td:last-child{border-radius:0}
  .grid2{grid-template-columns:1fr}
}
</style>
</head>
<body>
<section class="login hide" id="login">
  <form class="card" id="loginForm">
    <img src="/landing/logo.webp" alt="SitaRam Weddings" width="640" height="187">
    <h1>Admin</h1>
    <label class="field"><span>Password</span><input type="password" id="pw" autocomplete="current-password" required autofocus></label>
    <p class="err" id="loginErr" role="alert"></p>
    <button class="btn" type="submit" id="loginBtn" style="width:100%">Log in</button>
  </form>
</section>

<section class="hide" id="app">
  <header class="top">
    <img src="/landing/logo.webp" alt="SitaRam Weddings" width="640" height="187"><span class="tag">Admin</span>
    <div class="tabs" id="tabs" role="tablist"><button class="on" data-tab="home" role="tab">Home<span class="count" id="cHome"></span></button><button data-tab="leads" role="tab">Leads<span class="count" id="cLeads"></span></button></div>
    <span class="grow"></span>
    <button class="btn light small" id="refresh" type="button">Refresh</button>
    <button class="btn small" id="logout" type="button">Log out</button>
  </header>
  <main>
    <p class="notes" id="notes"></p>
    <section id="homeTab">
      <div class="stats" id="stats"></div>
      <div class="bar">
        <div class="seg" id="fTpl"><button class="on" data-v="all">All templates</button><button data-v="ram-mandir">Ram Mandir</button><button data-v="baraat">Baraat</button></div>
        <div class="seg" id="fPay"><button class="on" data-v="all">All</button><button data-v="paid">Paid</button><button data-v="unpaid">Preview open</button></div>
        <input class="search" id="q" type="search" placeholder="Search name or number">
      </div>
      <p class="hint">Paid websites, and previews still inside their 24 hours. An unpaid preview leaves this page when its data is erased; the couple stays in Leads.</p>
      <table>
        <thead><tr><th>Template</th><th>Couple</th><th>WhatsApp / phone</th><th>Created</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </section>
    <section id="leadsTab" class="hide">
      <div class="bar">
        <div class="seg" id="lTpl"><button class="on" data-v="all">All templates</button><button data-v="ram-mandir">Ram Mandir</button><button data-v="baraat">Baraat</button></div>
        <div class="seg" id="lPay"><button class="on" data-v="all">All</button><button data-v="paid">Paid</button><button data-v="unpaid">Not paid</button></div>
        <input class="search" id="lq" type="search" placeholder="Search name or number">
        <button class="btn light small" id="csv" type="button">Download CSV</button>
      </div>
      <p class="hint">Everyone who filled a form. Names and numbers are kept for follow-up even after an unpaid preview is erased.</p>
      <table>
        <thead><tr><th>Template</th><th>Couple</th><th>WhatsApp / phone</th><th>Filled the form</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody id="leadRows"></tbody>
      </table>
    </section>
  </main>
</section>

<dialog id="editor" aria-labelledby="edTitle">
  <div class="ed-head"><div class="grow"><h2 id="edTitle">Edit</h2><div class="sub" id="edSub"></div></div><span id="edLinks" class="actions"></span><button class="btn light small" type="button" id="edClose">Close</button></div>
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
  function waLink(p){var d=digits(p);if(!d)return "";if(d.length===10)d="91"+d;return '<a class="wa" target="_blank" rel="noopener" href="https://wa.me/'+d+'">'+esc(p)+'</a>'}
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
    if(r.url)acts.push('<a class="btn small" target="_blank" rel="noopener" href="'+esc(r.url)+'">Open website</a>');
    if(r.preview)acts.push('<a class="btn light small" target="_blank" rel="noopener" href="'+esc(r.preview)+'">View preview</a>');
    if(!leadsView||r.lead)acts.push('<button class="btn light small" type="button" data-edit="'+esc(r.key)+'">Edit</button>');
    return '<tr class="r"><td><span class="tpl '+(r.tpl==="baraat"?"baraat":"")+'">'+(r.tpl==="baraat"?"Baraat":"Ram Mandir")+'</span></td>'+
      '<td><div class="names">'+esc(r.names)+'</div>'+(r.wedding?'<div class="sub">Wedding: '+esc(day(r.wedding))+'</div>':"")+(r.extra?'<div class="sub">'+esc(r.extra)+'</div>':"")+(leadsView&&r.count>1?'<div class="sub">Filled the form '+esc(r.count)+' times</div>':"")+'</td>'+
      '<td>'+(waLink(r.phone)||'<span class="sub">—</span>')+'</td>'+
      '<td><span class="sub">'+esc(fmt(r.created))+'</span>'+(r.paidAt?'<div class="sub">Paid '+esc(fmt(r.paidAt))+'</div>':"")+'</td>'+
      '<td><span class="badge '+r.cls+'">'+esc(r.status)+'</span></td>'+
      '<td><div class="actions">'+acts.join("")+'</div></td></tr>';
  }
  function render(){
    var d=state.data;if(!d)return;
    $("notes").textContent=(d.errors||[]).join(" · ");
    var all=state.rows,paid=all.filter(function(r){return r.paid}).length;
    $("cHome").textContent=all.length;$("cLeads").textContent=state.leads.length;
    var needVideo=all.filter(function(r){return r.site&&!r.site.hero_video_url}).length;
    $("stats").innerHTML=[[paid,"paid websites"],[all.length-paid,"previews open now"],[needVideo,"Baraat sites waiting for their video"],[state.leads.length,"leads in total"],[state.leads.filter(function(r){return !r.paid}).length,"leads who did not pay"]]
      .map(function(s){return '<div class="stat"><b>'+s[0]+'</b><span>'+s[1]+'</span></div>'}).join("");
    var rows=filter(all,state.tpl,state.pay,state.q);
    $("rows").innerHTML=rows.length?rows.map(function(r){return rowHtml(r,false)}).join(""):'<tr><td colspan="6" class="empty">Nothing here right now.</td></tr>';
    var lr=filter(state.leads,state.ltpl,state.lpay,state.lq);
    $("leadRows").innerHTML=lr.length?lr.map(function(r){return rowHtml(r,true)}).join(""):'<tr><td colspan="6" class="empty">No leads yet.</td></tr>';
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
    $("edSub").innerHTML=esc((r.tpl==="baraat"?"Baraat":"Ram Mandir")+" · ")+'<span class="badge '+r.cls+'">'+esc(r.status)+'</span>';
    $("edLinks").innerHTML=(r.url?'<a class="btn small" target="_blank" rel="noopener" href="'+esc(r.url)+'">Open website</a>':"")+(r.preview?'<a class="btn light small" target="_blank" rel="noopener" href="'+esc(r.preview)+'">View preview</a>':"");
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
      return '<div class="sec"><h3>Contact</h3><p class="sub">This couple did not pay and their preview data was erased after 24 hours. Only the lead is kept:</p>'+
        '<div class="grid2"><div><div class="sub">Groom &amp; bride</div><div class="names">'+esc(r.names)+'</div></div><div><div class="sub">WhatsApp</div>'+(waLink(r.phone)||"—")+'</div></div></div>';
    }
    out+='<form class="sec" id="detForm"><h3>Details</h3><div class="grid2">'+
      input("groom","Groom's name",d.groom)+input("bride","Bride's name",d.bride)+
      input("whatsapp","WhatsApp number",d.whatsapp,"tel")+input("date","Wedding date",d.date,"date")+
      input("venueName","Venue name",d.venueName)+input("venueAddress","Venue address",d.venueAddress)+
      input("venueLink","Venue map link (optional)",d.venueLink,"url"," wide")+
      '<label class="field wide"><span>About the couple (optional)</span><textarea name="about" maxlength="600">'+esc(d.about||"")+'</textarea></label>'+
      '</div><div class="row"><button class="btn" type="submit">Save details</button><span class="msg" id="detMsg"></span></div></form>';
    out+='<div class="sec"><h3>Photos</h3><p class="hint">Replace any photo. The first groom and bride photos are required; the others can be removed.</p><div class="photos" style="margin-top:10px">'+
      SLOTS.map(function(s){var src=photoSrc(r,s);return '<div class="slot"><div class="img" style="'+(src?"background-image:url(&quot;"+esc(src)+"&quot;)":"")+'">'+(src?"":"Empty")+'</div><div class="lbl">'+esc(s.replace("-"," "))+'</div><div class="acts"><button class="btn light small" type="button" data-photo="'+s+'">'+(src?"Replace":"Add")+'</button>'+(src&&!REQUIRED[s]?'<button class="btn danger small" type="button" data-photo-remove="'+s+'">×</button>':"")+'</div></div>'}).join("")+
      '</div><input type="file" accept="image/*" id="photoInput" hidden><div class="msg" id="photoMsg" style="margin-top:8px"></div></div>';
    var media=r.site?{hero:r.site.hero_video_url,poster:r.site.hero_poster_url}:((r.draft&&r.draft.details&&r.draft.details.media)||{});
    out+='<div class="sec video"><h3>Hero video</h3>'+
      (media.hero?'<p class="sub">Their own video is showing'+(r.site?" on the live website.":" in their preview, and moves to the website when they pay.")+'</p><video controls muted playsinline preload="metadata" src="'+esc(media.hero)+'"'+(media.poster?' poster="'+esc(media.poster)+'"':"")+'></video>':
        '<p class="sub">Still the sample Ram &amp; Sita video. Make theirs in Flow and upload the MP4 here'+(r.site?"":" — it shows in their preview straight away and moves to the website when they pay")+'.</p>')+
      '<div class="row"><input type="file" accept="video/mp4" id="vidMain"><button class="btn small" type="button" id="vidUpload">Upload video</button></div>'+
      '<p class="hint">Optional smaller copy for phones (720p MP4):</p><div class="row" style="margin-top:4px"><input type="file" accept="video/mp4" id="vid720"></div>'+
      '<div class="progress hide" id="vidProg"><i></i></div><div class="msg" id="vidMsg" style="margin-top:6px"></div>'+
      (media.hero?'<div class="row"><button class="btn danger small" type="button" id="vidClear">Go back to the sample video</button></div>':"")+'</div>';
    if(r.site){
      out+='<div class="sec"><h3>Website</h3><label class="switch"><input type="checkbox" id="siteActive"'+(r.site.active?" checked":"")+'> Website is online</label><p class="hint">Switch it off to hide '+esc(siteUrl(r.site.slug))+' from guests (it answers "not found" until you switch it back on).</p><div class="msg" id="actMsg"></div></div>';
    }
    return out;
  }

  function ramEditor(r){
    var out="";
    if(r.lead){
      out+='<form class="sec" id="rmLeadForm"><h3>Lead</h3><div class="grid2">'+input("couple_names","Couple names",r.lead.couple_names)+input("phone","Phone / WhatsApp",r.lead.phone,"tel")+
        '</div><div class="row"><button class="btn" type="submit">Save</button><span class="msg" id="rmLeadMsg"></span></div></form>';
    }
    if(r.couple){
      out+='<form class="sec" id="rmCoupleForm"><h3>Website</h3><div class="grid2">'+input("title","Page title",r.couple.title," wide")+input("contact","Contact number",r.couple.contact,"tel")+
        '<label class="switch" style="align-self:end"><input type="checkbox" name="active"'+(r.couple.active?" checked":"")+'> Website is online</label>'+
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
