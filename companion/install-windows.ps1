param([string]$PythonPath,[string]$FfmpegPath,[string]$FfprobePath,[string]$DownloadFolder,[switch]$FromSetup)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$Dest=Join-Path $env:LOCALAPPDATA 'Programs\Video Extract Helper Companion'
$Legacy=Join-Path $env:LOCALAPPDATA 'LocalStream'
$Key='HKCU:\Software\Mozilla\NativeMessagingHosts\localstream.companion'
$UninstallKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoExtractHelperCompanion'
$Repo='https://github.com/Jacobcdotinfo/Video_Extract_Helper'
$Utf8=New-Object System.Text.UTF8Encoding($false)
$NL=[Environment]::NewLine
Add-Type -AssemblyName System.Windows.Forms
function Message($Text,$Buttons='OK',$Icon='Information'){
    [System.Windows.Forms.MessageBox]::Show($Text,'Video Extract Helper Companion',[System.Windows.Forms.MessageBoxButtons]$Buttons,[System.Windows.Forms.MessageBoxIcon]$Icon)
}
function Refresh-Path {
    $env:Path=[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')+';'+$env:Path
}
function Command-Path($Command){
    $c=Get-Command $Command -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if($c){$c.Source}
}
function Read-Config($Dir){
    try{Get-Content -Raw -LiteralPath (Join-Path $Dir 'config.json') | ConvertFrom-Json}catch{$null}
}
function First-Existing($Paths){
    foreach($p in $Paths){if($p -and (Test-Path -LiteralPath $p -PathType Leaf)){return (Get-Item -LiteralPath $p).FullName}}
}
function Find-Python {
    $paths=@($PythonPath,(Command-Path 'python.exe'))
    $root=Join-Path $env:LOCALAPPDATA 'Programs\Python'
    if(Test-Path $root){$paths+=@(Get-ChildItem $root -Directory | Sort-Object Name -Descending | ForEach-Object {Join-Path $_.FullName 'python.exe'})}
    foreach($reg in @('HKCU:\Software\Python\PythonCore','HKLM:\Software\Python\PythonCore','HKLM:\Software\WOW6432Node\Python\PythonCore')){
        if(Test-Path $reg){
            foreach($v in (Get-ChildItem $reg | Sort-Object Name -Descending)){
                try{$p=(Get-Item (Join-Path $v.PSPath 'InstallPath')).GetValue('ExecutablePath');if($p){$paths+=$p}}catch{}
            }
        }
    }
    foreach($p in $paths){
        if(!$p -or $p -match '\\Microsoft\\WindowsApps\\' -or !(Test-Path -LiteralPath $p -PathType Leaf)){continue}
        try{& $p -I -c 'import sys, tkinter; assert sys.version_info >= (3, 9)' 2>$null;if($LASTEXITCODE -eq 0){return (Get-Item -LiteralPath $p).FullName}}catch{}
    }
}
function Find-FFmpeg {
    $old=Read-Config $Dest;if(!$old){$old=Read-Config $Legacy}
    $links=Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'
    $machineLinks=Join-Path $env:ProgramFiles 'WinGet\Links'
    $paths=@($FfmpegPath,$old.ffmpeg,(Command-Path 'ffmpeg.exe'),(Join-Path $links 'ffmpeg.exe'),(Join-Path $machineLinks 'ffmpeg.exe'))
    foreach($root in @((Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'),(Join-Path $env:ProgramFiles 'WinGet\Packages'))){
        if(Test-Path $root){$paths+=@(Get-ChildItem $root -Directory -Filter 'Gyan.FFmpeg*' -ErrorAction SilentlyContinue | ForEach-Object {Get-ChildItem $_.FullName -Recurse -File -Filter 'ffmpeg.exe' -ErrorAction SilentlyContinue} | ForEach-Object FullName)}
    }
    foreach($p in $paths){
        if(!$p -or !(Test-Path -LiteralPath $p -PathType Leaf)){continue}
        $probe=First-Existing @($FfprobePath,(Join-Path (Split-Path -Parent $p) 'ffprobe.exe'),$old.ffprobe,(Command-Path 'ffprobe.exe'))
        if(!$probe){continue}
        try{& $p -version 2>$null | Out-Null;if($LASTEXITCODE -ne 0){continue};& $probe -version 2>$null | Out-Null;if($LASTEXITCODE -eq 0){return @{ffmpeg=(Get-Item -LiteralPath $p).FullName;ffprobe=$probe}}}catch{}
    }
}
function Install-Dependency($Package){
    $winget=Command-Path 'winget.exe'
    if(!$winget){throw 'Windows Package Manager (winget) is missing. Install Microsoft App Installer or manually install Python 3.9+ with Tkinter and FFmpeg/FFprobe; then retry.'}
    Write-Host "Installing $Package using winget..."
    & $winget install --id $Package --exact --source winget --scope user --accept-package-agreements --accept-source-agreements --disable-interactivity
    if($LASTEXITCODE -ne 0){Write-Warning "winget returned $LASTEXITCODE; checking for the package anyway."}
    Refresh-Path
}
try{
    if(![Environment]::Is64BitOperatingSystem){throw 'This companion setup targets 64-bit Windows.'}
    if(!$FromSetup -and (Message ('Install or repair the optional companion for your account?'+$NL+$NL+'No startup task, service or background agent will be installed.') 'OKCancel') -ne 'OK'){exit 0}
    if($Dest -match '[%"!\r\n&|<>^]'){throw 'The Windows profile path contains characters unsupported by the batch launcher.'}
    Refresh-Path
    $py=Find-Python;$ff=Find-FFmpeg
    $needed=@();if(!$py){$needed+='Python 3.13 with Tkinter'};if(!$ff){$needed+='FFmpeg and FFprobe (Gyan.FFmpeg)'}
    if($needed.Count){
        $prompt='Setup needs these free third-party tools:'+$NL+$NL+($needed -join $NL)+$NL+$NL+'Install via Windows Package Manager (winget)? This uses internet and accepts the sources and package license agreements. Existing tools are reused.'
        if((Message $prompt 'YesNo' 'Question') -ne 'Yes'){throw 'Dependency installation declined. Install the tools manually and rerun setup.'}
        if(!$py){Install-Dependency 'Python.Python.3.13';$py=Find-Python}
        if(!$ff){Install-Dependency 'Gyan.FFmpeg';$ff=Find-FFmpeg}
    }
    if(!$py -or !$ff){throw 'Could not locate working Python (with Tkinter), FFmpeg and FFprobe. Restart setup or provide explicit executable paths to install-windows.ps1.'}
    if($py -match '[%"!\r\n&|<>^]'){throw 'The Python path contains characters unsupported by the batch launcher.'}
    $old=Read-Config $Dest;if(!$old){$old=Read-Config $Legacy}
    $cfg=@{ffmpeg=$ff.ffmpeg;ffprobe=$ff.ffprobe}
    if($DownloadFolder){
        if(![IO.Path]::IsPathRooted($DownloadFolder)){throw 'DownloadFolder must be absolute.'}
        New-Item -ItemType Directory -Path $DownloadFolder -Force | Out-Null
        $cfg.downloadFolder=(Resolve-Path -LiteralPath $DownloadFolder).Path
    }elseif($old -and $old.downloadFolder){$cfg.downloadFolder=$old.downloadFolder}
    elseif($old){$cfg.downloadFolder=Join-Path $HOME "Downloads\LocalStream"}
    else{$cfg.downloadFolder=Join-Path $HOME "Downloads\Video Extract Helper"}
    New-Item -ItemType Directory -Path $Dest -Force | Out-Null
    foreach($file in @('localstream_host.py','uninstall-windows.ps1')){Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $Dest -Force}
    $HostScript=Join-Path $Dest 'localstream_host.py'
    $Launcher=Join-Path $Dest 'launch.bat'
    $ManifestPath=Join-Path $Dest 'localstream.companion.json'
    [IO.File]::WriteAllText((Join-Path $Dest 'config.json'),($cfg | ConvertTo-Json),$Utf8)
    $lines=@('@echo off','setlocal DisableDelayedExpansion','chcp 65001 >nul',('"{0}" -I -u "{1}"' -f $py,$HostScript))
    [IO.File]::WriteAllText($Launcher,(($lines -join $NL)+$NL),$Utf8)
    $Manifest=@{name='localstream.companion';description='Video Extract Helper optional companion';path=$Launcher;type='stdio';allowed_extensions=@('localstream@local-only.invalid')}
    [IO.File]::WriteAllText($ManifestPath,($Manifest | ConvertTo-Json),$Utf8)
    # Test the real host before registration.
    $probeScript=@'
import json,struct,subprocess,sys
p=subprocess.Popen([sys.executable,"-I","-u",sys.argv[1]], stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
msg=b'{"op":"ping"}'
out,err=p.communicate(struct.pack("=I",len(msg))+msg,timeout=20)
assert p.returncode==0 and len(out)>=4
n=struct.unpack("=I",out[:4])[0]
r=json.loads(out[4:4+n])
assert r.get("type")=="pong" and r.get("version")=="0.2.0" and r.get("ffmpeg") and r.get("ffprobe")
'@
    $probePath=Join-Path $Dest ('setup-test-'+[Guid]::NewGuid().ToString('N')+'.py')
    try{
        [IO.File]::WriteAllText($probePath,$probeScript,$Utf8)
        & $py -I $probePath $HostScript
        if($LASTEXITCODE -ne 0){throw 'Companion self-test failed. No new registration was written.'}
    }finally{Remove-Item -LiteralPath $probePath -Force -ErrorAction SilentlyContinue}
    New-Item -Path $Key -Force | Out-Null
    Set-Item -LiteralPath $Key -Value $ManifestPath
    $uninstall=Join-Path $Dest 'uninstall-windows.ps1'
    $psExe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    New-Item -Path $UninstallKey -Force | Out-Null
    $properties=@{DisplayName='Video Extract Helper Companion';DisplayVersion='0.3.0';Publisher='Video Extract Helper';InstallLocation=$Dest;URLInfoAbout=$Repo;UninstallString=('"{0}" -NoProfile -ExecutionPolicy Bypass -File "{1}"' -f $psExe,$uninstall)}
    foreach($prop in $properties.Keys){New-ItemProperty -Path $UninstallKey -Name $prop -Value $properties[$prop] -PropertyType String -Force | Out-Null}
    foreach($prop in @('NoModify','NoRepair')){New-ItemProperty -Path $UninstallKey -Name $prop -Value 1 -PropertyType DWord -Force | Out-Null}
    Write-Host "Installed to $Dest"
    if(!$FromSetup){[void](Message 'Installation complete. Open the Firefox sidebar and click Check again. Uninstall anytime from Apps & features.')}
    exit 0
}catch{
    Write-Host ('Setup failed: '+$_.Exception.Message) -ForegroundColor Red
    [void](Message $_.Exception.Message 'OK' 'Error')
    exit 1
}
