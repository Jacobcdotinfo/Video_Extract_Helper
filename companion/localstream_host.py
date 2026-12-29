"""LocalStream native messaging companion. Python standard library only."""
import json
import os
import posixpath
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import uuid
from pathlib import Path
from urllib.parse import urlsplit

VERSION = "0.2.0"
MAX_MESSAGE = 65536
AUDIO = {"mp3", "m4a", "wav", "flac", "ogg", "opus"}
VIDEO = {"mp4", "mkv", "webm", "mov", "avi", "ts"}
FORMATS = AUDIO | VIDEO
ENCODE = {
    "mp4": ["-c:v","libx264","-preset","medium","-crf","18","-c:a","aac","-b:a","192k","-movflags","+faststart"],
    "mov": ["-c:v","libx264","-preset","medium","-crf","18","-c:a","aac","-b:a","192k","-movflags","+faststart"],
    "mkv": ["-c:v","libx264","-preset","medium","-crf","18","-c:a","aac","-b:a","192k"],
    "webm": ["-c:v","libvpx-vp9","-crf","27","-b:v","0","-c:a","libopus","-b:a","160k"],
    "avi": ["-c:v","mpeg4","-q:v","3","-c:a","libmp3lame","-b:a","192k"],
    "ts": ["-c:v","libx264","-preset","medium","-crf","18","-c:a","aac","-b:a","192k"],
    "mp3": ["-c:a","libmp3lame","-q:a","2"], "m4a": ["-c:a","aac","-b:a","192k"],
    "wav": ["-c:a","pcm_s16le"], "flac": ["-c:a","flac"],
    "ogg": ["-c:a","libvorbis","-q:a","5"], "opus": ["-c:a","libopus","-b:a","160k"],
}
MUXER = {"mp4":"mp4","mov":"mov","mkv":"matroska","webm":"webm","avi":"avi","ts":"mpegts","mp3":"mp3","m4a":"ipod","wav":"wav","flac":"flac","ogg":"ogg","opus":"opus"}
# Explicit protocol list excludes file, pipe, crypto, concat, subfile, FTP, SSH,
# data, and filesystem-referencing protocols for remote inputs.
PROTOCOLS = "http,https,tcp,tls"
DEMUXERS = "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,flv,ogg,mp3,wav,aac,flac,mpeg,mpegts,hls,dash,asf,ac3,eac3"
OUTPUT_LOCK = threading.Lock()
STATE_LOCK = threading.RLock()
CURRENT = None

def write_message(obj):
    data = json.dumps(obj, ensure_ascii=True, separators=(",",":")).encode("utf-8")
    with OUTPUT_LOCK:
        try:
            sys.stdout.buffer.write(struct.pack("=I", len(data)))
            sys.stdout.buffer.write(data)
            sys.stdout.buffer.flush()
        except (BrokenPipeError, OSError):
            pass

def read_exact(stream, n):
    b = bytearray()
    while len(b) < n:
        chunk = stream.read(n-len(b))
        if not chunk:
            if not b: return None
            raise ValueError("Truncated frame")
        b.extend(chunk)
    return bytes(b)

def read_message():
    header = read_exact(sys.stdin.buffer,4)
    if header is None: return None
    size = struct.unpack("=I",header)[0]
    if not 0 < size <= MAX_MESSAGE: raise ValueError("Invalid message size")
    raw = read_exact(sys.stdin.buffer,size)
    if raw is None: raise ValueError("Truncated frame")
    obj = json.loads(raw)
    if not isinstance(obj,dict): raise ValueError("Invalid message")
    return obj

def validate_url(url):
    if not isinstance(url,str) or not 0 < len(url) <= 16000 or re.search(r"[\x00-\x20\x7f\\]",url):
        raise ValueError("Invalid media URL.")
    try:
        u=urlsplit(url)
        if u.scheme.lower() not in {"http","https"} or not u.hostname or u.username is not None or u.password is not None or u.fragment:
            raise ValueError("Only HTTP(S) media URLs without embedded credentials are accepted.")
        _=u.port
    except ValueError:
        raise ValueError("Only valid HTTP(S) media URLs without embedded credentials are accepted.") from None
    return url

