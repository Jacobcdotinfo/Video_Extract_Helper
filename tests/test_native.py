import functools, http.server, json, os, pathlib, struct, subprocess, sys, tempfile, threading, time, unittest, uuid, shutil
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"companion"))
import localstream_host as host

def send(p,obj):
    b=json.dumps(obj).encode();p.stdin.write(struct.pack("=I",len(b))+b);p.stdin.flush()
def recv(p):
    h=p.stdout.read(4)
    if not h: raise RuntimeError("Host exited unexpectedly")
    return json.loads(p.stdout.read(struct.unpack("=I",h)[0]))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        if self.path != "/slow.mp4": return super().do_GET()
        self.send_response(200);self.send_header("Content-Type","video/mp4");self.end_headers()
        try:
            for _ in range(50):
                self.wfile.write(b"\0"*1024);self.wfile.flush();time.sleep(.1)
        except (BrokenPipeError,ConnectionResetError):pass
class NativeTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.dir=pathlib.Path(self.temp.name)
        self.source=self.dir/"source";self.source.mkdir()
        self.home=self.dir/"home";self.home.mkdir()
        self.server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Quiet,directory=str(self.source)))
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
        self.base=f"http://127.0.0.1:{self.server.server_port}"
        self.env=dict(os.environ,HOME=str(self.home),USERPROFILE=str(self.home))
        self.host_dir=self.dir/"companion";self.host_dir.mkdir();shutil.copy2(ROOT/"companion"/"localstream_host.py",self.host_dir/"localstream_host.py")
        self.proc=subprocess.Popen([sys.executable,"-u",str(self.host_dir/"localstream_host.py")],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=self.env)
    def tearDown(self):
        self.proc.stdin.close()
        try:self.proc.wait(timeout=15)
        except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait()
        self.proc.stdout.close();self.proc.stderr.close()
        self.server.shutdown();self.server.server_close();self.temp.cleanup()
    def prepare(self):
        subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i","testsrc2=size=160x90:rate=24","-f","lavfi","-i","anullsrc=r=44100:cl=stereo","-t","2","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac",str(self.source/"test.mp4")],check=True)
    def job(self,path,fmt,mode,source="direct",expected="done",folder=None,**extra):
        send(self.proc,{"op":"download","id":str(uuid.uuid4()),"url":self.base+path,"name":"test","format":fmt,"mode":mode,"sourceKind":source,**extra})
        while True:
            msg=recv(self.proc)
            if msg["type"] in ("done","error","cancelled"):break
        self.assertEqual(msg["type"],expected,msg)
        if expected=="done":
            f=(folder or self.home/"Downloads"/"LocalStream")/msg["filename"]
            self.assertGreater(f.stat().st_size,0)
            subprocess.run(["ffprobe","-v","error",str(f)],check=True)
        # Native host clears the job after completing its final message.
        time.sleep(.1)
        return f if expected=="done" else msg
    def test_downloads(self):
        self.prepare()
        send(self.proc,{"op":"ping"});self.assertTrue(recv(self.proc)["ffmpeg"])
        self.job("/test.mp4","mkv","copy")
        self.job("/test.mp4","mp4","encode")
        self.job("/test.mp4","mp3","encode")
        self.job("/test.mp4","webm","encode")
        for fmt in ("mov","avi","ts","m4a","wav","flac","ogg","opus"):
            self.job("/test.mp4",fmt,"encode")
        subprocess.run(["ffmpeg","-v","error","-y","-i",str(self.source/"test.mp4"),"-c","copy","-f","hls","-hls_time","1",str(self.source/"hls.m3u8")],check=True)
        self.job("/hls.m3u8","mp4","copy","hls")
        subprocess.run(["ffmpeg","-v","error","-y","-i",str(self.source/"test.mp4"),"-c","copy","-f","dash",str(self.source/"dash.mpd")],check=True)
        self.job("/dash.mpd","mkv","copy","dash")
    def test_reddit_style_quality_and_audio(self):
        # Original synthetic portrait video: two video tracks, separately
        # packaged audio, like Reddit's CMAF/DASH representations.
        subprocess.run(["ffmpeg","-v","error","-y",
            "-f","lavfi","-i","color=c=blue:s=96x170:r=10",
            "-f","lavfi","-i","color=c=green:s=720x1280:r=10",
            "-f","lavfi","-i","anullsrc=r=44100:cl=stereo","-t","1.2",
            "-map","0:v","-map","1:v","-map","2:a","-c:v","libx264","-preset","ultrafast","-c:a","aac",
            "-f","dash","-adaptation_sets","id=0,streams=0 id=1,streams=1 id=2,streams=2",str(self.source/"DASHPlaylist.mpd")],check=True)
        def verify(file,width,height):
            info=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-of","json",str(file)]))
            streams=info["streams"]
            self.assertEqual([(x["width"],x["height"]) for x in streams if x["codec_type"]=="video"],[(width,height)])
            self.assertEqual(sum(x["codec_type"]=="audio" for x in streams),1)
        verify(self.job("/DASHPlaylist.mpd","mp4","copy","dash",requireAudio=True),720,1280)
        verify(self.job("/DASHPlaylist.mpd","mp4","copy","dash",quality={"width":96,"height":170},requireAudio=True),96,170)
        err=self.job("/DASHPlaylist.mpd","mp4","copy","dash",expected="error",quality={"width":480,"height":854},requireAudio=True)
        self.assertIn("resolution",err["message"])
        subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i","color=c=blue:s=96x170:r=10","-t","1","-c:v","libx264",str(self.source/"CMAF_96.mp4")],check=True)
        err=self.job("/CMAF_96.mp4","mp4","copy",expected="error",requireAudio=True)
        self.assertIn("No audio",err["message"])
        self.job("/CMAF_96.mp4","mp4","copy",videoOnly=True)
        # Manifest containing only video with separately observed audio URL.
        subprocess.run(["ffmpeg","-v","error","-y","-i",str(self.source/"CMAF_96.mp4"),"-c","copy","-f","dash","-init_seg_name","only-init-$RepresentationID$.m4s","-media_seg_name","only-chunk-$RepresentationID$-$Number%05d$.m4s",str(self.source/"video-only.mpd")],check=True)
        subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i","anullsrc=r=44100:cl=stereo","-t","1","-c:a","aac",str(self.source/"CMAF_AUDIO_128.mp4")],check=True)
        verify(self.job("/video-only.mpd","mp4","copy","dash",requireAudio=True,audioFallback=self.base+"/CMAF_AUDIO_128.mp4"),96,170)
        result=self.job("/video-only.mpd","mp4","copy","dash",expected="error",requireAudio=True,audioFallback="https://other.example/CMAF_AUDIO_128.mp4")
        self.assertIn("Invalid associated audio",result["message"])
    def test_custom_folder(self):
        self.prepare()
        folder=self.dir/"chosen output folder";folder.mkdir()
        (self.host_dir/"config.json").write_text(json.dumps({"ffmpeg":shutil.which("ffmpeg"),"downloadFolder":str(folder)}))
        send(self.proc,{"op":"ping"});reply=recv(self.proc);self.assertEqual(reply["folder"],str(folder))
        f=self.job("/test.mp4","mp4","copy",folder=folder,requireAudio=True)
        self.assertEqual(f.name,"test.mp4")
        f2=self.job("/test.mp4","mp4","copy",folder=folder,requireAudio=True)
        self.assertNotEqual(f2,f)
        self.assertTrue(f.exists())
    def test_cancel(self):
        ident=str(uuid.uuid4())
        send(self.proc,{"op":"download","id":ident,"url":self.base+"/slow.mp4","name":"slow","format":"mkv","mode":"copy","sourceKind":"direct"})
        self.assertEqual(recv(self.proc)["type"],"started")
        send(self.proc,{"op":"cancel","id":ident})
        while True:
            msg=recv(self.proc)
            if msg["type"] in ("done","error","cancelled"):break
        self.assertEqual(msg["type"],"cancelled")
        time.sleep(.2)
        self.assertFalse(list((self.home/"Downloads"/"LocalStream").iterdir()))
    def test_security(self):
        for url in ["file:///etc/passwd","ftp://example.com/media","https://user:pass@example.com/media","http://example.com/\n-x"]:
            with self.assertRaises(ValueError):host.validate_url(url)
        self.assertEqual(host.safe_name("NUL"),"media")
        self.assertNotIn("/",host.safe_name("../../evil"))
        with self.assertRaises(ValueError):host.validate_job({"op":"download","args":["-i","file:///x"]})
        self.prepare()
        (self.source/"malicious.m3u8").write_text("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n")
        self.job("/malicious.m3u8","mp4","copy","hls",expected="error")
        self.assertFalse(list((self.home/"Downloads"/"LocalStream").glob(".localstream-*")))
if __name__=="__main__":unittest.main(verbosity=2)
