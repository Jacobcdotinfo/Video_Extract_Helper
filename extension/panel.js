"use strict";
const $=id=>document.getElementById(id), C=LocalStreamCore;
let tabId,items=[],jobs=[],chosen=null,view="media",disposed=false,knownState="",pollTimer,refreshing=false,scanBusy=false,helperReady=false,alwaysAsk=false;
let chosenQualities=new Map(),dismissed=new Set(),openMenus=new Set(),knownMediaIds=new Set();
const downloadFeedback=new Map();
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;return node;};
const rpc=async(msg)=>{const r=await browser.runtime.sendMessage({tabId,...msg});if(!r?.ok)throw new Error(r?.error||"Extension unavailable.");return r;};
function status(text,error=false){$("status").textContent=text;$("status").classList.toggle("error",error);}
function bytes(n){if(!n)return"";let i=0;const units=["B","KB","MB","GB","TB"];while(n>=1024&&i<4){n/=1024;i++;}return n.toFixed(i?1:0)+" "+units[i];}
function time(n){return Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");}
const qualityId=v=>v?v.width+"x"+v.height:"auto";
const qualityFor=x=>x.variants?.find(v=>qualityId(v)===chosenQualities.get(x.id))||x.variants?.[0]||null;
const direct=x=>x?.kind==="direct";
const defaultLabel=x=>direct(x)?(x.ext?"Save "+x.ext.toUpperCase():"Save original"):x.audioOnly?"Save audio":"Save MP4";
const audioFormat=f=>["mp3","m4a","wav","flac","ogg","opus"].includes(f);
function selectView(name){view=name;for(const n of ["media","jobs"]){$(n+"-tab").setAttribute("aria-pressed",String(n===name));$(n+"-view").hidden=n!==name;}if(name==="jobs")$("composer").hidden=true;}
function getName(x){return x.title||C.candidateName(x.url,x.title,x.ext);}
function button(text,fn,cls){const b=el("button",cls,text);b.onclick=fn;return b;}
const feedbackKey=(x,target=tabId)=>JSON.stringify([target,x.id||x.url]);
const feedbackFor=x=>x?downloadFeedback.get(feedbackKey(x)):null;
const busyFeedback=f=>f?.phase==="pending"||f?.phase==="added";
function paintButton(b,label,f,disabled=false){
  b.textContent=f?.phase==="pending"?"Adding…":f?.phase==="added"?"✓ Added":label;
  b.disabled=!!disabled||busyFeedback(f);
  b.classList.toggle("is-pending",f?.phase==="pending");
  b.classList.toggle("is-added",f?.phase==="added");
  b.setAttribute("aria-busy",String(f?.phase==="pending"));
}
function paintComposer(){
  const f=feedbackFor(chosen);
  paintButton($("save"),"Save",f,!chosen||$("format").value!=="original"&&!helperReady||$("format").value==="original"&&!direct(chosen));
  $("compose-feedback").textContent=f?.phase==="error"?f.message:"";
  $("compose-feedback").hidden=f?.phase!=="error";
}
function repaintFeedback(target){
  if(target===tabId&&!disposed){renderMedia();paintComposer();}
}
async function submit(x,format,mode,q,requireAudio,videoOnly=false,saveAs=alwaysAsk){
  const target=tabId,key=feedbackKey(x,target);
  if(busyFeedback(downloadFeedback.get(key)))return false;
  if(x.protected){status("Protected or encrypted media is not supported.",true);return false;}
  const pending={phase:"pending"};
  downloadFeedback.set(key,pending);repaintFeedback(target);
  function finish(phase,message){
    const f={phase,message};downloadFeedback.set(key,f);repaintFeedback(target);
    if(target===tabId&&!disposed)status(message,phase==="error");
    setTimeout(()=>{
      if(downloadFeedback.get(key)===f){downloadFeedback.delete(key);repaintFeedback(target);}
    },phase==="added"?2200:15000);
  }
  try{
    if(format!=="original"&&!helperReady)throw new Error("Install the optional companion from GitHub, then click Check again.");
    await rpc({op:"start",tabId:target,id:x.id,manual:x.manual?x.url:undefined,manualKind:x.kind,name:x.customName||getName(x),format,mode,quality:q?{width:q.width,height:q.height}:null,requireAudio,videoOnly,saveAs});
    finish("added","Added to the download queue.");void refresh();return true;
  }catch(e){finish("error",e.message||"Could not add download.");return false;}
}
function renderMedia(){
  const root=$("media-list"),q=$("search").value.toLowerCase();root.replaceChildren();
  const list=items.filter(x=>!dismissed.has(x.id)),filt=list.filter(x=>(getName(x)+" "+x.host+" "+x.kind).toLowerCase().includes(q));
  $("count").textContent=list.length;
  if(!filt.length){root.append(el("div","empty",list.length?"No matching videos.":"Play a video or scan the page to discover media."));return;}
  for(const x of filt){
    const card=el("article","media-card"),top=el("div","top"),thumb=el("div","thumb","▶"),detail=el("div","details");
    if(x.thumbnail){const img=el("img");img.alt="";img.referrerPolicy="no-referrer";img.src=x.thumbnail;img.onerror=()=>{img.remove();thumb.prepend(document.createTextNode("▶"));};thumb.replaceChildren(img);}
    if(x.duration)thumb.append(el("span","duration",time(x.duration)));
    detail.append(el("div","type",x.kind==="dash"?"DASH • "+(x.audioOnly?"AUDIO":"VIDEO"):x.kind==="hls"?"HLS • "+(x.audioOnly?"AUDIO":"VIDEO"):x.audioOnly?"DIRECT • AUDIO":"DIRECT • VIDEO"),el("div","title",getName(x)),el("div","meta",x.host));
    const dismiss=button("×",()=>{dismissed.add(x.id);renderMedia();},"dismiss");dismiss.title="Hide this entry";dismiss.setAttribute("aria-label","Hide this entry");
    top.append(thumb,detail,dismiss);card.append(top);
    const quality=el("div","quality"),select=el("select");select.setAttribute("aria-label","Video quality");
    const variants=x.variants||[];
    if(variants.length){for(const v of variants){const opt=el("option","",v.width+"×"+v.height+(v.bytes?" · "+(v.estimated?"~":"")+bytes(v.bytes):v.bandwidth?" · "+Math.round(v.bandwidth/1000)+" kbps":""));opt.value=qualityId(v);select.append(opt);}select.value=qualityId(qualityFor(x));}
    else {const opt=el("option","",x.audioOnly?"Best audio":x.metadata==="pending"?"Reading qualities…":x.size?"Best available · "+bytes(x.size):"Best available");opt.value="auto";select.append(opt);}
    select.onchange=()=>{chosenQualities.set(x.id,select.value);};
    quality.append(select);card.append(quality);
    if(x.metadata==="unavailable")card.append(el("p","hint","Playlist details unavailable. The companion may still be able to process it."));
    if(!direct(x)&&!helperReady&&!x.protected)card.append(el("p","hint","Requires optional companion for this stream."));
    if(x.protected)card.append(el("p","hint","Protected stream — download disabled."));
    const actions=el("div","actions"),f=feedbackFor(x);
    const label=defaultLabel(x);
    const primary=button(label,()=>direct(x)?submit(x,"original","copy",null,false):submit(x,x.audioOnly?"mp3":"mp4",x.audioOnly?"encode":"copy",x.audioOnly?null:qualityFor(x),!x.audioOnly&&x.hasAudio!==false),"primary");
    paintButton(primary,label,f,x.protected||x.metadata==="pending"||!direct(x)&&!helperReady);
    if(!direct(x)&&!helperReady)primary.title="Install optional companion to download this stream";
    const more=button(openMenus.has(x.id)?"▴":"⋯",()=>{openMenus.has(x.id)?openMenus.delete(x.id):openMenus.add(x.id);renderMedia();},"more");more.setAttribute("aria-label","More download options");more.setAttribute("aria-expanded",String(openMenus.has(x.id)));
    actions.append(primary,more);card.append(actions);
    if(f?.phase==="error"){const error=el("p","download-error",f.message);error.setAttribute("role","status");card.append(error);}
    if(openMenus.has(x.id)){
      const menu=el("div","menu");
      const custom=button("Download as…",()=>openComposer(x));
      custom.disabled=busyFeedback(f)||!!x.protected||!direct(x)&&!helperReady;
      menu.append(custom);
      if(direct(x)){
        const original=button("Original file (Firefox Save As)",()=>submit(x,"original","copy",null,false,false,true));
        original.disabled=busyFeedback(f)||!!x.protected;menu.append(original);
      }
      for(const b of [button("Audio only (MP3)",()=>submit(x,"mp3","encode",null,false)),button("Video only (MP4, no audio)",()=>submit(x,"mp4","copy",qualityFor(x),false,true))]){
        b.disabled=busyFeedback(f)||!!x.protected||!helperReady;
        if(!helperReady)b.title="Requires optional companion";
        menu.append(b);
      }
      if(!helperReady)menu.append(el("p","hint","Conversion and audio extraction require the optional companion."));
      menu.append(button("Copy media URL",async()=>{try{await navigator.clipboard.writeText(x.url);status("Media URL copied.");}catch{status("Clipboard unavailable.",true);}}));
      card.append(menu);
    }
    root.append(card);
  }
}
function renderJobs(){
  const root=$("jobs-list");root.replaceChildren();
  $("resume-queue").hidden=!jobs.some(j=>j.kind==="native"&&j.status==="queued")||jobs.some(j=>j.kind==="native"&&["starting","running","canceling"].includes(j.status));
  $("job-count").textContent=jobs.filter(j=>["queued","starting","running","canceling"].includes(j.status)).length;
  if(!jobs.length){root.append(el("div","empty","Downloads will appear here."));return;}
  for(const j of jobs){
    const card=el("article","job-card"),line=el("div","line");
    line.append(el("div","title",j.name+" · "+j.format.toUpperCase()),el("span","status-tag",j.status));
    card.append(line,el("p","meta",j.message||""));
    if(j.elapsed||j.speed)card.append(el("p","meta",[j.elapsed?.split(".")[0],j.speed].filter(Boolean).join(" · ")));
    if(j.output)card.append(el("p","meta",j.output));
    if(j.kind==="browser"&&j.status==="running"){
      const progress=el("progress","download-progress");progress.max=100;if(j.totalBytes>0)progress.value=Math.min(100,100*(j.bytesReceived||0)/j.totalBytes);card.append(progress);
      card.append(el("p","meta",(bytes(j.bytesReceived)||"0 B")+(j.totalBytes?" / "+bytes(j.totalBytes):"")));
    }
    if(j.kind==="browser"&&j.status==="done")card.append(button("Show in folder",async()=>{try{await rpc({op:"showDownload",id:j.id});}catch(e){status(e.message,true);}}));
    if(["queued","running","starting"].includes(j.status))card.append(button("Cancel",async()=>{try{await rpc({op:"cancel",id:j.id});await refresh();}catch(e){status(e.message,true);}}));
    root.append(card);
  }
  $("job-count").textContent=jobs.filter(j=>["queued","starting","running","canceling"].includes(j.status)).length;
}
async function scan(silent=false){
  if(scanBusy||tabId==null)return;
  scanBusy=true;const target=tabId;$("scan").disabled=true;
  try{const r=await rpc({op:"scan",tabId:target});if(tabId===target){if(!silent)status(r.denied?"Page scan unavailable; network detections remain.":"Page scan complete.");await refresh();}}
  catch(e){if(!silent)status(e.message,true);}
  finally{scanBusy=false;$("scan").disabled=false;}
}
async function refresh(){
  if(disposed||tabId==null||refreshing)return;refreshing=true;const target=tabId;
  try{const r=await rpc({op:"state",tabId:target});if(target!==tabId)return;
    const key=JSON.stringify({items:r.items.map(({lastSeen,...x})=>x),jobs:r.jobs});
    if(key!==knownState){knownState=key;items=r.items;jobs=r.jobs;renderMedia();renderJobs();}
    if(items.some(x=>!knownMediaIds.has(x.id))){for(const x of items)knownMediaIds.add(x.id);if(!scanBusy)setTimeout(()=>{if(tabId===target)scan(true);},300);}
  }catch(e){status(e.message,true);}finally{refreshing=false;}
}
function openComposer(x){
  chosen=x;selectView("media");$("composer").hidden=false;$("out-name").value=getName(x);
  $("format").value=direct(x)?"original":x.audioOnly?"mp3":"mp4";
  $("mode").value=x.audioOnly?"encode":"copy";$("allow-silent").checked=x.hasAudio===false;$("save-as").checked=alwaysAsk;updateMode();paintComposer();$("composer").scrollIntoView({block:"nearest"});
}
function updateMode(){
  const fmt=$("format").value;
  for(const opt of $("format").querySelectorAll?.("option")||[])opt.disabled=opt.value==="original"?!direct(chosen):!helperReady;
  $("mode").disabled=fmt==="original"||!helperReady;
  $("allow-silent").disabled=fmt==="original"||audioFormat(fmt)||!helperReady;
  $("save-as-row").hidden=fmt!=="original";
  $("mode-help").textContent=fmt==="original"?"Downloads unchanged through Firefox.":!helperReady?"Requires the optional companion from GitHub.":$("mode").value==="copy"?"Lossless remux; choose Convert if codecs are incompatible.":"Converts locally using FFmpeg.";
  paintComposer();
}
async function check(){
  $("connection").textContent="Checking optional companion…";
  $("ping").disabled=true;$("check-inline").disabled=true;
  let timer;
  try{const r=await Promise.race([rpc({op:"ping"}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("Companion check timed out.")),12000);})]),p=r.reply;if(!p.ffmpeg||!p.ffprobe||p.version!=="0.2.0")throw new Error("Companion needs repair or an update.");
    helperReady=true;$("folder").textContent=p.folder||"Downloads/LocalStream";$("connection").textContent="FFmpeg and FFprobe ready";$("footer-status").textContent="Companion ready";$("ready-dot").className="dot good";
  }catch(e){helperReady=false;$("folder").textContent="Not installed / unavailable";$("connection").textContent="Optional companion not ready. Direct downloads still work."; $("footer-status").textContent="Browser ready";$("ready-dot").className="dot good";}
  finally{if(timer!=null&&typeof clearTimeout!=="undefined")clearTimeout(timer);$("choose-folder").disabled=!helperReady;$("helper-notice").hidden=helperReady;$("ping").disabled=false;$("check-inline").disabled=false;renderMedia();if(chosen)updateMode();}
}
$("settings").onclick=()=>{$("settings-panel").hidden=!$("settings-panel").hidden;};
$("folder-shortcut").onclick=()=>{$("settings-panel").hidden=false;};
$("ping").onclick=check;$("check-inline").onclick=check;
$("always-ask").onchange=()=>{alwaysAsk=$("always-ask").checked;browser.storage?.local?.set({alwaysAsk}).catch(()=>{});};
$("choose-folder").onclick=async()=>{$("choose-folder").disabled=true;try{const r=await rpc({op:"chooseFolder"});$("folder").textContent=r.reply.folder||"";status(r.reply.changed?"Download folder updated.":"Folder unchanged.");}catch(e){status(e.message,true);}finally{$("choose-folder").disabled=false;}};
$("search").oninput=renderMedia;$("format").onchange=updateMode;$("mode").onchange=updateMode;
$("media-tab").onclick=()=>selectView("media");$("jobs-tab").onclick=()=>selectView("jobs");
$("close-compose").onclick=()=>{$("composer").hidden=true;chosen=null;paintComposer();};
$("manual-action").onclick=()=>{const u=C.safeURL($("manual-url").value.trim());if(!u){status("Enter a valid HTTP(S) URL.",true);return;}const d=C.classify(u.href)||{kind:$("manual-kind").value,ext:""};openComposer({url:u.href,host:u.host,...d,manual:true,title:C.candidateName(u.href,"",d.ext),variants:[],audioOnly:(d.mime||"").startsWith("audio/")});};
$("save").onclick=async()=>{if(!chosen)return;const x={...chosen,customName:$("out-name").value},fmt=$("format").value,mode=$("mode").value;
 if(fmt==="original"&&!direct(chosen)){status("A playlist requires the optional companion.",true);return;}
 const originalChoice=chosen,target=tabId;
 const ok=await submit(x,fmt,mode,fmt==="original"||audioFormat(fmt)?null:qualityFor(x),!audioFormat(fmt)&&fmt!=="original"&&!$("allow-silent").checked,false,$("save-as").checked);
 if(ok)setTimeout(()=>{if(chosen===originalChoice&&tabId===target){$("composer").hidden=true;chosen=null;paintComposer();}},1100);
};
$("scan").onclick=()=>scan();
$("clear").onclick=async()=>{try{await rpc({op:"clear"});dismissed.clear();knownMediaIds.clear();chosenQualities.clear();await refresh();}catch(e){status(e.message,true);}};
$("resume-queue").onclick=async()=>{try{await rpc({op:"wakeQueue"});await refresh();status("Queue checked.");}catch(e){status(e.message,true);}};
$("clear-jobs").onclick=async()=>{try{await rpc({op:"clearJobs"});await refresh();}catch(e){status(e.message,true);}};
async function syncTab(force=false){
  const [tab]=await browser.tabs.query({active:true,currentWindow:true});if(!tab||tab.id==null)return;
  if(tabId!==tab.id||force){
    tabId=tab.id;knownState="";items=[];dismissed.clear();chosenQualities.clear();openMenus.clear();knownMediaIds.clear();chosen=null;$("composer").hidden=true;$("page-title").textContent=tab.title||"Current tab";renderMedia();await refresh();scan(true);
  }else $("page-title").textContent=tab.title||"Current tab";
}
(async()=>{try{alwaysAsk=!!(await browser.storage?.local?.get("alwaysAsk"))?.alwaysAsk;$("always-ask").checked=alwaysAsk;}catch{}await syncTab();check();pollTimer=setInterval(async()=>{await syncTab();await refresh();},1100);})().catch(e=>status(e.message,true));
browser.tabs.onActivated.addListener(()=>syncTab().catch(()=>{}));
browser.tabs.onUpdated.addListener((id,change)=>{if(id===tabId&&change.status==="complete")syncTab(true).catch(()=>{});});
addEventListener("pagehide",()=>{disposed=true;clearInterval(pollTimer);});
