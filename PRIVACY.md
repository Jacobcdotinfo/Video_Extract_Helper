# Privacy and data handling

Video Extract Helper performs detection and downloading locally. There is no vendor backend, telemetry, analytics, advertising, remote license check or subscription. The extension does not collect or transmit user data to the developer.

- Network response metadata and tab DOM media metadata are inspected to identify candidate URLs, names, durations, resolution and thumbnails.
- Candidate URLs, parsed playlist data and queue status are kept in Firefox session storage. The always-ask setting is stored locally. Browser download records are managed by Firefox. No persistent extension download history is implemented.
- For playlist inspection, the extension requests the detected manifest from its source, with no credentials or referrer; the URL itself may include a source-supplied token. Page-supplied poster images can also be loaded.
- Direct file downloads use Firefox's downloads API; source sites may receive associated cookies in accordance with browser behavior.
- For an explicitly selected advanced download, the extension provides the selected source URL, requested format and options to the local companion over Firefox Native Messaging (stdio, not a listening server). FFmpeg contacts the media origin/CDN and writes to the configured local folder. No browser cookies or authorization headers are exported. Native processing is not sandboxed; the host runs as the current user.
- The companion installer optionally contacts Windows Package Manager and upstream package sources to acquire missing Python/FFmpeg only after consent. Installed third-party software has its own privacy/license terms.
- No DRM circumvention or authenticated playback APIs are provided. Use trusted sources you have permission to save.

Questions: https://github.com/Jacobcdotinfo/Video_Extract_Helper/issues
