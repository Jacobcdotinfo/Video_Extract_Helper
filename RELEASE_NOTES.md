# Video Extract Helper v0.3.0 - Initial public preview

A lightweight, privacy-focused Firefox sidebar for saving downloadable web video and audio, with **no required local application for ordinary downloads**.

### Highlights

- Detects direct media, HLS and DASH playlists, with thumbnails, titles, advertised quality, duration and estimated size when available.
- Save direct video/audio files unchanged with Firefox's download manager.
- Optional Windows companion extends the same interface with playlist downloads, separate audio/video merging (including Reddit DASH), lossless remuxing, conversion, audio extraction and a custom processed-file folder.
- Smart default actions, visibly disabled advanced options until the companion is ready, and a direct link to the optional setup.
- Custom filename and Save As, browser download progress, cancel, and reveal completed browser downloads.
- No subscriptions, telemetry, accounts, remote processing or always-running companion service.

### Installation

1. Install the Mozilla-signed XPI once it is available. For testing the unsigned XPI only, open about:debugging#/runtime/this-firefox and Load Temporary Add-on. Standard Firefox removes temporary add-ons on restart.
2. Click Video Extract Helper's toolbar icon to open the sidebar. Play media or Scan.
3. Optional (Windows 10/11 64-bit): run the companion setup EXE when available, or extract the Windows companion ZIP and run Install-Companion.cmd. The setup reuses existing dependencies or asks permission to install missing Python and FFmpeg/FFprobe through winget. Click Check again in Firefox afterward.
4. Uninstall the companion through Windows Apps & features, if desired. Direct browser downloads continue to work.

### Downloads

- Firefox XPI (unsigned): temporary loading and Mozilla signing submission.
- Windows companion ZIP: automated script setup.
- Windows companion setup EXE: build using the included GitHub Actions workflow / Inno Setup recipe; attach the resulting EXE once built and verified.
- Source: GitHub source archive.

### Overhead

No background service or startup task. The helper is launched for checks, folder selection or a requested processing job and exits afterward; browser-only downloads use Firefox. FFmpeg conversions consume CPU, RAM, disk, electricity and time; lossless remux is usually lighter. Missing dependency downloads incur one-time network and disk usage. No service fee.

### Preview limitations

Protected/encrypted streams, unsupported sites and inaccessible authentication-dependent media are not supported. Source detection does not guarantee a successful download. Native jobs are local and queue/history are not persistent across Firefox restarts. Windows installation and actual Firefox behavior should be verified before labeling this a stable release.

Report bugs: https://github.com/Jacobcdotinfo/Video_Extract_Helper/issues