def safe_name(name):
    if not isinstance(name,str): raise ValueError("Invalid filename.")
    name=re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]',"_",name)
    name=re.sub(r"\s+"," ",name).strip(" .")[:90].rstrip(" .")
    if not name or re.match(r"^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)",name,re.I): return "media"
    return name

def ffmpeg_path():
    config=Path(__file__).with_name("config.json")
    if config.is_file():
        obj=json.loads(config.read_text(encoding="utf-8-sig"))
        path=Path(obj["ffmpeg"])
        if not path.is_absolute() or not path.is_file(): raise ValueError("Configured FFmpeg executable not found.")
        return str(path)
    path=shutil.which("ffmpeg")
    if not path: raise ValueError("FFmpeg not installed. Run the companion installer.")
    return os.path.abspath(path)

def config_path():
    return Path(__file__).with_name("config.json")

def read_config():
    path=config_path()
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.is_file() else {}

def configured_directory():
    value=read_config().get("downloadFolder")
    if value:
        result=Path(value).expanduser()
        if not result.is_absolute():raise ValueError("Configured folder must be absolute.")
        return result
    return Path.home()/"Downloads"/"LocalStream"

def output_directory():
    result=configured_directory()
    result.mkdir(parents=True,exist_ok=True)
    if not result.is_dir():raise ValueError("Download folder is unavailable.")
    return result

def choose_directory():
    # Only a local OS dialog sets the output path. No page-selected path or
    # arbitrary folder argument is accepted through native messaging.
    try:
        import tkinter as tk
        from tkinter import filedialog
        root=tk.Tk();root.withdraw()
        try:
            root.attributes("-topmost",True)
            current=configured_directory()
            selected=filedialog.askdirectory(parent=root,title="Video Extract Helper — Download folder",initialdir=str(current if current.is_dir() else Path.home()),mustexist=True)
        finally:root.destroy()
    except Exception:
        raise ValueError("Folder picker unavailable. Run the installer with -DownloadFolder instead.") from None
    if not selected:return configured_directory(),False
    folder=Path(selected).resolve()
    if not folder.is_dir():raise ValueError("Choose an existing directory.")
    cfg=read_config();cfg["downloadFolder"]=str(folder)
    target=config_path()
    fd,temp=tempfile.mkstemp(prefix=".config-",suffix=".json",dir=target.parent)
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as f:json.dump(cfg,f,indent=2)
        os.replace(temp,target)
    finally:
        if os.path.exists(temp):os.unlink(temp)
    return folder,True

def ffprobe_path():
    configured=read_config().get("ffprobe")
    if configured:
        explicit=Path(configured)
        if explicit.is_absolute() and explicit.is_file():return str(explicit)
        raise ValueError("Configured FFprobe executable not found.")
    ffmpeg=Path(ffmpeg_path())
    suffix=".exe" if os.name=="nt" else ""
    for candidate in [ffmpeg.with_name("ffprobe"+suffix),ffmpeg.resolve().with_name("ffprobe"+suffix)]:
        if candidate.is_file():return str(candidate)
    found=shutil.which("ffprobe")
    if found:return os.path.abspath(found)
    raise ValueError("FFprobe is required. Install a complete FFmpeg build.")

def input_options(url,source_kind):
    args=["-protocol_whitelist",PROTOCOLS,"-format_whitelist",DEMUXERS,"-rw_timeout","20000000"]
    if urlsplit(url).scheme.lower()=="https":args+=["-tls_verify","1"]
    if source_kind in ("hls","dash"):args+=["-f",source_kind]
    return args

