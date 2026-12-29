# Third party software

No Python interpreter, FFmpeg executables, Inno Setup compiler, or external JavaScript media library is bundled in the source or XPI.

- Python: https://www.python.org/ (PSF license and bundled component licenses). Installed separately, optionally through winget package Python.Python.3.13.
- FFmpeg/FFprobe: https://ffmpeg.org/ (LGPL/GPL depending on build). Setup optionally installs Gyan.FFmpeg through winget, a build distributed under applicable upstream terms. See https://www.gyan.dev/ffmpeg/builds/.
- Inno Setup: https://jrsoftware.org/isinfo.php is a build tool for the optional setup EXE, not required for the ZIP or extension.
- Firefox Native Messaging and downloads APIs are platform interfaces; addon source is independent.

No third-party package licenses are overridden by this repository. Review applicable license notices and distribution obligations if deciding to bundle upstream binaries in a future release.
