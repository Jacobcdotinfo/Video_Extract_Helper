// Optional browser UI smoke test; real Firefox APIs still need testing.
const {chromium}=require("playwright"),path=require("node:path"),{pathToFileURL}=require("node:url"),assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:320,height:700}});
  await page.addInitScript(()=>{
   let jobs=[];const handlers={addListener:()=>{}};
   globalThis.browser={tabs:{query:async()=>[{id:1,title:"Test video"}],onActivated:handlers,onUpdated:handlers},runtime:{sendMessage:async msg=>{
    if(msg.op==="state")return {ok:true,items:[{id:"r",url:"https://v.redd.it/example123/DASHPlaylist.mpd",host:"v.redd.it",kind:"dash",ext:"mpd",title:"Test video",hasAudio:true,metadata:"ready",duration:14,variants:[{width:720,height:1280,bytes:1290000,estimated:true},{width:96,height:170,bytes:25000,estimated:true}]}],jobs};
    if(msg.op==="start"){globalThis.lastRequest=msg;jobs=[{id:"1",name:msg.name,format:msg.format,status:"queued",message:"Waiting"}];return{ok:true};}
    if(msg.op==="ping")return{ok:true,reply:{version:"0.2.0",ffmpeg:true,ffprobe:true,folder:"C:\\Downloads"}};
    return{ok:true};
   }}};
  });
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,"../extension/panel.html")).href);
  await page.getByRole("button",{name:"Save MP4"}).waitFor();
  assert.equal(await page.getByLabel("Video quality").inputValue(),"720x1280");
  await page.getByRole("button",{name:"Save MP4"}).click();
  await page.waitForFunction(()=>globalThis.lastRequest?.requireAudio===true);
  assert.deepEqual(await page.evaluate(()=>lastRequest.quality),{width:720,height:1280});
  await page.getByRole("button",{name:"✓ Added"}).waitFor();
  await page.getByRole("button",{name:"Save MP4"}).waitFor();
  await page.getByLabel("Video quality").selectOption("96x170");
  await page.getByRole("button",{name:"Save MP4"}).click();
  await page.waitForFunction(()=>lastRequest.quality.width===96);
  await page.getByRole("button",{name:"Download settings"}).click();
  await page.getByText("C:\\Downloads",{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS: sidebar quality default, explicit selection, audio requirement, folder settings");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
