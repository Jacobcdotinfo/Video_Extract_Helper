# Publishing checklist (maintainer only)

1. Extract the contents of the GitHub-ready source ZIP into the root of the empty Video_Extract_Helper repository, including hidden .github and .gitignore. Do not upload the containing directory itself.
2. Commit the source to main (for an empty repository, open a shell in the extracted root and run the commands below). In GitHub, Actions -> Build and test release packages -> Run workflow. The workflow runs Linux tests, checks PowerShell syntax and builds the unsigned XPI, script ZIP and Inno Setup 6 EXE on Windows. Alternatively compile installer/VideoExtractHelper.iss using Inno Setup 6 locally. The final EXE is named Video_Extract_Helper_Companion_Setup_0.3.0_x64.exe.
3. Download the workflow artifact ZIP and extract its three files. Test the setup on a fresh Windows 10 or 11 x64 account: no existing companion, dependencies absent (accept installation), existing dependencies (reuse), declined download, uninstall/reinstall. Test Windows Apps & features, no startup entry, sidebar Check again, actual direct and HLS/DASH jobs, cancelling, and Firefox upgrade from 0.2.2. Do not publish the EXE if setup tests fail. The setup is unsigned unless you code-sign it.
4. Submit the unsigned XPI to Mozilla Add-ons Developer Hub (https://addons.mozilla.org/developers/) as a self-distributed / unlisted extension if you wish to retain GitHub distribution. See https://extensionworkshop.com/documentation/publish/submitting-an-add-on/#self-distribution. Submit readable source if requested. Download the signed XPI and confirm that it installs permanently in standard Firefox. If using an AMO listing instead, follow its distribution requirements. Preserve the extension ID; otherwise update the native host allowlist and existing installations.
5. Create a GitHub draft Release (tag v0.3.0, name "Video Extract Helper v0.3.0 - Initial public preview"). Paste RELEASE_NOTES.md into the release description. Attach the SIGNED XPI, optional EXE and optional companion ZIP. If also attaching the unsigned XPI, label it clearly as temporary/development only. Edit the Downloads section to reflect what is actually attached. Publish only after testing.
6. Decide on a source code license before presenting the repository as open source. No license was selected on your behalf. If you choose a license, add its complete text to LICENSE and update README. Third-party Python, FFmpeg and Inno Setup retain separate licenses.
7. Optionally generate SHA-256 digests after Mozilla signing and any Windows signing, and attach them to the release. GitHub Actions prints the hashes of its unsigned build artifacts.

The included workflow has not yet been run on GitHub. It deliberately uploads workflow artifacts without publishing releases or signing anything, leaving final distribution with the maintainer.

## Upload using Git (empty repository only)

    git init
    git add .
    git commit -m "Initial public preview v0.3.0"
    git branch -M main
    git remote add origin https://github.com/Jacobcdotinfo/Video_Extract_Helper.git
    git push -u origin main

Authenticate with GitHub if prompted. If the repository is no longer empty, clone it first, copy the source files into the clone, inspect the diff and commit normally rather than overwriting existing history.
