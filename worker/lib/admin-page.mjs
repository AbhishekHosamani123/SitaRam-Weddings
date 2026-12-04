/**
 * /admin — the main admin dashboard page. Static HTML + script; holds no
 * password and no data. Everything comes from /api/admin/* after login.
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
button,input,select{font:inherit}
.hide{display:none!important}
/* login */
.login{min-height:100vh;display:grid;place-items:center;padding:20px}
.card{background:var(--paper);border-radius:24px;padding:28px;box-shadow:0 10px 40px rgba(0,0,0,.08)}
.login .card{width:100%;max-width:380px}
.login img{height:40px;width:auto;display:block;margin-bottom:18px}
h1,h2{font-family:var(--fd);text-transform:uppercase;font-weight:700;line-height:.95;margin:0}
h1{font-size:40px}h2{font-size:26px}
.field{display:flex;flex-direction:column;gap:6px;margin-top:18px}
.field input{height:46px;padding:0 14px;border:1.5px solid var(--line);border-radius:12px;background:#fff}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 16px;border:0;border-radius:999px;background:var(--ink);color:#fff;cursor:pointer;text-decoration:none;font-weight:500;white-space:nowrap}
.btn:hover{background:var(--brand)}.btn:disabled{opacity:.5;cursor:wait}
.btn.light{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}.btn.light:hover{background:var(--ink);color:#fff}
.btn.small{min-height:32px;padding:0 12px;font-size:13px}
.err{color:var(--bad);min-height:1.4em;margin:10px 0 0;font-size:14px}
/* app */
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:14px;padding:12px clamp(14px,3vw,32px);background:rgba(248,238,232,.94);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.top img{height:34px;width:auto}.top .grow{flex:1}.top .tag{font-family:var(--fd);text-transform:uppercase;font-size:22px}
main{padding:20px clamp(14px,3vw,32px) 60px;max-width:1400px;margin:0 auto}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.stat{background:var(--paper);border-radius:18px;padding:16px 18px}
.stat b{display:block;font-family:var(--fd);font-size:40px;line-height:1}
.stat span{color:var(--muted);font-size:13px}
.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:22px 0 12px}
.seg{display:inline-flex;background:#fff;border-radius:999px;padding:3px;box-shadow:inset 0 0 0 1.5px var(--line)}
.seg button{border:0;background:transparent;border-radius:999px;padding:6px 14px;cursor:pointer}
.seg button.on{background:var(--ink);color:#fff}
.search{flex:1;min-width:200px;height:40px;padding:0 14px;border:1.5px solid var(--line);border-radius:999px;background:#fff}
.notes{margin:12px 0 0;padding:10px 14px;border-radius:12px;background:#fff3e0;color:var(--warn);font-size:14px}
.notes:empty{display:none}
table{width:100%;border-collapse:separate;border-spacing:0 8px}
th{text-align:left;font-weight:500;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:0 12px}
td{background:var(--paper);padding:12px;vertical-align:top}
td:first-child{border-radius:14px 0 0 14px}td:last-child{border-radius:0 14px 14px 0}
.names{font-weight:500}.sub{color:var(--muted);font-size:13px}
.tpl{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:500;background:var(--bg2)}
.tpl.baraat{background:#ffe2cf;color:#a33a00}
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:500;white-space:nowrap}
.badge:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.paid{background:#e3f5ea;color:var(--ok)}.unpaid{background:#fff3e0;color:var(--warn)}.expired{background:#f1ecea;color:var(--muted)}.demo{background:#eef0ff;color:#3946a8}
.actions{display:flex;flex-wrap:wrap;gap:6px}
.wa{color:var(--ok);text-decoration:none;font-weight:500}
.details td{padding:0 12px 14px;background:transparent}
.dbox{background:#fff;border-radius:16px;padding:16px 18px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px}
.kv{display:grid;grid-template-columns:120px 1fr;gap:4px 12px;font-size:14px}.kv dt{color:var(--muted)}.kv dd{margin:0;word-break:break-word}
.thumbs{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.thumbs img{width:64px;height:64px;object-fit:cover;border-radius:10px;background:var(--bg2)}
.video h3{margin:0 0 8px;font-size:15px}
.video .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
.video input[type=file]{max-width:100%;font-size:13px}
.video video{width:100%;max-width:360px;border-radius:12px;margin-top:8px;background:#000}
.progress{height:6px;border-radius:9px;background:var(--bg2);overflow:hidden;margin-top:8px}.progress i{display:block;height:100%;width:0;background:var(--brand);transition:width .2s}
.msg{font-size:13px;margin-top:6px}.msg.bad{color:var(--bad)}.msg.good{color:var(--ok)}
.empty{text-align:center;color:var(--muted);padding:40px}
@media(max-width:860px){
  thead{display:none}table,tbody,tr,td{display:block;width:100%}
  tr.row{background:var(--paper);border-radius:16px;margin-bottom:10px;padding:6px 0}
  td{background:transparent;padding:6px 14px}td:first-child,td:last-child{border-radius:0}
  .details{margin:-6px 0 12px}.dbox{grid-template-columns:1fr}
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
    <span class="grow"></span>
    <button class="btn light small" id="refresh" type="button">Refresh</button>
    <button class="btn small" id="logout" type="button">Log out</button>
  </header>
  <main>
    <div class="stats" id="stats"></div>
    <p class="notes" id="notes"></p>
    <div class="bar">
      <div class="seg" id="fTpl"><button class="on" data-v="all">All templates</button><button data-v="ram-mandir">Ram Mandir</button><button data-v="baraat">Baraat</button></div>
      <div class="seg" id="fPay"><button class="on" data-v="all">All</button><button data-v="paid">Paid</button><button data-v="unpaid">Not paid</button></div>
      <input class="search" id="q" type="search" placeholder="Search name or number">
    </div>
    <table>
      <thead><tr><th>Template</th><th>Couple</th><th>WhatsApp / phone</th><th>Created</th><th>Status</th><th>Open</th></tr></thead>
      <tbody id="rows"></tbody>
    </table>
  </main>
</section>

<script>
(function(){
  "use strict";
  var $=function(id){return document.getElementById(id)};
  var ORIGIN=location.origin;
  var state={data:null,tpl:"all",pay:"all",q:"",open:{}};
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
  function showLogin(){$("app").classList.add("hide");$("login").classList.remove("hide");setTimeout(function(){$("pw").focus()},50)}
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
  [["fTpl","tpl"],["fPay","pay"]].forEach(function(p){
    $(p[0]).addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;state[p[1]]=b.dataset.v;Array.from($(p[0]).children).forEach(function(x){x.classList.toggle("on",x===b)});render()});
  });
  $("q").addEventListener("input",function(){state.q=this.value.trim().toLowerCase();render()});

  async function load(){
    $("refresh").disabled=true;
    try{state.data=await api("data");showApp();render()}
    catch(err){if($("login").classList.contains("hide"))$("notes").textContent=err.message}
    finally{$("refresh").disabled=false}
  }

  // one row per couple, across both templates
  function buildRows(d){
    var out=[],now=Date.now();
    if(d.ramMandir){
      var rm=d.ramMandir,usedSlugs={};
      rm.leads.forEach(function(lead){
        var drafts=rm.drafts.filter(function(x){return x.lead_id===lead.id});
        var slugDraft=drafts.find(function(x){return x.couple_slug});
        var live=drafts.find(function(x){return x.status==="unpaid"&&Date.parse(x.expires_at)>now})||drafts.find(function(x){return x.status==="paid"});
        var paid=lead.payment_status==="paid"||drafts.some(function(x){return x.status!=="unpaid"});
        if(slugDraft)usedSlugs[slugDraft.couple_slug]=1;
        var st=paid?(slugDraft?"Paid · live":"Paid · not published yet"):(live?"Not paid · preview open until "+fmt(live.expires_at):"Not paid · preview deleted");
        out.push({tpl:"ram-mandir",names:lead.couple_names,phone:lead.phone,created:lead.created_at,paid:paid,status:st,
          cls:paid?"paid":(live?"unpaid":"expired"),
          url:slugDraft?siteUrl(slugDraft.couple_slug):"",preview:live&&!slugDraft?"/api/admin/preview/ram-mandir/"+live.id:"",
          paidAt:lead.paid_at,key:"rm-"+lead.id});
      });
      rm.couples.forEach(function(c){
        if(usedSlugs[c.slug])return;
        var paid=c.payment_status==="paid";
        out.push({tpl:c.template||"ram-mandir",names:c.title||c.slug,phone:c.contact,created:c.created_at,paid:paid,
          status:(c.demo?"Demo site":(paid?"Paid · live":"Site exists · not marked paid"))+(c.active?"":" · switched off"),
          cls:c.demo?"demo":(paid?"paid":"unpaid"),url:siteUrl(c.slug),preview:"",key:"rc-"+c.id,extra:"Added by "+(c.source||"admin")});
      });
    }
    if(d.baraat){
      var b=d.baraat;
      b.leads.forEach(function(lead){
        var drafts=b.drafts.filter(function(x){return x.lead_id===lead.id});
        var site=b.sites.find(function(s){return s.lead_id===lead.id});
        var live=drafts.find(function(x){return (x.status==="unpaid"||x.status==="draft")&&Date.parse(x.expires_at)>now})||drafts.find(function(x){return x.status==="paid"});
        var paid=lead.status==="paid"||!!site;
        var latest=drafts[0];
        var details=(site&&site.details)||(latest&&latest.details)||null;
        var st=paid?(site?(site.hero_video_url?"Paid · live · own video":"Paid · live · needs video"):"Paid · publishing"):
          (live?(live.status==="draft"?"Filling the form…":"Not paid · preview open until "+fmt(live.expires_at)):"Not paid · preview deleted");
        out.push({tpl:"baraat",names:lead.groom_name+" & "+lead.bride_name,phone:lead.whatsapp,created:lead.created_at,paid:paid,status:st,
          cls:paid?(site&&!site.hero_video_url?"unpaid":"paid"):(live?"unpaid":"expired"),
          url:site?siteUrl(site.slug):"",preview:live&&!site?"/api/admin/preview/baraat/"+live.id:"",
          wedding:lead.wedding_date,details:details,site:site,draft:latest,count:lead.drafts_count,key:"b-"+lead.id,paidAt:lead.paid_at});
      });
    }
    out.sort(function(a,b){return String(b.created||"").localeCompare(String(a.created||""))});
    return out;
  }

  function render(){
    var d=state.data;if(!d)return;
    $("notes").textContent=(d.errors||[]).join(" · ");
    var all=buildRows(d);
    var paid=all.filter(function(r){return r.paid}).length;
    var open=all.filter(function(r){return !r.paid&&r.cls==="unpaid"}).length;
    var needVideo=all.filter(function(r){return r.site&&!r.site.hero_video_url}).length;
    $("stats").innerHTML=[
      [all.length,"couples in total"],[paid,"paid"],[all.length-paid,"not paid"],[open,"previews open now"],[needVideo,"Baraat sites waiting for their video"]
    ].map(function(s){return '<div class="stat"><b>'+s[0]+'</b><span>'+s[1]+'</span></div>'}).join("");
    var rows=all.filter(function(r){
      if(state.tpl!=="all"&&r.tpl!==state.tpl)return false;
      if(state.pay==="paid"&&!r.paid)return false;
      if(state.pay==="unpaid"&&r.paid)return false;
      if(state.q&&(String(r.names)+" "+digits(r.phone)+" "+String(r.phone)).toLowerCase().indexOf(state.q)<0)return false;
      return true;
    });
    if(!rows.length){$("rows").innerHTML='<tr><td colspan="6" class="empty">Nothing here yet.</td></tr>';return}
    $("rows").innerHTML=rows.map(function(r){
      var acts=[];
      if(r.url)acts.push('<a class="btn small" target="_blank" rel="noopener" href="'+esc(r.url)+'">Open website</a>');
      if(r.preview)acts.push('<a class="btn light small" target="_blank" rel="noopener" href="'+esc(r.preview)+'">View preview</a>');
      if(r.tpl==="baraat")acts.push('<button class="btn light small" type="button" data-toggle="'+esc(r.key)+'">'+(state.open[r.key]?"Hide details":"Details"+(r.site?" & video":""))+'</button>');
      if(!acts.length)acts.push('<span class="sub">—</span>');
      var main='<tr class="row"><td><span class="tpl '+(r.tpl==="baraat"?"baraat":"")+'">'+(r.tpl==="baraat"?"Baraat":"Ram Mandir")+'</span></td>'+
        '<td><div class="names">'+esc(r.names)+'</div>'+(r.wedding?'<div class="sub">Wedding: '+esc(day(r.wedding))+'</div>':"")+(r.extra?'<div class="sub">'+esc(r.extra)+'</div>':"")+'</td>'+
        '<td>'+(waLink(r.phone)||'<span class="sub">—</span>')+'</td>'+
        '<td><span class="sub">'+esc(fmt(r.created))+'</span>'+(r.paidAt?'<div class="sub">Paid '+esc(fmt(r.paidAt))+'</div>':"")+'</td>'+
        '<td><span class="badge '+r.cls+'">'+esc(r.status)+'</span></td>'+
        '<td><div class="actions">'+acts.join("")+'</div></td></tr>';
      if(r.tpl==="baraat"&&state.open[r.key])main+='<tr class="details"><td colspan="6">'+detailsHtml(r)+'</td></tr>';
      return main;
    }).join("");
  }

  function detailsHtml(r){
    var d=r.details||{};
    var link=d.venueLink?'<a target="_blank" rel="noopener" href="'+esc(d.venueLink)+'">'+esc(d.venueLink)+'</a>':"—";
    var kv=[["Groom",d.groom],["Bride",d.bride],["WhatsApp",d.whatsapp],["Wedding date",day(d.date)],["Venue",d.venueName],["Address",d.venueAddress],["About",d.about],["Tags",(d.tags||[]).join(", ")]]
      .map(function(p){return '<dt>'+esc(p[0])+'</dt><dd>'+esc(p[1]||"—")+'</dd>'}).join("")+'<dt>Venue link</dt><dd>'+link+'</dd>'+
      (r.site?'<dt>Website</dt><dd><a target="_blank" rel="noopener" href="'+esc(siteUrl(r.site.slug))+'">'+esc(siteUrl(r.site.slug))+'</a></dd>':"")+
      (r.count>1?'<dt>Forms sent</dt><dd>'+esc(r.count)+'</dd>':"");
    var thumbs="";
    if(r.site&&r.site.photos){thumbs=Object.keys(r.site.photos).sort().map(function(s){return '<img loading="lazy" alt="'+esc(s)+'" title="'+esc(s)+'" src="'+esc(r.site.photos[s])+'">'}).join("")}
    else if(r.draft&&r.draft.photos&&r.preview){thumbs=Object.keys(r.draft.photos).sort().map(function(s){return '<img loading="lazy" alt="'+esc(s)+'" title="'+esc(s)+'" src="/api/admin/baraat-photo/'+esc(r.draft.id)+'/'+esc(s)+'">'}).join("")}
    var left='<div><dl class="kv">'+kv+'</dl>'+(thumbs?'<div class="thumbs">'+thumbs+'</div>':'<p class="sub">Photos are deleted with an unpaid preview after 24 hours.</p>')+'</div>';
    var right='<div class="video">';
    if(r.site){
      var s=r.site;
      right+='<h3>Hero video</h3>'+(s.hero_video_url?'<div class="sub">Their own video is live.</div><video controls muted playsinline preload="metadata" src="'+esc(s.hero_video_url)+'"'+(s.hero_poster_url?' poster="'+esc(s.hero_poster_url)+'"':"")+'></video>':'<div class="sub">Still showing the sample Ram &amp; Sita video. Make theirs in Flow, then upload the MP4 here.</div>')+
        '<div class="row"><input type="file" accept="video/mp4" data-video="'+esc(s.slug)+'"><button class="btn small" type="button" data-upload="'+esc(s.slug)+'">Upload video</button></div>'+
        '<div class="sub" style="margin-top:6px">Optional smaller copy for phones (720p MP4):</div><div class="row"><input type="file" accept="video/mp4" data-video720="'+esc(s.slug)+'"></div>'+
        '<div class="progress hide" data-prog="'+esc(s.slug)+'"><i></i></div><div class="msg" data-msg="'+esc(s.slug)+'"></div>'+
        (s.hero_video_url?'<div class="row"><button class="btn light small" type="button" data-clear="'+esc(s.slug)+'">Go back to the sample video</button></div>':"");
    }else{
      right+='<h3>Hero video</h3><div class="sub">You can upload their video once they have paid and the website is live.</div>';
    }
    return '<div class="dbox">'+left+right+'</div></div>';
  }

  // first frame of the video as the poster image (shown before the video plays)
  function posterFrom(file){
    return new Promise(function(resolve){
      var v=document.createElement("video"),url=URL.createObjectURL(file),done=false;
      function finish(b){if(done)return;done=true;URL.revokeObjectURL(url);resolve(b)}
      v.muted=true;v.playsInline=true;v.preload="auto";v.src=url;
      v.addEventListener("loadeddata",function(){v.currentTime=Math.min(0.3,(v.duration||1)/4)});
      v.addEventListener("seeked",function(){
        try{var c=document.createElement("canvas");c.width=v.videoWidth;c.height=v.videoHeight;c.getContext("2d").drawImage(v,0,0);c.toBlob(finish,"image/jpeg",.85)}catch(_){finish(null)}
      });
      v.addEventListener("error",function(){finish(null)});
      setTimeout(function(){finish(null)},15000);
    });
  }
  function send(slug,kind,blob,onProgress){
    return new Promise(function(resolve,reject){
      var x=new XMLHttpRequest();
      x.open("POST","/api/admin/baraat-media?slug="+encodeURIComponent(slug)+"&kind="+kind);
      x.setRequestHeader("Content-Type",blob.type||"application/octet-stream");
      x.upload.onprogress=function(e){if(e.lengthComputable&&onProgress)onProgress(e.loaded/e.total)};
      x.onload=function(){var j={};try{j=JSON.parse(x.responseText)}catch(_){}
        if(x.status===401){showLogin();return reject(new Error("Please log in again."))}
        x.status>=200&&x.status<300?resolve(j):reject(new Error(j.error||("HTTP "+x.status)))};
      x.onerror=function(){reject(new Error("Upload failed — check your connection."))};
      x.send(blob);
    });
  }
  async function upload(slug){
    var input=document.querySelector('[data-video="'+CSS.escape(slug)+'"]');
    var input720=document.querySelector('[data-video720="'+CSS.escape(slug)+'"]');
    var msg=document.querySelector('[data-msg="'+CSS.escape(slug)+'"]');
    var prog=document.querySelector('[data-prog="'+CSS.escape(slug)+'"]');
    var file=input&&input.files[0];
    msg.className="msg";
    if(!file){msg.textContent="Choose the MP4 video first.";msg.className="msg bad";return}
    if(file.size>50*1024*1024){msg.textContent="The video must be under 50 MB.";msg.className="msg bad";return}
    var btn=document.querySelector('[data-upload="'+CSS.escape(slug)+'"]');btn.disabled=true;prog.classList.remove("hide");
    var bar=prog.querySelector("i");
    try{
      msg.textContent="Uploading video…";
      await send(slug,"hero",file,function(p){bar.style.width=Math.round(p*100)+"%"});
      var f720=input720&&input720.files[0];
      if(f720){msg.textContent="Uploading the phone copy…";bar.style.width="0";await send(slug,"hero720",f720,function(p){bar.style.width=Math.round(p*100)+"%"})}
      msg.textContent="Making the poster image…";
      var poster=await posterFrom(file);
      if(poster)await send(slug,"poster",poster);
      msg.textContent="Done — the website shows the new video within a minute.";msg.className="msg good";
      await load();
    }catch(err){msg.textContent=err.message;msg.className="msg bad"}
    finally{btn.disabled=false}
  }
  $("rows").addEventListener("click",async function(e){
    var t=e.target.closest("[data-toggle]");
    if(t){state.open[t.dataset.toggle]=!state.open[t.dataset.toggle];render();return}
    var u=e.target.closest("[data-upload]");
    if(u){upload(u.dataset.upload);return}
    var c=e.target.closest("[data-clear]");
    if(c&&confirm("Show the sample Ram & Sita video on this website again?")){
      c.disabled=true;
      try{await api("baraat-media/clear",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({slug:c.dataset.clear})});await load()}
      catch(err){alert(err.message);c.disabled=false}
    }
  });
  load();
})();
</script>
</body>
</html>`;
}
