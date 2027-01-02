param(
  [string]$Output = ""
)

$ErrorActionPreference = 'Stop'
$androidDir = $PSScriptRoot
$workspaceRoot = Split-Path $androidDir -Parent
$pkgRoot = Join-Path $workspaceRoot 'miniapps\miniapp-8cd41f96-3c8d-4c23-b85e-8d2ae2e251f3'
if (-not (Test-Path -LiteralPath (Join-Path $pkgRoot 'miniapp\client'))) {
  # In the public GitHub repository the desktop package lives under desktop/.
  $pkgRoot = Join-Path $workspaceRoot 'desktop'
}
$clientDir = Join-Path $pkgRoot 'miniapp\client'
$buildDir = Join-Path $androidDir 'build'
$distDir = Join-Path $androidDir 'dist'
if (-not $Output) { $Output = Join-Path $distDir 'MarkText-Android.apk' }

if (-not (Test-Path -LiteralPath $clientDir)) { throw "Client directory missing: $clientDir (run this script from the workspace that contains the Mini App package)." }

$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path -LiteralPath $sdk)) { throw "Android SDK not found: $sdk" }

$jdk = $env:JAVA_HOME
if (-not $jdk -or -not (Test-Path -LiteralPath (Join-Path $jdk 'bin\javac.exe'))) {
  $candidate = 'C:\Program Files\Android\Android Studio\jbr'
  if (Test-Path -LiteralPath (Join-Path $candidate 'bin\javac.exe')) { $jdk = $candidate }
  else { throw 'JDK not found. Set JAVA_HOME to a JDK 17 or newer.' }
}
$env:JAVA_HOME = $jdk
$env:Path = (Join-Path $jdk 'bin') + ';' + (Join-Path $sdk 'platform-tools') + ';' + $env:Path

$javac = Join-Path $jdk 'bin\javac.exe'
$keytool = Join-Path $jdk 'bin\keytool.exe'
$platformJar = Join-Path $sdk 'platforms\android-36.1\android.jar'
if (-not (Test-Path -LiteralPath $platformJar)) {
  $platformDir = Get-ChildItem (Join-Path $sdk 'platforms') -Directory | Sort-Object Name -Descending | Select-Object -First 1
  if (-not $platformDir) { throw 'No Android platform found in the SDK.' }
  $platformJar = Join-Path $platformDir.FullName 'android.jar'
}

$preferredBuildTools = Join-Path $sdk 'build-tools\36.1.0'
if (Test-Path -LiteralPath (Join-Path $preferredBuildTools 'aapt2.exe')) {
  $buildToolsDir = $preferredBuildTools
} else {
  $bt = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
  if (-not $bt) { throw 'No Android build-tools found in the SDK.' }
  $buildToolsDir = $bt.FullName
}
$aapt2 = Join-Path $buildToolsDir 'aapt2.exe'
$d8 = Join-Path $buildToolsDir 'd8.bat'
$zipalign = Join-Path $buildToolsDir 'zipalign.exe'
$apksigner = Join-Path $buildToolsDir 'apksigner.bat'
foreach ($tool in @($aapt2, $d8, $zipalign, $apksigner, $javac, $keytool)) {
  if (-not (Test-Path -LiteralPath $tool)) { throw "Required tool missing: $tool" }
}

$iconPng = Join-Path $androidDir 'res\drawable\ic_launcher.png'
$iconB64 = Join-Path $androidDir 'res\drawable\ic_launcher.png.b64'
if (-not (Test-Path -LiteralPath $iconPng) -and (Test-Path -LiteralPath $iconB64)) {
  $b64Text = (Get-Content -LiteralPath $iconB64 -Raw).Trim()
  [System.IO.File]::WriteAllBytes($iconPng, [System.Convert]::FromBase64String($b64Text))
}

if (Test-Path -LiteralPath $buildDir) { Remove-Item -LiteralPath $buildDir -Recurse -Force }
foreach ($dir in @($buildDir, (Join-Path $buildDir 'assets\www'), (Join-Path $buildDir 'gen'), (Join-Path $buildDir 'classes'), (Join-Path $buildDir 'dex'), $distDir)) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

