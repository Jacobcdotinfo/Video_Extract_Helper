# Video Extract Helper
**Firefox media downloader - browser-first, with optional local processing.**

Video Extract Helper detects downloadable media on the active tab and displays it in a compact Firefox sidebar. Ordinary video and audio files are saved using Firefox itself. An optional Windows companion provides stream merging, playlist downloading, remuxing, conversion and audio extraction. No account, subscription, usage limit, telemetry, paid feature checks or cloud processing.

[Get releases](https://github.com/Jacobcdotinfo/Video_Extract_Helper/releases) · [Report an issue](https://github.com/Jacobcdotinfo/Video_Extract_Helper/issues)

## Features and requirements

| Feature | Firefox alone | With optional companion |
|---|:---:|:---:|
| Detect HTTP(S) video/audio and playlists | Yes | Yes |
| Thumbnails, titles, duration, quality and size when available | Yes | Yes |
| Copy media URLs | Yes | Yes |
| Direct file download (unchanged, including MP4, WebM, MP3) | Yes | Yes |
| Browser destination / Save As, download progress, cancel, show in folder | Yes | Yes |
| Download HLS or DASH playlists | No | Yes, supported unprotected streams |
| Merge separate video and audio (including Reddit's DASH) | No | Yes |
| Select stream quality for saved output | No | Yes, when the manifest exposes it |
| Extract audio / convert formats | No | Yes |
| Separate automatic output directory for processed files | No | Yes |

Advanced controls are disabled until the companion responds. A Browser mode notice links to its optional download. Direct-file saving does not depend on the companion and preserves the source bytes, including its original codecs and audio (if present). No DRM or access-control circumvention.

## Install

### Firefox extension

Firefox 128 or newer (desktop), including Windows, macOS and Linux. Browser-only features are cross-platform in design; actual integration has not been tested on every OS.

1. Open the [releases page](https://github.com/Jacobcdotinfo/Video_Extract_Helper/releases).
2. For a **Mozilla-signed XPI** (once provided), open Firefox's Add-ons Manager with Ctrl+Shift+A, select the gear, choose **Install Add-on From File**, and pick the signed XPI.
3. Pin Video Extract Helper to the toolbar. Click the icon to open the sidebar.

**Unsigned development XPI:** standard Firefox requires Mozilla signing for permanent installation. For temporary testing only, go to about:debugging#/runtime/this-firefox, click **Load Temporary Add-on**, and select the unsigned XPI. Temporary add-ons disappear after restarting Firefox. If using the source, load extension/manifest.json instead. Do not disable signature enforcement.

### Optional Windows companion (64-bit Windows 10/11)

You do not need this for direct file downloads.

- When available, download the Windows companion setup EXE from Releases and run it.
- Alternatively, extract the Windows companion ZIP and double-click **Install-Companion.cmd**. The archive must be extracted first.
- Finish or cancel existing companion downloads before upgrading.
- Setup searches for functional Python 3.9+ with Tkinter, FFmpeg and FFprobe; if missing, it asks permission to use Windows Package Manager (winget) to install Python.Python.3.13 and/or Gyan.FFmpeg. Internet is needed only if dependencies must be downloaded. The upstream programs have their own licenses; setup asks before accepting package/source agreements. No package files are redistributed in this repository.
- Installs the small host in %LOCALAPPDATA%\Programs\Video Extract Helper Companion, registers only the current user's Firefox native messaging host, and adds an entry in Windows Apps & features. No administrator permissions are required for the host; third-party installers may have their own requirements.
- Setup verifies that the Python host responds and that FFmpeg/FFprobe are available before registration. If winget is unavailable, install Microsoft App Installer or install Python with Tkinter and a complete FFmpeg/FFprobe build yourself and retry.
- Check again in the sidebar after setup. The browser may need to be restarted if it does not detect the fresh registration. Existing 0.2.0 companions remain protocol compatible. An old %LOCALAPPDATA%\LocalStream install is left untouched; an existing download-folder preference is reused when available.

Advanced setup (PowerShell, in the extracted companion folder):

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install-windows.ps1 -PythonPath "C:\Path\python.exe" -FfmpegPath "C:\Path\ffmpeg.exe" -FfprobePath "C:\Path\ffprobe.exe" -DownloadFolder "D:\Videos"

All arguments are optional. The execution-policy override applies only to that process, not to Windows globally.

**Uninstall:** Windows Settings -> Apps -> Installed apps / Apps & features -> Video Extract Helper Companion. This removes the registered host and installed companion files. Python, FFmpeg, old development files and downloaded media are not removed.

## Use

1. Play a video briefly, then open the extension sidebar. If necessary, click Scan.
2. A direct file has a Save button labeled with its original extension. It downloads unchanged through Firefox, even if no companion is installed.
3. For stream sources the companion enables Save MP4 / Save audio. Quality defaults to the highest advertised resolution; choose another rendition when offered.
4. The three-dot menu offers Download as, original-file Save As (direct files), audio-only MP3, video-only MP4, and copy URL. Advanced formats are disabled in browser mode. The composer lets you customize the name and, with the companion, output formats and processing.
5. The Downloads tab lists queued, running and finished jobs, with browser byte progress or FFmpeg elapsed time and speed. Completed browser jobs can be revealed in the download folder; unfinished jobs can be cancelled.
6. Settings distinguishes Firefox's download location from the optional companion output folder. Firefox downloads follow Firefox's Settings > General > Files and Applications. Enable Always ask where to save to force a destination dialog. New companion installations default to Downloads\Video Extract Helper. Existing installations retain their configured folder, or their previous Downloads\LocalStream default.

### Processing options

- **Original file:** no decoding or encoding. Save As offers an arbitrary local destination through Firefox.
- **Remux:** stream copy into the selected container, usually fast and lossless. Not all codecs are valid in all containers. Use Convert if incompatible.
- **Convert:** re-encode locally using FFmpeg. This can use substantial CPU and takes time, with possible quality loss; no GPU acceleration is configured.
- **Video only:** intentionally excludes audio. Where audio is expected, normal native video downloads fail rather than silently creating a mute file.
- Formats: MP4, MKV, WebM, MOV, AVI, TS, MP3, M4A, WAV, FLAC, OGG, Opus.

## Costs, privacy, overhead

The extension and companion have no paid features. No account, subscription, processing fee, upload service or vendor telemetry. Downloads still use your network bandwidth and disk space. Running FFmpeg uses your computer's CPU and power; remuxing normally takes less processing than conversion.

**The companion is not an always-running application.** Firefox launches it on demand for a readiness check, folder selection or processing. A one-message readiness check exits after the reply. A download uses a native-messaging connection; when the job ends or is cancelled, the extension disconnects and the host exits. No service, startup item, scheduled task, listening HTTP server or idle resident process is installed. A brief helper launch may occur when the sidebar opens or Check again is clicked. While a job is in progress it runs until finished or cancelled. Direct downloads use the browser download manager and do not launch the processing companion.

Dependency downloads and installed disk space vary based on installed tools and current package versions; FFmpeg full builds can be hundreds of MB installed. No external runtime, FFmpeg or Python is bundled in the small installer; winget obtains missing tools once with permission. A fresh setup may need several minutes.

The extension requests HTTP(S) host, webRequest, webNavigation, tabs, scripting, storage, downloads and nativeMessaging permissions to detect media, inspect playlists, download files, store session state and optionally contact its narrowly allowlisted local host. It does not collect or send browsing history to a vendor. Manifest metadata fetches omit credentials and referrer, use bounded size and timeout. Direct downloads use Firefox's cookie/download behavior; the native host does not export Firefox cookie or authorization data. Source URLs and queue records remain in Firefox session storage; browser downloads may appear in Firefox's normal history. Companion output/configuration exists on disk. Media origins/CDNs see direct requests; package sources see dependency downloads if approved.

For more detail see PRIVACY.md.

## Known limitations

This is an initial public preview, not an exhaustive per-site extractor. Some media may require login, private playback APIs, special headers, or unsupported formats. The extension groups Reddit asset renditions and recognized manifest references; it does not guess unrelated video/audio URLs. Generic direct files may contain only the streams actually present in the source. Protected/encrypted media is not supported; use only content you have permission to download. Detection is not a guarantee of downloadability. A source can expire before saving. Native outputs require a readable media stream and compatible FFmpeg codecs. Firefox controls automatic browser download locations; arbitrary automatic output paths require the companion or a Save As dialog. Queue/detection state is session-only.

## Develop / build

Repository layout:

- extension/ - Firefox WebExtension (plain JavaScript, CSS, HTML; no npm dependencies)
- companion/ - native messaging implementation, installation and uninstallation scripts
- installer/ - Inno Setup 6 recipe for the GUI Windows EXE
- tests/ - unit, mock WebExtension integration, and local FFmpeg fixtures
- scripts/package.py - reproducible packaging using Python standard library
- .github/workflows/build.yml - CI tests and Windows GUI installer build

Run locally:

    python scripts/package.py
    node tests/test_core.js
    node tests/test_media.js
    node tests/test_panel_feedback.js
    node tests/test_browser_mode.js
    node tests/test_queue.js --native
    python tests/test_native.py

FFmpeg and FFprobe must be on PATH for native tests. The fixtures are original and served locally.

For the Windows EXE, install Inno Setup 6 on Windows and compile installer/VideoExtractHelper.iss with ISCC.exe, or use GitHub Actions. See PUBLISHING.md. The PowerShell ZIP runs the same installation logic as the EXE. Mozilla signing and Windows executable code signing are separate processes; neither is performed by this source build.

## Attribution

No third-party downloader source or branding is included. Python and FFmpeg are separate upstream projects, installed independently and governed by their own licenses. See THIRD_PARTY.md. A repository-wide source license has not yet been selected by the repository owner.

## Development & Credits

Video Extract Helper was conceived, directed and maintained by
[jacobc.info](https://github.com/Jacobcdotinfo).

The application was developed collaboratively with OpenAI's
[ChatGPT](https://chatgpt.com/) and [Codex](https://github.com/codex),
which provided AI-assisted implementation, debugging, testing,
documentation and release packaging. A person tested it. Obviously. I'm not a monster. But I accept no liability.
