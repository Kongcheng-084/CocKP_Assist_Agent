$ErrorActionPreference = 'Stop'
$mobile = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$appRoot = Split-Path -Parent $mobile
$build = Join-Path $mobile '.runtime/build'
$tools = Join-Path $mobile '.runtime/sdk/android-16'
$platform = Join-Path $mobile '.runtime/sdk/android-36/android.jar'
$java = 'C:\Program Files\Java\jdk-25.0.3\bin'
$classes = Join-Path $build 'classes'
$dex = Join-Path $build 'dex'
$output = Join-Path $appRoot '../output/mobile'
New-Item -ItemType Directory -Path $build,$classes,$dex,$output -Force | Out-Null
function Invoke-BuildTool($exe,$toolArgs) {
    & $exe @toolArgs
    if ($LASTEXITCODE -ne 0) { throw "Build tool failed with exit code $LASTEXITCODE" }
}
Push-Location $appRoot
try {
    Invoke-BuildTool 'node' @('mobile/scripts/prepare.mjs')
    Invoke-BuildTool (Join-Path $tools 'aapt2.exe') @('compile','--dir',(Join-Path $mobile 'android/res'),'-o',(Join-Path $build 'resources.zip'))
    $apk = Join-Path $build 'unsigned.apk'
    Invoke-BuildTool (Join-Path $tools 'aapt2.exe') @('link','-o',$apk,'-I',$platform,'--manifest',(Join-Path $mobile 'android/AndroidManifest.xml'),'-A',(Join-Path $build 'assets'),'--no-auto-version',(Join-Path $build 'resources.zip'))
    Invoke-BuildTool (Join-Path $java 'javac.exe') @('--release','8','-encoding','UTF-8','-classpath',$platform,'-d',$classes,(Join-Path $mobile 'android/src/local/keeperprep/mobile/MainActivity.java'))
    $jar = Join-Path $build 'classes.jar'
    Invoke-BuildTool (Join-Path $java 'jar.exe') @('cf',$jar,'-C',$classes,'.')
    Invoke-BuildTool (Join-Path $java 'java.exe') @('-cp',(Join-Path $tools 'lib/d8.jar'),'com.android.tools.r8.D8','--release','--min-api','29','--lib',$platform,'--output',$dex,$jar)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::Open($apk,[IO.Compression.ZipArchiveMode]::Update)
    try {
        # Windows SDK asset paths must use APK-standard forward slashes.
        foreach ($entry in @($archive.Entries)) {
            if (!$entry.FullName.Contains('\')) { continue }
            $normalized = $archive.CreateEntry($entry.FullName.Replace('\','/'),[IO.Compression.CompressionLevel]::Optimal)
            $source = $entry.Open()
            $target = $normalized.Open()
            try { $source.CopyTo($target) } finally { $source.Dispose(); $target.Dispose() }
            $entry.Delete()
        }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $dex 'classes.dex'),'classes.dex',[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    } finally { $archive.Dispose() }
    $aligned = Join-Path $build 'aligned.apk'
    Invoke-BuildTool (Join-Path $tools 'zipalign.exe') @('-f','-p','4',$apk,$aligned)
    $keystore = Join-Path $mobile '.runtime/offline-signing.p12'
    $passFile = Join-Path $mobile '.runtime/signing-password.txt'
    if (!(Test-Path -LiteralPath $keystore)) {
        $random = New-Object byte[] 32
        [Security.Cryptography.RandomNumberGenerator]::Fill($random)
        [IO.File]::WriteAllText($passFile,[Convert]::ToBase64String($random),[Text.UTF8Encoding]::new($false))
        Invoke-BuildTool (Join-Path $java 'keytool.exe') @('-genkeypair','-keystore',$keystore,'-storetype','PKCS12','-storepass:file',$passFile,'-keypass:file',$passFile,'-alias','keeper-offline','-keyalg','RSA','-keysize','3072','-validity','3650','-dname','CN=Keeper Prep Offline, O=Personal, C=CN')
    }
    $signed = Join-Path $build 'keeper-lightless-offline.apk'
    Invoke-BuildTool (Join-Path $java 'java.exe') @('-jar',(Join-Path $tools 'lib/apksigner.jar'),'sign','--ks',$keystore,'--ks-key-alias','keeper-offline','--ks-pass',"file:$passFile",'--out',$signed,$aligned)
    Invoke-BuildTool (Join-Path $java 'java.exe') @('-jar',(Join-Path $tools 'lib/apksigner.jar'),'verify','--verbose',$signed)
    Invoke-BuildTool (Join-Path $tools 'aapt.exe') @('dump','badging',$signed)
    [IO.Compression.ZipFile]::ExtractToDirectory($signed,(Join-Path $build 'verified-apk'),$true)
    $delivery = Join-Path $output '无光灯塔-KP离线查阅版-0.16.3-Android.apk'
    Copy-Item -LiteralPath $signed -Destination $delivery -Force
    [pscustomobject]@{APK=$delivery;Bytes=(Get-Item -LiteralPath $delivery).Length;SHA256=(Get-FileHash -LiteralPath $delivery -Algorithm SHA256).Hash}|ConvertTo-Json -Compress
} finally { Pop-Location }