def select_streams(info,quality,require_audio,video_only,fmt):
    streams=info.get("streams",[])
    video=[x for x in streams if x.get("codec_type")=="video" and not x.get("disposition",{}).get("attached_pic")]
    audio=[x for x in streams if x.get("codec_type")=="audio"]
    def number(x):
        try:return int(x)
        except (TypeError,ValueError):return 0
    def bitrate(x):return number(x.get("bit_rate")) or number(x.get("tags",{}).get("variant_bitrate"))
    if fmt in AUDIO:
        if not audio:raise ValueError("No audio stream is available.")
        return None,max(audio,key=lambda x:(bitrate(x),number(x.get("channels"))))["index"]
    if not video:raise ValueError("No video stream is available.")
    if quality:
        video=[x for x in video if x.get("width")==quality["width"] and x.get("height")==quality["height"]]
        if not video:raise ValueError("Selected resolution is not available in the source. Refresh the list.")
    v=max(video,key=lambda x:(number(x.get("width"))*number(x.get("height")),bitrate(x)))
    # HLS variants have their own program; favor its audio where present.
    related=[]
    for program in info.get("programs",[]):
        indices={x.get("index") for x in program.get("streams",[])}
        if v["index"] in indices:related.extend(x for x in audio if x["index"] in indices)
    if related:audio=related
    if video_only:audio=[]
    if require_audio and not audio:raise ValueError("No audio was found; the video was not saved. Use Video only if intentional.")
    return v["index"],max(audio,key=lambda x:(bitrate(x),number(x.get("channels"))))["index"] if audio else None

def validate_job(msg):
    if set(msg)-{"op","id","url","format","mode","name","sourceKind","quality","requireAudio","videoOnly","audioFallback"}: raise ValueError("Unexpected job arguments.")
    jobid=msg.get("id")
    if not isinstance(jobid,str) or not re.fullmatch(r"[a-f0-9-]{36}",jobid): raise ValueError("Invalid job ID.")
    fmt=msg.get("format")
    mode=msg.get("mode")
    if not isinstance(fmt,str) or fmt not in FORMATS or mode not in ("copy","encode"):
        raise ValueError("Unsupported format or processing mode.")
    if msg.get("sourceKind") not in ("direct","hls","dash"): raise ValueError("Unknown source type.")
    quality=msg.get("quality")
    if quality is not None and (not isinstance(quality,dict) or set(quality)!={"width","height"} or any(type(quality[k]) is not int or not 1<=quality[k]<=32768 for k in quality)):
        raise ValueError("Invalid quality selection.")
    require_audio=msg.get("requireAudio",False);video_only=msg.get("videoOnly",False)
    if type(require_audio) is not bool or type(video_only) is not bool or require_audio and video_only:raise ValueError("Invalid audio selection.")
    url=validate_url(msg.get("url"))
    fallback=msg.get("audioFallback")
    if fallback:
        fallback=validate_url(fallback);u=urlsplit(url);a=urlsplit(fallback)
        if msg["sourceKind"] not in ("dash","hls") or (u.scheme,u.netloc,posixpath.dirname(u.path))!=(a.scheme,a.netloc,posixpath.dirname(a.path)) or not re.fullmatch(r"(?:(?:CMAF|DASH)_AUDIO(?:_\d+)?\.mp4|(?:CMAF|DASH)_\d+_audio\.mp4|audio(?:\.mp4)?)",posixpath.basename(a.path),re.I):
            raise ValueError("Invalid associated audio source.")
    return jobid,url,safe_name(msg.get("name")),fmt,mode,msg["sourceKind"],quality,require_audio,video_only,fallback

def build_command(ffmpeg,url,fmt,mode,source_kind,out,selected=None,secondary=None):
    args=[ffmpeg,"-hide_banner","-nostdin","-loglevel","error","-y"]+input_options(url,source_kind)+["-i",url]
    if secondary:args+=input_options(secondary[0],"direct")+["-i",secondary[0]]
    if selected is not None:
        vi,ai=selected
        if vi is not None:args+=["-map",f"0:{vi}"]
        if ai is not None:args+=["-map",f"0:{ai}"]
        elif secondary:args+=["-map",f"1:{secondary[1]}"]
    elif fmt in AUDIO:args+=["-map","0:a:0","-vn"]
    args+=["-sn","-dn","-map_metadata","-1","-map_chapters","-1"]
    args+=["-c","copy"] if mode=="copy" else ENCODE[fmt]
    if mode=="copy" and fmt in {"mp4","mov","m4a"}: args+=["-movflags","+faststart"]
    return args+["-f",MUXER[fmt],"-progress","pipe:1","-nostats",str(out)]

