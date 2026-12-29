"use strict";
const C=LocalStreamCore, M=VEHM, HOST="localstream.companion";
let io=Promise.resolve(), pumpTail=Promise.resolve(), active=null;
const START_TIMEOUT_MS=30000, CANCEL_TIMEOUT_MS=15000;
const nativeBusy=j=>j.kind==="native"&&["starting","running","canceling"].includes(j.status);
const terminal=j=>["done","error","cancelled"].includes(j.status);
const reportQueueError=e=>console.error("Video Extract Helper queue:",e?.name||"Error");
const serial=fn=>{const next=io.then(fn,fn); io=next.catch(()=>{}); return next;};
const get=async(key,fallback)=>(await browser.storage.session.get(key))[key]??fallback;
const set=(key,value)=>browser.storage.session.set({[key]:value});
const mediaKey=id=>"media:"+id;
const now=()=>Date.now();
const manifestKey=id=>"manifest:"+id;
const inFlight=new Set();
browser.action.onClicked.addListener(()=>browser.sidebarAction.open().catch(()=>{}));
function safeThumb(value){
  if(typeof value!=="string")return "";
  if(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)&&value.length<32000)return value;
  return C.safeURL(value)?.href||"";
}
async function readManifest(source){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
  try{
    const res=await fetch(source.url,{credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",signal:ctrl.signal});
    if(!res.ok||!C.safeURL(res.url))throw new Error("Playlist unavailable");
    const reader=res.body.getReader(),decoder=new TextDecoder();let text="",total=0;
    try{while(true){const r=await reader.read();if(r.done)break;total+=r.value.length;if(total>1500000){await reader.cancel();throw new Error("Playlist too large");}text+=decoder.decode(r.value,{stream:true});}
      text+=decoder.decode();
    }finally{reader.releaseLock();}
    return source.kind==="dash"?M.parseMPD(text,res.url):M.parseHLS(text,res.url);
  }finally{clearTimeout(timer);}
}
async function inspect(tabId,row){
  const tag=tabId+"|"+row.url;
  if(inFlight.has(tag)||inFlight.size>=4)return;
  inFlight.add(tag);
  try{
    let result;try{result={meta:await readManifest(row)};}catch{result={error:true};}
    await serial(async()=>{
      const items=await get(mediaKey(tabId),[]),cache=await get(manifestKey(tabId),{});
      const current=M.logicalGroups(items,cache);
      if(!current.some(x=>x.id===row.id&&x.url===row.url))return;
      cache[row.url]=result;await set(manifestKey(tabId),cache);
      await badge(tabId,items,cache);
    });
  }finally{inFlight.delete(tag);}
}
async function badge(tabId,items,cache){
  try{const count=M.logicalGroups(items,cache).length;await browser.action.setBadgeText({tabId,text:count?String(count):""});await browser.action.setBadgeBackgroundColor({tabId,color:"#11776e"});}catch{}
}
async function state(tabId){
  const tab=await browser.tabs.get(tabId);
  const items=await get(mediaKey(tabId),[]),cache=await get(manifestKey(tabId),{});
  const rows=M.logicalGroups(items,cache,tab.title||"");
  for(const row of rows)if(row.metadata==="pending")inspect(tabId,row).catch(()=>{});
  return rows;
}
async function record(tabId, raw, mime, size, type, source, title="",extra={}) {
  if(tabId<0||!Number.isInteger(tabId))return;
  const u=C.safeURL(raw), detected=C.classify(raw,mime,size,type);
  if(!u||!detected)return;
  await serial(async()=>{
    const items=await get(mediaKey(tabId),[]);
    let found=items.find(x=>x.url===u.href);
    if(found){if(source==="Network")found.lastSeen=now();if(size>0)found.size=Math.max(size,found.size||0); if(title)found.title=title.slice(0,200);if(safeThumb(extra.thumbnail))found.thumbnail=safeThumb(extra.thumbnail);for(const k of ["duration","width","height"])if(Number.isFinite(extra[k])&&extra[k]>0)found[k]=extra[k];}
    else items.unshift({id:crypto.randomUUID(),url:u.href,host:u.host,...detected,size:size>0?size:0,source,title:title.slice(0,200),thumbnail:safeThumb(extra.thumbnail),duration:Number.isFinite(extra.duration)?extra.duration:0,width:Number.isFinite(extra.width)?extra.width:0,height:Number.isFinite(extra.height)?extra.height:0,lastSeen:now()});
    await set(mediaKey(tabId),items.slice(0,150));
    await badge(tabId,items,await get(manifestKey(tabId),{}));
  });
}
browser.webRequest.onHeadersReceived.addListener(d=>{
  if(d.tabId<0||d.statusCode<200||d.statusCode>=300)return;
  const h=Object.fromEntries((d.responseHeaders||[]).map(x=>[x.name.toLowerCase(),x.value||""]));
  let length=Number(h["content-length"])||0;
  const total=(h["content-range"]||"").match(/\/(\d+)$/);
  if(total)length=Number(total[1]);
  record(d.tabId,d.url,h["content-type"]||"",length,d.type,"Network").catch(()=>{});
},{urls:["http://*/*","https://*/*"]},["responseHeaders"]);
async function clearTab(tabId) {
  await serial(async()=>{await browser.storage.session.remove([mediaKey(tabId),manifestKey(tabId)]);try{await browser.action.setBadgeText({tabId,text:""});}catch{}});
}
browser.webNavigation.onBeforeNavigate.addListener(d=>{if(d.frameId===0)clearTab(d.tabId).catch(()=>{});});
browser.tabs.onRemoved.addListener(id=>clearTab(id).catch(()=>{}));
async function scan(tabId) {
  const tab=await browser.tabs.get(tabId);
  let denied=false;
  try{
    const frames=await browser.scripting.executeScript({target:{tabId,allFrames:true},func:()=>{
      const results=[];
      const title=e=>{
        const post=e.closest("shreddit-post, article, .thing, [data-post-id]");
        return post?.getAttribute("post-title")||post?.getAttribute("data-title")||post?.querySelector("a.title,h1,h2,[slot=title]")?.textContent?.trim()||e.getAttribute("title")||e.getAttribute("aria-label")||e.closest("figure")?.querySelector("figcaption")?.textContent?.trim()||(document.querySelectorAll("video,audio").length<=1?document.title:"")||"";
      };
      const shot=v=>{
        if(v?.poster)return v.poster;
        try{if(v?.videoWidth&&v?.readyState>=2){const c=document.createElement("canvas");c.width=144;c.height=Math.max(1,Math.round(144*v.videoHeight/v.videoWidth));if(c.height>220){c.width=Math.max(1,Math.round(220*v.videoWidth/v.videoHeight));c.height=220;}c.getContext("2d").drawImage(v,0,0,c.width,c.height);return c.toDataURL("image/jpeg",.6);}}catch{}
        return "";
      };
      for(const e of Array.from(document.querySelectorAll("video,audio,video source,audio source")).slice(0,100)){
        const v=e.closest("video,audio");
        results.push({url:e.currentSrc||e.src||"",mime:e.type||((e.closest("audio")?"audio":"video")+"/unknown"),title:title(e),thumbnail:shot(v),duration:v?.duration||0,width:e.tagName!=="SOURCE"||e.src===v?.currentSrc?v?.videoWidth||0:0,height:e.tagName!=="SOURCE"||e.src===v?.currentSrc?v?.videoHeight||0:0});
      }
      // Reddit old and new page layouts expose the video asset URL on links
      // or player attributes, even when the actual element plays a blob URL.
      if(/(^|\.)reddit\.com$/i.test(location.hostname)){
        for(const e of Array.from(document.querySelectorAll('a[href*="v.redd.it/"],shreddit-player,[data-video-url]')).slice(0,100)){
          const raw=e.href||e.getAttribute("src")||e.getAttribute("data-video-url")||e.getAttribute("data-src")||"";
          try{if(new URL(raw).hostname!=="v.redd.it")continue;}catch{continue;}
          const p=e.closest("shreddit-post,article,.thing,[data-post-id]");
          const v=p?.querySelector("video"),img=p?.querySelector("a.thumbnail img,img[slot=thumbnail]");
          results.push({url:raw,mime:"video/unknown",title:title(e),thumbnail:shot(v)||e.getAttribute("poster")||e.getAttribute("preview")||img?.currentSrc||img?.src||"",duration:v?.duration||0,width:v?.videoWidth||0,height:v?.videoHeight||0});
        }
      }
      return results;
    }});
    for(const frame of frames)for(const x of frame.result||[]) await record(tabId,x.url,x.mime,0,"media","Page",x.title||"",x);
  }catch{denied=true;}
  return {denied};
}
async function updateJob(id,patch,allowed=null){
  return serial(async()=>{
    const jobs=await get("jobs",[]),j=jobs.find(x=>x.id===id);
    if(!j||terminal(j)||allowed&&!allowed.includes(j.status))return false;
    Object.assign(j,patch);
    if(terminal(j)){delete j.url;delete j.audioFallback;}
    await set("jobs",jobs);
    return true;
  });
}
async function listJobs(){return get("jobs",[]);}
async function createJob(job){
  await serial(async()=>{const jobs=await listJobs();jobs.unshift(job);const active=jobs.filter(j=>["queued","running","starting","canceling"].includes(j.status)), terminal=jobs.filter(j=>!active.includes(j)).slice(0,80);await set("jobs",[...active,...terminal]);});
}
function baseJob(name,format,kind){
  return {id:crypto.randomUUID(),name,format,kind,status:"queued",created:now(),message:"Waiting",elapsed:"",speed:""};
}
// Every wakeup gets a turn on this chain. A check that found an empty
// queue can never discard a concurrent enqueue. The sidebar RPC also awaits
// dispatch so Firefox's event page does not reply before the port is opened.
function nativePump(){
  const next=pumpTail.then(async()=>{await initializeQueue();await dispatchNative();});
  pumpTail=next.catch(reportQueueError);
  return next;
}
function keepTimer(session,ms,message){
  clearTimeout(session.timer);
  session.deadline=now()+ms;session.timeoutMessage=message;
  session.timer=setTimeout(()=>finishNative(session,"error",message).catch(reportQueueError),ms);
}
function clearTimer(session){clearTimeout(session.timer);session.timer=null;session.deadline=0;}
async function finishNative(session,status,message,output=""){
  if(active!==session||session.finished)return;
  session.finished=true;
  clearTimer(session);
  try{
    await updateJob(session.id,{status,message,output});
  }finally{
    // Disconnect before allowing another job to take ownership of the slot.
    try{session.port?.disconnect();}catch{}
    if(active===session)active=null;
    nativePump().catch(reportQueueError);
  }
}
async function dispatchNative(){
  if(active){
    // The sidebar polling loop is a second recovery path if the event-page
    // timer has been delayed.
    if(active.deadline&&active.deadline<=now())await finishNative(active,"error",active.timeoutMessage);
    return;
  }
  // Queue selection and transition to starting are serialized with enqueue
  // and cancel, instead of using a stale storage snapshot.
  const claimed=await serial(async()=>{
    const jobs=await get("jobs",[]);
    let changed=false;
    for(const j of jobs)if(nativeBusy(j)){
      j.status="error";j.message="Previous local job lost its connection; retry the download.";
      delete j.url;delete j.audioFallback;changed=true;
    }
    const job=jobs.filter(x=>x.kind==="native"&&x.status==="queued").reverse().sort((a,b)=>a.created-b.created)[0];
    if(!job){if(changed)await set("jobs",jobs);return null;}
    job.status="starting";job.message="Connecting to local FFmpeg";
    await set("jobs",jobs);
    const session={id:job.id,port:null,finished:false,cancelRequested:false,timer:null,deadline:0};
    active=session;
    return {job,session};
  });
  if(!claimed)return;
  const {job,session}=claimed;
  if(session.cancelRequested){await finishNative(session,"cancelled","Removed before download started");return;}
  try{
    const p=browser.runtime.connectNative(HOST);session.port=p;
    p.onMessage.addListener(msg=>{
      if(active!==session||session.finished||!msg)return;
      if(msg.id&&msg.id!==session.id)return;
      if(msg.type==="started"||msg.type==="progress"){
        if(session.cancelRequested)return;
        clearTimer(session);
        updateJob(job.id,{status:"running",message:msg.type==="started"?"Inspecting source with FFprobe":"Processing locally",elapsed:msg.elapsed||"",speed:msg.speed||""},["starting","running"]).catch(reportQueueError);
      }else if(["done","error","cancelled"].includes(msg.type)){
        const status=msg.type==="done"?"done":msg.type==="cancelled"?"cancelled":"error";
        finishNative(session,status,msg.message||status,msg.filename||"").catch(reportQueueError);
      }
    });
    p.onDisconnect.addListener(()=>{
      if(active!==session||session.finished)return;
      const detail=p.error?.message||browser.runtime.lastError?.message||"";
      finishNative(session,"error","Local companion disconnected"+(detail?": "+String(detail).slice(0,240):". Check installation.")).catch(reportQueueError);
    });
    keepTimer(session,START_TIMEOUT_MS,"Local companion did not acknowledge the download within 30 seconds. Check helper in settings.");
    p.postMessage({op:"download",id:job.id,url:job.url,name:job.name,format:job.format,mode:job.mode,sourceKind:job.sourceKind,quality:job.quality||null,requireAudio:!!job.requireAudio,videoOnly:!!job.videoOnly,audioFallback:job.audioFallback||null});
  }catch(e){
    await finishNative(session,"error","Could not start native companion: "+String(e?.message||"Unknown error").slice(0,240));
  }
}
async function start(msg){
  let item;
  if(msg.manual){
    const u=C.safeURL(msg.manual);
    if(!u)throw new Error("Enter a valid HTTP(S) media URL.");
    const detected=C.classify(u.href);
    if(!detected && !["direct","hls","dash"].includes(msg.manualKind))throw new Error("Select a source type for this URL.");
    item={url:u.href,kind:detected?.kind||msg.manualKind,ext:detected?.ext||"",title:""};
  }else item=(await state(msg.tabId)).find(x=>x.id===msg.id);
  if(item?.protected)throw new Error("Encrypted or protected media is not supported.");
  if(!item)throw new Error("Media not found. Scan the current page again.");
  const name=C.safeName(msg.name||item.title||C.candidateName(item.url,item.title,item.ext));
  if(msg.format==="original"){
    if(item.kind!=="direct")throw new Error("Segmented streams require the optional companion.");
    const job=baseJob(name,item.ext||"original","browser");
    await createJob(job);
    try{
      const filename=item.ext&&!name.toLowerCase().endsWith("."+item.ext)?name+"."+item.ext:name;
      const opts={url:item.url,filename,conflictAction:"uniquify"};
      if(msg.saveAs===true)opts.saveAs=true;
      const dlId=await browser.downloads.download(opts);
      const started=await updateJob(job.id,{status:"running",downloadId:dlId,message:"Downloading with Firefox"});
      if(!started){await browser.downloads.cancel(dlId).catch(()=>{});return;}
      await syncBrowserDownloads();
    }catch(e){
      await updateJob(job.id,{status:"error",message:"Firefox did not start the download."});
      throw new Error("Firefox did not start the download (cancelled or unavailable).");
    }
    return;
  }
  if(!C.formats.has(msg.format)||!["copy","encode"].includes(msg.mode))throw new Error("Unsupported output settings.");
  const quality=msg.quality&&item.variants?.find(v=>v.width===msg.quality.width&&v.height===msg.quality.height);
  if(msg.quality&&!quality)throw new Error("Selected quality is no longer available. Refresh the media list.");
  const job={...baseJob(name,msg.format,"native"),url:item.url,sourceKind:item.kind,mode:msg.mode,quality:quality?{width:quality.width,height:quality.height}:null,requireAudio:!!msg.requireAudio,videoOnly:!!msg.videoOnly,audioFallback:item.audioFallback||null};
  await createJob(job);await nativePump();
}
async function syncBrowserDownloads(){
  const jobs=await listJobs();
  for(const j of jobs.filter(x=>x.kind==="browser"&&x.downloadId!=null&&!terminal(x))){
    try{
      const d=(await browser.downloads.search({id:j.downloadId}))[0];
      if(!d)continue;
      const patch={bytesReceived:d.bytesReceived||0,totalBytes:d.totalBytes>0?d.totalBytes:0};
      if(d.state==="complete")Object.assign(patch,{status:"done",message:"Saved by Firefox"});
      else if(d.state==="interrupted")Object.assign(patch,{status:d.error==="USER_CANCELED"?"cancelled":"error",message:d.error==="USER_CANCELED"?"Cancelled":"Browser download interrupted"+(d.error?": "+d.error:"")});
      if(Object.entries(patch).some(([k,v])=>j[k]!==v))await updateJob(j.id,patch);
    }catch{}
  }
}
browser.downloads.onChanged.addListener(d=>{if(d.state?.current)syncBrowserDownloads().catch(()=>{});});
async function cancel(id){
  // Read and modify the same authoritative queue state as dispatch.
  const action=await serial(async()=>{
    const jobs=await get("jobs",[]),j=jobs.find(x=>x.id===id);
    if(!j||terminal(j))return null;
    if(j.kind==="native"){
      if(j.status==="queued"||!active||active.id!==id){
        j.status="cancelled";j.message="Removed from queue";delete j.url;delete j.audioFallback;
        await set("jobs",jobs);return {kind:"wake"};
      }
      if(active.finished)return null;
      active.cancelRequested=true;
      j.status="canceling";j.message="Stopping local process";
      await set("jobs",jobs);
      return {kind:"native",session:active};
    }
    if(j.downloadId!=null)return {kind:"browser",downloadId:j.downloadId};
    j.status="cancelled";j.message="Cancelled";await set("jobs",jobs);return null;
  });
  if(action?.kind==="wake")await nativePump();
  if(action?.kind==="native"){
    const s=action.session;
    if(active!==s||s.finished)return;
    if(!s.port){await finishNative(s,"cancelled","Cancelled before download started");return;}
    try{
      keepTimer(s,CANCEL_TIMEOUT_MS,"Local companion did not confirm cancellation; check the output folder.");
      s.port.postMessage({op:"cancel",id});
    }catch(e){await finishNative(s,"error","Could not cancel local companion: "+String(e?.message||"Connection closed").slice(0,240));}
  }else if(action?.kind==="browser"){
    await browser.downloads.cancel(action.downloadId);await updateJob(id,{status:"cancelled",message:"Cancelled"});
  }
}
browser.runtime.onMessage.addListener((msg,sender)=>{
  if(sender.id!==browser.runtime.id||!sender.url?.startsWith(browser.runtime.getURL("panel.html")))return;
  return (async()=>{
    try{
      switch(msg.op){
      case "state":await nativePump();await syncBrowserDownloads();return {ok:true,items:await state(msg.tabId),jobs:(await listJobs()).map(({url,audioFallback,...j})=>j)};
      case "wakeQueue":await nativePump();return {ok:true};
      case "scan":return {ok:true,...await scan(msg.tabId)};
      case "clear":await clearTab(msg.tabId);return {ok:true};
      case "start":await initializeQueue();await start(msg);return {ok:true};
      case "cancel":await initializeQueue();await cancel(msg.id);return {ok:true};
      case "clearJobs":await serial(async()=>set("jobs",(await listJobs()).filter(j=>["queued","running","starting","canceling"].includes(j.status))));return {ok:true};
      case "showDownload":{const job=(await listJobs()).find(j=>j.id===msg.id&&j.kind==="browser"&&j.status==="done");if(!job||job.downloadId==null)throw new Error("Download not available.");await browser.downloads.show(job.downloadId);return {ok:true};}
      case "ping":{const reply=await browser.runtime.sendNativeMessage(HOST,{op:"ping"});return {ok:true,reply};}
      case "chooseFolder":{const reply=await browser.runtime.sendNativeMessage(HOST,{op:"chooseFolder"});if(reply.type==="error")throw new Error(reply.message);return {ok:true,reply};}
      default:return {ok:false,error:"Unknown action"};
      }
    }catch(e){return {ok:false,error:e.message||"Operation failed"};}
  })();
});
// Do not silently rerun native jobs whose port was lost during a restart.
// Queued jobs that never started can safely be dispatched by the new worker.
let queueReady=null;
function initializeQueue(){
  if(!queueReady){
    queueReady=serial(async()=>{
      const jobs=await listJobs();
      let changed=false;
      for(const j of jobs)if(nativeBusy(j)){
        j.status="error";j.message="Extension restarted; job interrupted";delete j.url;delete j.audioFallback;changed=true;
      }
      if(changed)await set("jobs",jobs);
    }).catch(e=>{queueReady=null;throw e;});
  }
  return queueReady;
}
initializeQueue().then(()=>nativePump()).catch(reportQueueError);
