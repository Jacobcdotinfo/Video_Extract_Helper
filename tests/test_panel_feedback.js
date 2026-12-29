// Exercise actual sidebar JS with a minimal DOM and asynchronous WebExtension doubles.
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const root=path.join(__dirname,"../extension");
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.value="";this.textContent="";this.className="";this.hidden=false;this.disabled=false;this.attrs={};
    this.classList={toggle:(name,on)=>{const s=new Set(this.className.split(/\s+/).filter(Boolean));on?s.add(name):s.delete(name);this.className=[...s].join(" ");}};
  }
  append(...els){this.children.push(...els);}
  replaceChildren(...els){this.children=els;}
  setAttribute(k,v){this.attrs[k]=v;}
  scrollIntoView(){}
}
const nodes={};
const document={createElement:tag=>new Element(tag),getElementById:id=>nodes[id]??=(new Element("static"))};
nodes.search=new Element("input");
const item={id:"r",url:"https://example.test/DASHPlaylist.mpd",host:"example.test",kind:"dash",title:"Test video",hasAudio:true,metadata:"ready",duration:14,variants:[{width:720,height:1280},{width:96,height:170}]};
let items=[item],jobs=[],requests=[],pending=[],timers=[];
const event={addListener(){}};
const browser={tabs:{query:async()=>[{id:1,title:"Test video"}],onActivated:event,onUpdated:event},runtime:{sendMessage:async msg=>{
  if(msg.op==="state")return{ok:true,items,jobs};
  if(msg.op==="ping")return{ok:true,reply:{version:"0.2.0",ffmpeg:true,ffprobe:true,folder:"C:\\Downloads"}};
  if(msg.op==="start"){requests.push(msg);return new Promise(resolve=>pending.push(resolve));}
  return{ok:true};
}}};
const ctx=vm.createContext({document,browser,console,URL,addEventListener(){},setInterval(){},clearInterval(){},setTimeout(fn,ms){timers.push({fn,ms});return timers.length;}});
for(const f of ["core.js","media.js","panel.js"])vm.runInContext(fs.readFileSync(path.join(root,f),"utf8"),ctx,{filename:f});
const evalJS=s=>vm.runInContext(s,ctx),flush=()=>new Promise(setImmediate);
function find(n,pred){if(pred(n))return n;for(const child of n.children||[]){const found=find(child,pred);if(found)return found;}}
function primary(){return find(nodes["media-list"],n=>n.className.split(" ").includes("primary"));}
function expire(ms){const batch=timers.filter(t=>t.ms===ms);timers=timers.filter(t=>t.ms!==ms);batch.forEach(t=>t.fn());}
(async()=>{
  await flush();await flush();assert.equal(primary().textContent,"Save MP4");
  const first=primary().onclick();assert.equal(primary().textContent,"Adding…");assert.equal(primary().attrs["aria-busy"],"true");assert.equal(primary().disabled,true);
  await primary().onclick();assert.equal(requests.length,1);
  items=[{...item,duration:15}];await evalJS("refresh()");assert.equal(primary().textContent,"Adding…");
  assert.deepEqual(JSON.parse(JSON.stringify(requests[0].quality)),{width:720,height:1280});assert.equal(requests[0].requireAudio,true);
  jobs=[{id:"j1",status:"queued",format:"mp4",name:"Test video",message:"Waiting"}];pending.shift()({ok:true});assert.equal(await first,true);await flush();
  assert.equal(primary().textContent,"✓ Added");assert.equal(primary().disabled,true);assert.equal(primary().attrs["aria-busy"],"false");
  jobs=[{...jobs[0],status:"running"}];await evalJS("refresh()");assert.equal(primary().textContent,"✓ Added");
  expire(2200);assert.equal(primary().textContent,"Save MP4");assert.equal(primary().disabled,false);
  const second=primary().onclick();pending.shift()({ok:false,error:"Queue rejected"});assert.equal(await second,false);
  assert.equal(primary().disabled,false);assert.ok(find(nodes["media-list"],n=>n.className==="download-error"&&n.textContent==="Queue rejected"));
  const select=find(nodes["media-list"],n=>n.tagName==="select");select.value="96x170";select.onchange();
  const third=primary().onclick();assert.equal(requests.at(-1).quality.width,96);pending.shift()({ok:true});await third;await flush();expire(2200);
  // A rejected custom save stays open, showing the reason; a successful retry acknowledges then closes.
  evalJS("openComposer(items[0])");assert.equal(nodes.composer.hidden,false);
  const failed=nodes.save.onclick();assert.equal(nodes.save.textContent,"Adding…");pending.shift()({ok:false,error:"Custom filename rejected"});await failed;
  assert.equal(nodes.composer.hidden,false);assert.equal(nodes.save.disabled,false);assert.equal(nodes["compose-feedback"].textContent,"Custom filename rejected");
  const succeeded=nodes.save.onclick();pending.shift()({ok:true});await succeeded;assert.equal(nodes.save.textContent,"✓ Added");assert.equal(nodes.composer.hidden,false);expire(1100);assert.equal(nodes.composer.hidden,true);
  console.log("PASS: tactile state markup, duplicate prevention, refresh-safe feedback, selected quality, rejection/retry, custom save acknowledgement");
})().catch(e=>{console.error(e);process.exitCode=1;});