class Job:
    def __init__(self, validated):
        self.id,self.url,self.name,self.format,self.mode,self.source_kind,self.quality,self.require_audio,self.video_only,self.fallback_audio=validated
        self.cancelled=threading.Event()
        self.proc=None
        self.thread=threading.Thread(target=self.run,daemon=False)

    def cancel(self):
        self.cancelled.set()
        with STATE_LOCK:
            proc=self.proc
        if proc and proc.poll() is None:
            try: proc.terminate()
            except OSError: pass

    def send(self,type,**kw):
        write_message({"type":type,"id":self.id,**kw})

    def probe_source(self,url,kind):
        cmd=[ffprobe_path(),"-v","error"]+input_options(url,kind)+["-show_streams","-show_programs","-of","json",url]
        with STATE_LOCK:
            if self.cancelled.is_set():raise InterruptedError()
            self.proc=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0)
        try: data,_=self.proc.communicate(timeout=45)
        except subprocess.TimeoutExpired:
            self.proc.kill();self.proc.communicate();raise ValueError("Source inspection timed out.")
        if self.cancelled.is_set():raise InterruptedError()
        if self.proc.returncode or len(data)>8000000:raise ValueError("Unable to inspect source streams. The playlist may be unavailable or require authentication.")
        return json.loads(data)

    def probe(self):
        info=self.probe_source(self.url,self.source_kind)
        secondary=None
        try:
            selected=select_streams(info,self.quality,self.require_audio,self.video_only,self.format)
        except ValueError:
            if not self.fallback_audio or self.video_only:raise
            # Only use the separately observed, same-asset audio file when the
            # manifest did not expose audio. Never guess or silently substitute quality.
            selected=select_streams(info,self.quality,False,self.video_only,self.format) if self.format not in AUDIO else (None,None)
            if selected[1] is not None:raise
            _,ai=select_streams(self.probe_source(self.fallback_audio,"direct"),None,True,False,"mp3")
            secondary=(self.fallback_audio,ai)
        return selected,secondary

    def verify_output(self,part):
        # Inspect only the freshly created local output. Do not publish a
        # successful result if the promised video/audio streams are absent.
        probe=[ffprobe_path(),"-v","error","-protocol_whitelist","file","-show_entries","stream=codec_type,width,height","-of","json",str(part)]
        result=subprocess.run(probe,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=20,creationflags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0)
        if result.returncode:raise ValueError("Output verification failed.")
        streams=json.loads(result.stdout).get("streams",[])
        vs=[x for x in streams if x.get("codec_type")=="video"]
        has_audio=any(x.get("codec_type")=="audio" for x in streams)
        if self.format in VIDEO:
            if not vs:raise ValueError("Output has no video.")
            if self.quality and not any(x.get("width")==self.quality["width"] and x.get("height")==self.quality["height"] for x in vs):raise ValueError("Output did not match the selected resolution.")
        if (self.require_audio or self.format in AUDIO) and not has_audio:raise ValueError("Output has no audio; incomplete file was removed.")
        if self.cancelled.is_set():raise InterruptedError()

    def run(self):
        global CURRENT
        part=None
        try:
            ffmpeg=ffmpeg_path()
            dest=output_directory()
            # Random suffix avoids overwriting existing files; temporary file is
            # created exclusively in the same directory, not in a page-selected path.
            final=dest/(self.name+"."+self.format)
            if final.exists():final=dest/(self.name+"-"+uuid.uuid4().hex[:8]+"."+self.format)
            fd,tmp=tempfile.mkstemp(prefix=".localstream-",suffix="."+self.format,dir=dest)
            os.close(fd)
            part=Path(tmp)
            if self.cancelled.is_set(): raise InterruptedError()
            self.send("started")
            selected,secondary=self.probe()
            cmd=build_command(ffmpeg,self.url,self.format,self.mode,self.source_kind,part,selected,secondary)
            flags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0
            # No shell, no user-controlled environment options, no auth headers.
            # Discard raw stderr (it may contain a signed media URL).
            with STATE_LOCK:
                if self.cancelled.is_set(): raise InterruptedError()
                self.proc=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                                           text=True,encoding="utf-8",errors="replace",creationflags=flags)
            progress={}
            for line in self.proc.stdout:
                key,sep,value=line.strip().partition("=")
                if not sep: continue
                if key in ("out_time","speed"): progress[key]=value[:40]
                if key=="progress": self.send("progress",elapsed=progress.get("out_time",""),speed=progress.get("speed",""))
            code=self.proc.wait()
            if self.cancelled.is_set(): raise InterruptedError()
            if code or not part.stat().st_size:
                hint="FFmpeg could not process this source. It may require authentication, use an unsupported format/DRM, or need Convert instead of Remux."
                raise ValueError(hint)
            self.verify_output(part)
            # Use an exclusive hard link rather than overwriting any file. Same
            # directory/filesystem; supported by NTFS and normal Linux volumes.
            if os.name=="nt":
                os.rename(part,final)  # Windows rename fails if destination exists.
            else:
                os.link(part,final)
                part.unlink()
            part=None
            self.send("done",filename=final.name,message="Saved locally")
        except InterruptedError:
            self.send("cancelled",message="Cancelled; partial file removed.")
        except (ValueError,KeyError) as exc:
            self.send("error",message=str(exc) if isinstance(exc,ValueError) else "Invalid FFmpeg configuration.")
        except Exception:
            self.send("error",message="Local processing failed. Check FFmpeg, disk space and output folder permissions.")
        finally:
            if self.proc and self.proc.poll() is None:
                self.cancel()
                try:self.proc.wait(timeout=5)
                except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait()
            if part:
                try:part.unlink(missing_ok=True)
                except OSError:pass
            with STATE_LOCK:
                if CURRENT is self: CURRENT=None

