/* Pure helpers shared by the background page and unit tests. */
"use strict";
const LocalStreamCore = (() => {
  const mimeExt = {
    "video/mp4":"mp4", "video/webm":"webm", "video/x-matroska":"mkv",
    "video/quicktime":"mov", "video/x-msvideo":"avi", "video/mpeg":"mpeg",
    "audio/mpeg":"mp3", "audio/mp4":"m4a", "audio/aac":"aac",
    "audio/wav":"wav", "audio/x-wav":"wav", "audio/ogg":"ogg",
    "audio/flac":"flac", "audio/webm":"webm", "video/ogg":"ogv",
    "application/ogg":"ogg"
  };
  const videoExt = new Set(["mp4","webm","mkv","mov","avi","mpeg","mpg","m4v","ogv","flv","wmv"]);
  const audioExt = new Set(["mp3","m4a","aac","wav","ogg","opus","flac","wma"]);
  const formats = new Set(["mp4","mkv","webm","mov","avi","ts","mp3","m4a","wav","flac","ogg","opus"]);
  function safeURL(value) {
    if(typeof value !== "string" || value.length > 16000 || /[\x00-\x20\x7f]/.test(value)) return null;
    try {const u=new URL(value); if(!["http:","https:"].includes(u.protocol)||!u.hostname||u.username||u.password) return null;
      u.hash=""; return u;
    } catch {return null;}
  }
  function classify(value,mime="",size=0,requestType="") {
    const u=safeURL(value); if(!u) return null;
    const path=u.pathname.toLowerCase();
    const ext=(path.match(/\.([a-z0-9]{1,8})$/)||[])[1]||"";
    const type=mime.toLowerCase().split(";")[0].trim();
    if (ext==="m3u8"||["application/vnd.apple.mpegurl","application/x-mpegurl","audio/mpegurl","audio/x-mpegurl"].includes(type)) return {kind:"hls",ext:"m3u8",mime:type};
    if (ext==="mpd"||type==="application/dash+xml") return {kind:"dash",ext:"mpd",mime:type};
    if (["m4s","ts","cmfv","cmfa","vtt"].includes(ext)||/\b(segment|chunk)[-_]?\d+\b/i.test(path)) return null;
    if (videoExt.has(ext)||audioExt.has(ext)||mimeExt[type]) {
      return {kind:"direct",ext:mimeExt[type]||ext,mime:type};
    }
    if (requestType==="media" && (type.startsWith("video/")||type.startsWith("audio/"))) return {kind:"direct",ext:"",mime:type};
    return null;
  }
  function safeName(value) {
    const cleaned=String(value||"media").replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,"_").replace(/\s+/g," ").trim().replace(/^[. ]+|[. ]+$/g,"").slice(0,100).replace(/[. ]+$/g,"");
    return (!cleaned||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned))?"media":cleaned;
  }
  function candidateName(url, title, ext) {
    const u=safeURL(url); let base="";
    try {base=decodeURIComponent(u?.pathname.split("/").pop()||"");}catch{}
    if(!base||/^(index|master|manifest|playlist|video|audio)(\.|$)/i.test(base)) base=title||base||"media";
    if(ext && base.toLowerCase().endsWith("."+ext)) base=base.slice(0,-ext.length-1);
    return safeName(base);
  }
  return {classify,safeURL,safeName,candidateName,formats};
})();
if(typeof module!=="undefined") module.exports=LocalStreamCore;
