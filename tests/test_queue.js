// Run the real background code against asynchronous WebExtension API doubles.
// No browser installation or external services necessary.
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto"),{spawn,execFileSync}=require("node:child_process"),os=require("node:os"),http=require("node:http");
const ROOT=path.join(__dirname,".."),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const copy=x=>structuredClone(x);
function event(){
 const listeners=[];
 return {addListener:f=>listeners.push(f),emit:(...args)=>listeners.map(f=>f(...args))};
}
function mockPort(){
 const p={onMessage:event(),onDisconnect:event(),sent:[],closed:false,
   postMessage(m){if(p.closed)throw Error("closed");p.sent.push(copy(m));},
   disconnect(){if(!p.closed){p.closed=true;p.onDisconnect.emit();}}};
 return p;
}
function app({initial=[],connect=mockPort,delay=2,timeoutScale=1,failInitial=false}={}){
 const db={jobs:copy(initial)},ports=[],message=event();
 let fail=failInitial;
 const storage={
   async get(k){const snapshot={[k]:copy(db[k])};await sleep(delay);if(k==="jobs"&&fail){fail=false;throw Error("Transient storage read failure");}return snapshot;},
   async set(p){await sleep(delay);Object.assign(db,copy(p));},
   async remove(keys){for(const k of [keys].flat())delete db[k];}
 };
 const browser={
  storage:{session:storage},action:{onClicked:event(),setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
  sidebarAction:{open:async()=>{}},webRequest:{onHeadersReceived:event()},webNavigation:{onBeforeNavigate:event()},
  tabs:{onRemoved:event(),get:async()=>({title:"Test page"})},scripting:{executeScript:async()=>[]},
  downloads:{onChanged:event(),cancel:async()=>{}},
  runtime:{id:"test-id",getURL:s=>"moz-extension://test/"+s,onMessage:message,
    connectNative(){const p=connect(ports.length);ports.push(p);return p;}}
 };
 const context=vm.createContext({browser,console,URL,Date,crypto:{randomUUID},setTimeout:(cb,ms)=>{const id=setTimeout(cb,Math.max(10,ms*timeoutScale));id.unref();return id;},clearTimeout,AbortController,TextDecoder});
 for(const file of ["core.js","media.js","background.js"])vm.runInContext(fs.readFileSync(path.join(ROOT,"extension",file),"utf8"),context,{filename:file});
 const sender={id:"test-id",url:"moz-extension://test/panel.html"};
 const rpc=msg=>message.emit(msg,sender)[0];
 const start=(name,url="https://media.example/test.mp4")=>rpc({op:"start",tabId:1,manual:url,manualKind:"direct",name,format:"mp4",mode:"copy",requireAudio:true,videoOnly:false});
 return {db,ports,rpc,start,failRead:()=>{fail=true;},jobs:()=>copy(db.jobs)};
}
async function until(pred,label,ms=4000){
 const end=Date.now()+ms;
 while(Date.now()<end){if(pred())return;await sleep(5);}
 throw Error("Timed out: "+label);
}
function sent(port){return port.sent.find(x=>x.op==="download");}
async function complete(a,i){
 const p=a.ports[i],m=sent(p);
 p.onMessage.emit({type:"started",id:m.id});
 p.onMessage.emit({type:"progress",id:m.id,elapsed:"00:00:01",speed:"1x"});
 p.onMessage.emit({type:"done",id:m.id,filename:m.name+".mp4",message:"Saved locally"});
 await until(()=>a.jobs().find(j=>j.id===m.id)?.status==="done","job completion");
}
(async()=>{
 // Start concurrently with background initialization, empty-queue inspection,
 // and repeated state checks. No job may remain stranded, nor two ports run.
 const a=app({delay:4});
 const requests=[a.start("one"),a.rpc({op:"state",tabId:1}),a.start("two"),a.start("three"),a.rpc({op:"state",tabId:1})];
 for(const result of await Promise.all(requests))assert.equal(result.ok,true,result.error);
 await until(()=>a.ports.length===1&&sent(a.ports[0]),"first port");
 assert.equal(a.jobs().filter(j=>j.status==="starting").length,1);
 assert.equal(a.jobs().filter(j=>j.status==="queued").length,2);
 for(let i=0;i<3;i++){
   await until(()=>a.ports[i]&&sent(a.ports[i]),"port "+i);
   assert.equal(a.ports.filter(p=>!p.closed).length,1);
   await complete(a,i);
 }
 assert.equal(a.jobs().filter(j=>j.status==="done").length,3);
 assert.equal(new Set(a.ports.map(p=>sent(p).id)).size,3);
 console.log("PASS: simultaneous enqueue/startup/polling; three jobs complete sequentially, no lost wakeup");

 // A stale starting job from a prior event-page lifetime is not replayed,
 // but a queued job is recovered.
 const base={id:randomUUID(),kind:"native",format:"mp4",name:"stale",created:1,url:"https://media.example/test.mp4",sourceKind:"direct",mode:"copy",status:"starting"};
 const b=app({initial:[base,{...base,id:randomUUID(),name:"queued",status:"queued",created:2}]});
 await until(()=>b.ports[0]&&sent(b.ports[0]),"recover queued");
 assert.equal(b.jobs().find(j=>j.name==="stale").status,"error");
 assert.equal(sent(b.ports[0]).name,"queued");
 await complete(b,0);
 console.log("PASS: event-page restart recovers queued jobs without repeating interrupted jobs");

 // Connection throw and asynchronous disconnect become explicit errors.
 let calls=0;
 const c=app({connect:()=>{if(calls++===0)throw Error("Native host not registered");return mockPort();}});
 assert.equal((await c.start("failure")).ok,true);
 await until(()=>c.jobs().some(j=>j.status==="error"),"connect error");
 assert.match(c.jobs()[0].message,/Native host not registered/);
 assert.equal((await c.start("disconnect")).ok,true);
 await until(()=>c.ports[0]&&sent(c.ports[0]),"second start");
 c.ports[0].error={message:"Host exited"};c.ports[0].disconnect();
 await until(()=>c.jobs().find(j=>j.name==="disconnect")?.status==="error","disconnect error");
 assert.match(c.jobs().find(j=>j.name==="disconnect").message,/Host exited/);
 assert.equal((await c.start("next")).ok,true);
 await until(()=>c.ports[1]&&sent(c.ports[1]),"next after failure");
 await complete(c,1);
 console.log("PASS: connection failure/disconnect surface errors and release the queue");

 // A host that never acknowledges the first download cannot hang the queue.
 const d=app({timeoutScale:.002});
 await d.start("unresponsive");
 await d.start("next");
 await until(()=>d.jobs().find(j=>j.name==="unresponsive")?.status==="error","startup watchdog");
 assert.match(d.jobs().find(j=>j.name==="unresponsive").message,/did not acknowledge/);
 await until(()=>d.ports[1]&&sent(d.ports[1]),"start after timeout");
 await complete(d,1);
 console.log("PASS: startup watchdog clears an unresponsive port and advances");

 // Cancellation while queued and while active; late progress must not revive it.
 const e=app();
 await e.start("active");await e.start("cancel queued");await e.start("remaining");
 await until(()=>e.ports[0]&&sent(e.ports[0]),"cancel fixture");
 const q=e.jobs().find(j=>j.name==="cancel queued");
 assert.equal((await e.rpc({op:"cancel",id:q.id})).ok,true);
 assert.equal(e.jobs().find(j=>j.id===q.id).status,"cancelled");
 const p=e.ports[0],id=sent(p).id;
 p.onMessage.emit({type:"started",id});
 await until(()=>e.jobs().find(j=>j.id===id).status==="running","processing");
 await e.rpc({op:"cancel",id});assert.equal(e.jobs().find(j=>j.id===id).status,"canceling");
 p.onMessage.emit({type:"progress",id,elapsed:"01:00",speed:"1x"});
 await sleep(15);assert.equal(e.jobs().find(j=>j.id===id).status,"canceling");
 p.onMessage.emit({type:"cancelled",id,message:"Cancelled"});
 await until(()=>e.ports[1]&&sent(e.ports[1]),"after cancel");
 assert.equal(sent(e.ports[1]).name,"remaining");await complete(e,1);
 console.log("PASS: queued/active cancellation, stale progress and next job");

 // Initialization failure must not permanently poison the scheduler.
 const f=app({failInitial:true});
 await sleep(25);
 assert.equal((await f.start("retry")).ok,true);
 await until(()=>f.ports[0]&&sent(f.ports[0]),"storage retry");await complete(f,0);
 console.log("PASS: transient startup storage error recovers on subsequent request");

 // Bridge the real background to the unchanged native Python companion
 // with real framed messages. The HTTP input is a generated silent fixture.
 if(process.argv.includes("--native")){
   const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"veh-queue-"));
   const source=path.join(tmp,"fixture.mp4"),dest=path.join(tmp,"output"),host=path.join(tmp,"localstream_host.py");
   fs.mkdirSync(dest);fs.copyFileSync(path.join(ROOT,"companion","localstream_host.py"),host);
   fs.writeFileSync(path.join(tmp,"config.json"),JSON.stringify({ffmpeg:execFileSync("which",["ffmpeg"],{encoding:"utf8"}).trim(),downloadFolder:dest}));
   execFileSync("ffmpeg",["-v","error","-y","-f","lavfi","-i","color=c=blue:s=160x90:r=10","-f","lavfi","-i","anullsrc=r=44100:cl=stereo","-t","1","-c:v","libx264","-c:a","aac",source]);
   const server=http.createServer((req,res)=>{const data=fs.readFileSync(source),r=req.headers.range;
     if(r){const m=r.match(/^bytes=(\d+)-(\d*)$/);if(m){const start=+m[1],end=m[2]?Math.min(+m[2],data.length-1):data.length-1;res.writeHead(206,{"Content-Type":"video/mp4","Content-Length":end-start+1,"Content-Range":`bytes ${start}-${end}/${data.length}`});return res.end(data.subarray(start,end+1));}}
     res.writeHead(200,{"Content-Type":"video/mp4","Content-Length":data.length});res.end(data);
   });
   const children=[];
   await new Promise(r=>server.listen(0,"127.0.0.1",r));
   try{
    const g=app({connect:()=>{
      const p=mockPort(),cp=spawn("python3",["-u",host],{stdio:["pipe","pipe","ignore"]});children.push(cp);
      let buffer=Buffer.alloc(0);
      cp.stdout.on("data",chunk=>{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=4){const n=buffer.readUInt32LE();if(buffer.length<4+n)break;const m=JSON.parse(buffer.subarray(4,4+n));buffer=buffer.subarray(4+n);p.onMessage.emit(m);}});
      cp.on("exit",()=>{if(!p.closed){p.closed=true;p.onDisconnect.emit();}});
      cp.stdin.on("error",()=>{});
      p.postMessage=m=>{p.sent.push(copy(m));const json=Buffer.from(JSON.stringify(m)),header=Buffer.alloc(4);header.writeUInt32LE(json.length);cp.stdin.write(Buffer.concat([header,json]));};
      p.disconnect=()=>{if(!p.closed){p.closed=true;cp.stdin.end();p.onDisconnect.emit();}};
      return p;
    }});
    const result=await g.start("end-to-end",`http://127.0.0.1:${server.address().port}/fixture.mp4`);
    assert.equal(result.ok,true,result.error);
    await until(()=>g.jobs().some(j=>["done","error"].includes(j.status)),"real native job",25000);
    assert.equal(g.jobs()[0].status,"done",g.jobs()[0].message);
    const streams=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries","stream=codec_type,width,height","-of","json",path.join(dest,"end-to-end.mp4")],{encoding:"utf8"})).streams;
    assert(streams.some(s=>s.codec_type==="video"&&s.width===160&&s.height===90));assert(streams.some(s=>s.codec_type==="audio"));
    console.log("PASS: real Python native framing + FFprobe/FFmpeg from background queue through saved output");
   }finally{for(const cp of children)if(cp.exitCode===null)cp.kill();await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true});}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
