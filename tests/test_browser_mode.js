// Actual background and sidebar scripts, with asynchronous Firefox API doubles.
"use strict";
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const root=path.join(__dirname,"../extension");
function event(){const handlers=[];return {addListener:f=>handlers.push(f),emit:(...a)=>handlers.map(f=>f(...a))};}
const flush=()=>new Promise(setImmediate), load=(ctx,names)=>{for(const f of names)vm.runInContext(fs.readFileSync(path.join(root,f),"utf8"),ctx,{filename:f});};
(async()=>{
  const db={},message=event(),change=event(),requests=[],seen=[],dls={};
  let nativeCalls=0,fail=false;
  const e=event(),browser={
    action:{onClicked:e,setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},sidebarAction:{open:async()=>{}},
    storage:{session:{get:async k=>({[k]:structuredClone(db[k])}),set:async p=>Object.assign(db,structuredClone(p)),remove:async()=>{}}},
    tabs:{get:async()=>({title:"Fixture"}),onRemoved:e},webRequest:{onHeadersReceived:e},webNavigation:{onBeforeNavigate:e},
    runtime:{id:"test",getURL:p=>"moz-extension://test/"+p,onMessage:message,connectNative(){nativeCalls++;throw Error("No companion");}},
    downloads:{onChanged:change,download:async opts=>{requests.push(opts);if(fail)throw Error("cancelled");const id=requests.length;dls[id]={id,state:"in_progress",totalBytes:100,bytesReceived:50};return id;},search:async ({id})=>[dls[id]],cancel:async()=>{},show:async id=>seen.push(id)}
  };
  const ctx=vm.createContext({browser,console,URL,Date,crypto:{randomUUID:require("node:crypto").randomUUID},setTimeout,clearTimeout,AbortController,TextDecoder});
  load(ctx,["core.js","media.js","background.js"]);
  const rpc=m=>message.emit(m,{id:"test",url:"moz-extension://test/panel.html"})[0];
  const start=(url,saveAs=false)=>rpc({op:"start",tabId:1,manual:url,manualKind:"direct",format:"original",mode:"copy",name:"Original",saveAs});
  assert.equal((await start("https://example.test/file.mp4")).ok,true);
  assert.equal(requests[0].filename,"Original.mp4");assert.equal(requests[0].saveAs,undefined);assert.equal(nativeCalls,0);
  assert.equal(db.jobs[0].bytesReceived,50);assert.equal(db.jobs[0].totalBytes,100);
  dls[1].state="complete";await Promise.all(change.emit({id:1,state:{current:"complete"}}));await rpc({op:"state",tabId:1});
  assert.equal(db.jobs[0].status,"done");await rpc({op:"showDownload",id:db.jobs[0].id});assert.deepEqual(seen,[1]);
  assert.equal((await start("https://example.test/file.webm",true)).ok,true);assert.equal(requests[1].saveAs,true);
  assert.equal((await start("https://example.test/file.m3u8")).ok,false);assert.equal(nativeCalls,0);
  fail=true;assert.equal((await start("https://example.test/fail.mp4")).ok,false);assert.equal(db.jobs[0].status,"error");
  console.log("PASS: browser download without native calls, Firefox destination, explicit Save As, progress, completion, reveal, rejection");

  class Element{constructor(tag){this.tagName=tag;this.children=[];this.value="";this.textContent="";this.className="";this.hidden=false;this.disabled=false;this.attrs={};this.classList={toggle(){}};}append(...a){this.children.push(...a)}replaceChildren(...a){this.children=a}setAttribute(k,v){this.attrs[k]=v}scrollIntoView(){}querySelectorAll(){return this.children}}
  const nodes={},doc={createElement:t=>new Element(t),getElementById:id=>nodes[id]??=new Element("static")};
  const opts=["mp4","mp3","original"].map(value=>Object.assign(new Element("option"),{value}));doc.getElementById("format").append(...opts);
  const direct={id:"f",url:"https://example.test/file.mp4",host:"example.test",kind:"direct",ext:"mp4",title:"Direct",metadata:"direct",variants:[]};
  const stream={id:"s",url:"https://example.test/stream.mpd",host:"example.test",kind:"dash",title:"Stream",metadata:"ready",variants:[]};
  let ready=false,panelRequests=[];
  const panelBrowser={tabs:{query:async()=>[{id:1,title:"Test"}],onActivated:e,onUpdated:e},storage:{local:{get:async()=>({}),set:async()=>{}}},runtime:{sendMessage:async m=>{
    if(m.op==="state")return{ok:true,items:[direct,stream],jobs:[]};if(m.op==="ping")return ready?{ok:true,reply:{version:"0.2.0",ffmpeg:true,ffprobe:true}}:{ok:false,error:"missing"};if(m.op==="start")panelRequests.push(m);return{ok:true};
  }}};
  const panelCtx=vm.createContext({document:doc,browser:panelBrowser,console,URL,addEventListener(){},setInterval(){},clearInterval(){},setTimeout(){}});
  load(panelCtx,["core.js","media.js","panel.js"]);await flush();await flush();
  const cards=()=>nodes["media-list"].children;
  const walk=(n,p)=>p(n)?n:n.children.map(x=>walk(x,p)).find(Boolean);
  const primary=n=>walk(n,x=>x.className==="primary");
  assert.equal(primary(cards()[0]).disabled,false);assert.equal(primary(cards()[1]).disabled,true);assert.equal(nodes["helper-notice"].hidden,false);
  await primary(cards()[0]).onclick();assert.equal(panelRequests[0].format,"original");
  vm.runInContext("openComposer(items[0])",panelCtx);assert.equal(nodes.format.value,"original");assert.equal(opts[0].disabled,true);assert.equal(opts[2].disabled,false);
  ready=true;await vm.runInContext("check()",panelCtx);assert.equal(primary(cards()[1]).disabled,false);assert.equal(nodes["helper-notice"].hidden,true);assert.equal(opts[0].disabled,false);
  console.log("PASS: companion-missing UI, direct default, conversion gating, notice, recheck unlocks advanced actions");
})().catch(e=>{console.error(e);process.exitCode=1});