def main():
    global CURRENT
    try:
        while True:
            msg=read_message()
            if msg is None: break
            op=msg.get("op")
            if op=="ping":
                if set(msg)!={"op"}: write_message({"type":"error","message":"Invalid ping."});continue
                try:
                    path=ffmpeg_path()
                    p=subprocess.run([path,"-version"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=5,
                                     creationflags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0)
                    write_message({"type":"pong","version":VERSION,"ffmpeg":p.returncode==0,"ffprobe":bool(ffprobe_path()),"folder":str(configured_directory())})
                except Exception:write_message({"type":"pong","version":VERSION,"ffmpeg":False})
            elif op=="chooseFolder":
                if set(msg)!={"op"}:write_message({"type":"error","message":"Invalid folder request."});continue
                try:
                    path,changed=choose_directory()
                    write_message({"type":"folder","folder":str(path),"changed":changed})
                except ValueError as exc:write_message({"type":"error","message":str(exc)})
            elif op=="download":
                try:
                    job=Job(validate_job(msg))
                    with STATE_LOCK:
                        if CURRENT is not None: raise ValueError("Local companion is already processing a job.")
                        CURRENT=job
                        job.thread.start()
                except ValueError as exc: write_message({"type":"error","message":str(exc)})
            elif op=="cancel":
                with STATE_LOCK:
                    if CURRENT and msg.get("id")==CURRENT.id:CURRENT.cancel()
            else:write_message({"type":"error","message":"Unknown action."})
    except (ValueError,OSError,UnicodeError):
        write_message({"type":"error","message":"Invalid native message."})
    finally:
        with STATE_LOCK:
            job=CURRENT
            if job:job.cancel()
        if job:
            job.thread.join(timeout=8)
            if job.proc and job.proc.poll() is None:
                job.proc.kill()
                job.thread.join(timeout=3)

if __name__=="__main__":
    main()
