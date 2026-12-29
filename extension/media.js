/* Logical media grouping and playlist metadata. No vendor code. */
"use strict";
const VEHM = (() => {
  const C=typeof LocalStreamCore!=="undefined"?LocalStreamCore:require("./core.js");
  const nn=x=>Number.isFinite(Number(x))&&Number(x)>0?Number(x):0;
  const url=x=>C.safeURL(x)?.href||"";
  const stripQuery=x=>{const u=C.safeURL(x);if(!u)return "";u.search="";return u.href;};
  function redditAsset(value){
    const u=C.safeURL(value);if(!u||u.hostname!=="v.redd.it")return null;
    const match=u.pathname.match(/^\/([a-z0-9]{5,32})(?:\/|$)/i);
    if(!match)return null;
    return {key:"reddit:"+match[1],base:u.origin+"/"+match[1]+"/"};
  }
  function groupKey(x){return redditAsset(x.url)?.key||x.url;}
  function durationISO(s){
    const m=String(s||"").match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
    return m?nn(m[1])*86400+nn(m[2])*3600+nn(m[3])*60+nn(m[4]):0;
  }
  function sortVariants(v){
    const result=[],seen=new Set;
    for(const x of v.sort((a,b)=>(b.width*b.height-a.width*a.height)||(b.bandwidth-a.bandwidth))){
      const key=x.width+"x"+x.height;
      if(!x.width||!x.height||seen.has(key))continue;seen.add(key);result.push(x);
    }
    return result;
  }
  function parseMPD(text,base,parser){
    // No external entity or DTD content, and never evaluate markup.
    if(/<!DOCTYPE|<!ENTITY/i.test(text))throw new Error("Unsupported XML declaration");
    const doc=(parser||new DOMParser()).parseFromString(text,"application/xml");
    const root=doc.documentElement;if(!root||root.localName!=="MPD")throw new Error("Not a DASH manifest");
    const children=(node,kind)=>Array.from(node.children||[]).filter(x=>x.localName===kind);
    const all=(node,kind)=>Array.from(node.getElementsByTagNameNS("*",kind));
    const a=(n,k)=>n?.getAttribute(k)||"";
    const duration=durationISO(a(root,"mediaPresentationDuration"))||durationISO(a(all(root,"Period")[0],"duration"));
    const audio=[], video=[], refs=[];
    for(const set of all(root,"AdaptationSet")){
      const reps=children(set,"Representation");
      for(const rep of reps){
        const type=a(rep,"contentType")||a(set,"contentType")||a(rep,"mimeType")||a(set,"mimeType");
        const codec=a(rep,"codecs")||a(set,"codecs");
        const w=nn(a(rep,"width")||a(set,"width")),h=nn(a(rep,"height")||a(set,"height")),bw=nn(a(rep,"bandwidth"));
        if(type.startsWith("audio")||/^(mp4a|opus|ac-3|ec-3|vorbis)/i.test(codec))audio.push(bw);
        else if(type.startsWith("video")||w&&h)video.push({width:w,height:h,bandwidth:bw});
      }
    }
    // Recognize direct BaseURL components where resolvable, only for filtering.
    // Resolve inherited XML bases for manifest references without fetching them.
    function walk(node,parentBase){
      let next=parentBase;
      for(const c of children(node,"BaseURL")){
        try{const u=url(new URL(c.textContent.trim(),parentBase).href);if(u){next=u;refs.push(u);}}catch{}
      }
      for(const c of Array.from(node.children||[]))if(c.localName!=="BaseURL")walk(c,next);
    }
    walk(root,base);
    const ab=Math.max(0,...audio),hasAudio=audio.length>0;
    return {duration,hasAudio,hasVideo:video.length>0,variants:sortVariants(video.map(x=>({...x,bandwidth:x.bandwidth+ab}))),refs,protected:all(root,"ContentProtection").length>0};
  }
  function attrs(line){
    const obj={};for(const m of line.matchAll(/([A-Z0-9-]+)=("(?:[^"]*)"|[^,]*)/g))obj[m[1]]=m[2].replace(/^"|"$/g,"");return obj;
  }
  function parseHLS(text,base){
    if(!text.trimStart().startsWith("#EXTM3U"))throw new Error("Not an HLS playlist");
    const lines=text.split(/\r?\n/).map(x=>x.trim()),variants=[],refs=[];
    let duration=0,hasAudio=null,protectedStream=false;
    for(let i=0;i<lines.length;i++){
      const s=lines[i];
      if(s.startsWith("#EXTINF:"))duration+=nn(parseFloat(s.slice(8)));
      if(s.startsWith("#EXT-X-KEY:")&&attrs(s).METHOD!=="NONE")protectedStream=true;
      if(s.startsWith("#EXT-X-MEDIA:")){
        const a=attrs(s);if(a.TYPE==="AUDIO")hasAudio=true;
        if(a.URI)try{refs.push(new URL(a.URI,base).href);}catch{}
      }
      if(!s.startsWith("#EXT-X-STREAM-INF:"))continue;
      const a=attrs(s);let j=i+1;while(j<lines.length&&(!lines[j]||lines[j].startsWith("#")))j++;
      const dim=(a.RESOLUTION||"").match(/^(\d+)x(\d+)$/);
      let vurl="";if(j<lines.length)try{vurl=url(new URL(lines[j],base).href);}catch{}
      if(vurl)refs.push(vurl);
      if(/mp4a|opus|ac-3|ec-3|vorbis/i.test(a.CODECS||"")||a.AUDIO)hasAudio=true;
      if(dim)variants.push({width:nn(dim[1]),height:nn(dim[2]),bandwidth:nn(a["AVERAGE-BANDWIDTH"]||a.BANDWIDTH)});
    }
    return {duration,hasAudio,hasVideo:variants.length?true:null,variants:sortVariants(variants),refs,protected:protectedStream};
  }
  function displayName(x,tabTitle){
    if(x.title)return C.safeName(x.title.replace(/\s*[:|–-]\s*r\/[^|]+$/i,""));
    if(redditAsset(x.url)&&tabTitle)return C.safeName(tabTitle.replace(/\s*[:|–-]\s*r\/[^|]+$/i,""));
    return C.candidateName(x.url,tabTitle,x.ext);
  }
  function logicalGroups(items,cache={},tabTitle=""){
    const groups=new Map;
    for(const x of items){
      const reddit=redditAsset(x.url),key=groupKey(x);
      const g=groups.get(key)||{key,items:[],reddit};
      g.items.push(x);groups.set(key,g);
    }
    // A successfully parsed master/MPD owns its referenced child files.
    const hidden=new Set();
    for(const [key,g] of groups){
      for(const x of g.items){
        if(x.kind==="direct")continue;
        const m=cache[x.url]?.meta;
        for(const ref of m?.refs||[]){const k=groupKey({url:ref});if(k!==key){hidden.add(k);if(!redditAsset(ref)){const canonical=stripQuery(ref);for(const [other,h] of groups)if(other!==key&&!h.reddit&&h.items.some(y=>stripQuery(y.url)===canonical))hidden.add(other);}}}
      }
    }
    const rows=[];
    for(const [key,g] of groups){
      if(hidden.has(key))continue;
      const all=g.items;
      const manifests=all.filter(x=>x.kind!=="direct");
      let source;
      if(g.reddit){
        // Never allow a CMAF/DASH representation to become the default video.
        const synthesized={url:g.reddit.base+"DASHPlaylist.mpd",kind:"dash",ext:"mpd",host:"v.redd.it",derived:true};
        const candidates=[...manifests.filter(x=>x.kind==="dash"),synthesized,...manifests.filter(x=>x.kind==="hls")];
        source=candidates.find(x=>cache[x.url]?.meta&&!cache[x.url]?.meta.protected)||
          candidates.find(x=>!cache[x.url]?.error)||candidates[0];
      }else source=manifests[0]||all[0];
      const m=cache[source.url]?.meta;
      const detail=all.find(x=>x.thumbnail)||all.find(x=>x.title)||source;
      let variants=m?.variants||[];
      if(!variants.length&&source.kind==="direct"&&source.width&&source.height)variants=[{width:source.width,height:source.height,bandwidth:0}];
      const duration=m?.duration||all.find(x=>x.duration)?.duration||0;
      variants=variants.map(x=>({...x,bytes:x.bandwidth&&duration?Math.round(x.bandwidth*duration/8):source.kind==="direct"?source.size||0:0,estimated:source.kind!=="direct"}));
      const fallbackAudio=g.reddit?all.filter(x=>x.kind==="direct"&&(/(?:^|\/)(?:CMAF|DASH)_AUDIO(?:_\d+)?\.mp4$|(?:^|\/)(?:CMAF|DASH)_\d+_audio\.mp4$|(?:^|\/)audio(?:\.mp4)?$/i.test(new URL(x.url).pathname))).sort((a,b)=>{
        const score=x=>nn(new URL(x.url).pathname.split("/").pop().match(/\d+/g)?.at(-1))||0;
        return score(b)-score(a);
      })[0]?.url||"":""; 
      const audioOnly=source.kind==="direct"&&((source.mime||"").startsWith("audio/")||["mp3","m4a","aac","wav","flac","opus","wma"].includes(source.ext))||m?.hasVideo===false&&m?.hasAudio===true;
      const title=displayName({...source,title:detail.title||source.title},tabTitle);
      rows.push({id:key,url:source.url,kind:source.kind,ext:source.ext,host:source.host||new URL(source.url).host,title,thumbnail:detail.thumbnail||"",duration,variants,size:source.kind==="direct"?source.size||0:0,hasAudio:g.reddit?true:m?.hasAudio??null,audioFallback:fallbackAudio,audioOnly:!!audioOnly,protected:!!m?.protected,metadata:cache[source.url]?.error?"unavailable":m?"ready":source.kind==="direct"?"direct":"pending",lastSeen:Math.max(...all.map(x=>x.lastSeen||0))});
    }
    return rows.sort((a,b)=>b.lastSeen-a.lastSeen);
  }
  return {redditAsset,groupKey,parseMPD,parseHLS,logicalGroups,durationISO,sortVariants,stripQuery};
})();
if(typeof module!=="undefined")module.exports=VEHM;