Write-Host '[1/7] Copying shared client assets...'
Copy-Item -Path (Join-Path $clientDir '*') -Destination (Join-Path $buildDir 'assets\www') -Recurse -Force

Write-Host '[2/7] Compiling Android resources...'
$resZip = Join-Path $buildDir 'resources.zip'
& $aapt2 compile --dir (Join-Path $androidDir 'res') -o $resZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed ($LASTEXITCODE)" }

Write-Host '[3/7] Linking manifest and resources...'
$baseApk = Join-Path $buildDir 'base.apk'
& $aapt2 link `
  -o $baseApk `
  -I $platformJar `
  --manifest (Join-Path $androidDir 'AndroidManifest.xml') `
  -R $resZip `
  --java (Join-Path $buildDir 'gen') `
  --min-sdk-version 26 `
  --target-sdk-version 34 `
  --version-code 5 `
  --version-name 1.2.2 `
  --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed ($LASTEXITCODE)" }

$rJava = Join-Path $buildDir 'gen\cn\mcode\marktext\R.java'
if (-not (Test-Path -LiteralPath $rJava)) { throw "R.java was not generated at $rJava" }

Write-Host '[4/7] Compiling Java sources...'
$sources = @($rJava) + @(Get-ChildItem (Join-Path $androidDir 'src') -Recurse -Filter '*.java' | ForEach-Object { $_.FullName })
& $javac --release 8 -encoding UTF-8 -classpath $platformJar -d (Join-Path $buildDir 'classes') @sources
if ($LASTEXITCODE -ne 0) { throw "javac failed ($LASTEXITCODE)" }

Write-Host '[5/7] Dexing with d8...'
$classFiles = @(Get-ChildItem (Join-Path $buildDir 'classes') -Recurse -Filter '*.class' | ForEach-Object { $_.FullName })
if ($classFiles.Count -eq 0) { throw 'No compiled class files found.' }
$dexDir = Join-Path $buildDir 'dex'
& $d8 --min-api 26 --lib $platformJar --output $dexDir @classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed ($LASTEXITCODE)" }
$dexFile = Join-Path $dexDir 'classes.dex'
if (-not (Test-Path -LiteralPath $dexFile)) { throw 'classes.dex was not produced.' }

Write-Host '[6/7] Packaging web assets + classes.dex and aligning...'
$unsignedApk = Join-Path $buildDir 'unsigned.apk'
Copy-Item -LiteralPath $baseApk -Destination $unsignedApk -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($unsignedApk, 'Update')
try {
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dexFile, 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  # Add web assets with forward-slash ZIP entry names (aapt2 on Windows can emit backslashes).
  $assetsRoot = Join-Path $buildDir 'assets'
  Get-ChildItem -LiteralPath $assetsRoot -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($assetsRoot.Length).TrimStart('\', '/') -replace '\\', '/'
    $entryName = 'assets/' + $rel
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}
$alignedApk = Join-Path $buildDir 'aligned.apk'
& $zipalign -f -p 4 $unsignedApk $alignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed ($LASTEXITCODE)" }

Write-Host '[7/7] Signing APK...'
$keystore = Join-Path $androidDir 'marktext-debug.keystore'
if (-not (Test-Path -LiteralPath $keystore)) {
  & $keytool -genkeypair -keystore $keystore -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=MarkText Replica, OU=MCode, O=Local, L=Local, S=Local, C=CN'
  if ($LASTEXITCODE -ne 0) { throw "keytool failed ($LASTEXITCODE)" }
}
if (Test-Path -LiteralPath $Output) { Remove-Item -LiteralPath $Output -Force }
& $apksigner sign --ks $keystore --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out $Output $alignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed ($LASTEXITCODE)" }
& $apksigner verify --verbose --print-certs $Output
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed ($LASTEXITCODE)" }

$apk = Get-Item -LiteralPath $Output
$hash = (Get-FileHash -LiteralPath $Output -Algorithm SHA256).Hash
Write-Host ''
Write-Host "APK:    $($apk.FullName)"
Write-Host "Size:   $([math]::Round($apk.Length / 1KB, 1)) KB"
Write-Host "SHA256: $hash"
