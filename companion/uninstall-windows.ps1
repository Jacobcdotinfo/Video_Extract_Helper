$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$Dest=Join-Path $env:LOCALAPPDATA 'Programs\Video Extract Helper Companion'
$Key='HKCU:\Software\Mozilla\NativeMessagingHosts\localstream.companion'
$UninstallKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoExtractHelperCompanion'
if([System.Windows.Forms.MessageBox]::Show('Remove the optional companion? Downloaded media, Python and FFmpeg will be left in place.','Uninstall Video Extract Helper Companion','YesNo','Question') -ne 'Yes'){exit 0}
try{
    if(Test-Path $Key){
        $registered=(Get-Item -LiteralPath $Key).GetValue('')
        if($registered -eq (Join-Path $Dest 'localstream.companion.json')){Remove-Item -LiteralPath $Key}
    }
    foreach($file in @('config.json','launch.bat','localstream.companion.json','localstream_host.py','uninstall-windows.ps1')){
        $target=Join-Path $Dest $file
        if(Test-Path -LiteralPath $target -PathType Leaf){Remove-Item -LiteralPath $target -Force}
    }
    if(Test-Path $UninstallKey){Remove-Item -LiteralPath $UninstallKey}
    if((Test-Path $Dest) -and !(Get-ChildItem -LiteralPath $Dest -Force)){Remove-Item -LiteralPath $Dest}
    [void][System.Windows.Forms.MessageBox]::Show('Companion removed. Your downloaded files are unchanged.','Uninstall complete')
}catch{[void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'Uninstall failed');exit 1}
