; Inno Setup 6 bootstrap, same per-user installation script as the ZIP.
[Setup]
AppId=VideoExtractHelperCompanionBootstrap
AppName=Video Extract Helper Companion
AppVersion=0.3.0
AppPublisher=Video Extract Helper
AppPublisherURL=https://github.com/Jacobcdotinfo/Video_Extract_Helper
AppSupportURL=https://github.com/Jacobcdotinfo/Video_Extract_Helper/issues
DefaultDirName={localappdata}\Programs\Video Extract Helper Companion
CreateAppDir=no
Uninstallable=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=no
OutputDir=..\dist
OutputBaseFilename=Video_Extract_Helper_Companion_Setup_0.3.0_x64
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Files]
Source: "..\companion\install-windows.ps1"; Flags: dontcopy
Source: "..\companion\uninstall-windows.ps1"; Flags: dontcopy
Source: "..\companion\localstream_host.py"; Flags: dontcopy

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  ScriptPath: String;
begin
  Result := '';
  ExtractTemporaryFile('install-windows.ps1');
  ExtractTemporaryFile('uninstall-windows.ps1');
  ExtractTemporaryFile('localstream_host.py');
  ScriptPath := ExpandConstant('{tmp}\install-windows.ps1');
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
     '-NoProfile -ExecutionPolicy Bypass -File "' + ScriptPath + '" -FromSetup',
     ExpandConstant('{tmp}'), SW_SHOW, ewWaitUntilTerminated, ResultCode) then
    Result := 'Could not start companion setup.'
  else if ResultCode <> 0 then
    Result := 'Companion setup did not complete. Review the setup message and try again.';
end;
