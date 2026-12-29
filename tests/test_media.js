const assert=require("node:assert/strict"),c=require("../extension/core.js"),m=require("../extension/media.js");
const base="https://v.redd.it/example123/";
const entry=(u,kind,extra={})=>({url:u,kind,host:new URL(u).host,ext:kind==="dash"?"mpd":kind==="hls"?"m3u8":"mp4",lastSeen:1,...extra});
const components=[entry(base+"CMAF_96.mp4","direct"),entry(base+"CMAF_720.mp4","direct"),entry(base+"CMAF_128_audio.mp4","direct",{mime:"audio/mp4"}),entry(base+"DASHPlaylist.mpd","dash"),entry(base+"HLSPlaylist.m3u8","hls"),entry(base,"direct",{title:"Dream girl wallahi",thumbnail:"https://preview.redd.it/poster.jpg",duration:14})];
let rows=m.logicalGroups(components);
assert.equal(rows.length,1);assert.equal(rows[0].kind,"dash");assert.equal(rows[0].hasAudio,true);assert.equal(rows[0].title,"Dream girl wallahi");assert.equal(rows[0].audioFallback,base+"CMAF_128_audio.mp4");
assert.equal(m.logicalGroups([components[0]])[0].url,base+"DASHPlaylist.mpd");
assert.equal(m.logicalGroups([...components,entry("https://v.redd.it/another123/CMAF_96.mp4","direct")]).length,2);
assert.equal(m.logicalGroups(components,{[base+"DASHPlaylist.mpd"]:{error:true}})[0].kind,"hls");
// Test the XML metadata walker with DOM-shaped nodes. Firefox supplies
// the actual DOMParser; no third-party XML runtime is bundled.
const node=(localName,attributes={},children=[],textContent="")=>({localName,children,textContent,getAttribute:k=>attributes[k]??null,getElementsByTagNameNS:(_,kind)=>children.flatMap(c=>[...(c.localName===kind?[c]:[]),...c.getElementsByTagNameNS("*",kind)])});
const rep=(width,height,bandwidth)=>node("Representation",{width:String(width),height:String(height),bandwidth:String(bandwidth)});
const doc=node("MPD",{mediaPresentationDuration:"PT14S"},[node("Period",{},[
 node("AdaptationSet",{mimeType:"video/mp4"},[rep(96,170,15000),rep(720,1280,620000),rep(480,854,350000)]),
 node("AdaptationSet",{mimeType:"audio/mp4"},[node("Representation",{bandwidth:"128000"})])
])]);
const meta=m.parseMPD("<MPD/>",base+"DASHPlaylist.mpd",{parseFromString:()=>({documentElement:doc})});
assert.equal(meta.duration,14);assert.equal(meta.hasAudio,true);assert.deepEqual(meta.variants.map(x=>x.height),[1280,854,170]);
rows=m.logicalGroups(components,{[base+"DASHPlaylist.mpd"]:{meta}});
assert.equal(rows[0].variants[0].bytes,1309000);assert.equal(rows[0].variants[0].estimated,true);
const hls=m.parseHLS("#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1280x720,AUDIO=\"a\"\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=250000,RESOLUTION=640x360,AUDIO=\"a\"\n360.m3u8","https://cdn.example/master.m3u8");
assert.equal(hls.variants[0].height,720);assert.equal(hls.hasAudio,true);
const other=[entry("https://cdn.example/master.m3u8","hls"),entry("https://cdn.example/720.m3u8","hls"),entry("https://cdn.example/audio.m3u8","hls")];
assert.equal(m.logicalGroups(other,{"https://cdn.example/master.m3u8":{meta:hls}}).length,1);
assert.equal(m.parseHLS("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key\"","https://cdn.example/playlist.m3u8").protected,true);
console.log("PASS: Reddit grouping, manifest-first selection, multi-video separation, quality sorting, combined bitrate size estimate, HLS child suppression, protected playlist flag");
