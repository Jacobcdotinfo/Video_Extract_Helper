"""Build an unsigned XPI and script installer ZIP without extra packages."""
from pathlib import Path
import json, zipfile, hashlib
root=Path(__file__).resolve().parents[1]
version=json.loads((root/'extension/manifest.json').read_text())['version']
dist=root/'dist'; dist.mkdir(exist_ok=True)
def make(name, files, base):
    target=dist/name
    with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for f in sorted(files):
            if f.is_file():
                info=zipfile.ZipInfo(f.relative_to(base).as_posix(),(2026,12,28,0,0,0))
                info.external_attr=0o644<<16
                z.writestr(info,f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    print(target.name, hashlib.sha256(target.read_bytes()).hexdigest())
make(f'Video_Extract_Helper_{version}_unsigned.xpi',(root/'extension').rglob('*'),root/'extension')
make(f'Video_Extract_Helper_Companion_{version}_Windows.zip',(root/'companion').glob('*'),root/'companion')
