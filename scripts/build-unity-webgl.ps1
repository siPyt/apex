param(
    # Unity Editor version used to build the unity-project. Override with -UnityVersion if needed.
    [string]$UnityVersion = "6000.6.11f1"
)

$ErrorActionPreference = "Stop"

$UnityExe = "C:\Program Files\Unity\Hub\Editor\$UnityVersion\Editor\Unity.exe"
$ProjectPath = (Resolve-Path (Join-Path $PSScriptRoot "..\unity-project")).Path
$LogDir = Join-Path $PSScriptRoot "..\.project"
New-Item -ItemType Directory -Force $LogDir | Out-Null
$LogFile = Join-Path (Resolve-Path $LogDir).Path "unity-webgl-build.log"

if (-not (Test-Path $UnityExe)) {
    Write-Error "Unity $UnityVersion was not found at $UnityExe. Install it via Unity Hub (with WebGL Build Support) or pass -UnityVersion <installed version>."
}

$WebGLModule = "C:\Program Files\Unity\Hub\Editor\$UnityVersion\Editor\Data\PlaybackEngines\WebGLSupport"
if (-not (Test-Path $WebGLModule)) {
    Write-Error "WebGL Build Support is not installed for Unity $UnityVersion. Add it in Unity Hub > Installs > Add modules."
}

Write-Host "Building APEX (Unity $UnityVersion) for WebGL into public/unity-build..." -ForegroundColor Cyan
Write-Host "(Requires being signed into Unity Hub with an active Personal/Pro license.)" -ForegroundColor Yellow

$process = Start-Process -FilePath $UnityExe -Wait -PassThru -NoNewWindow -ArgumentList @(
    "-batchmode",
    "-quit",
    "-projectPath", "`"$ProjectPath`"",
    "-buildTarget", "WebGL",
    "-executeMethod", "ApexSovereign.EditorTools.WebGLBuildPipeline.BuildWebGLForIonic",
    "-logFile", "`"$LogFile`""
)

if ($process.ExitCode -ne 0) {
    if ((Test-Path $LogFile) -and (Select-String -Path $LogFile -Pattern "No valid Unity Editor license|Access token is unavailable" -Quiet)) {
        Write-Warning "Unity has no license on this machine. Open Unity Hub, sign in, add a Personal license (Preferences > Licenses), then rerun 'npm run build:unity'."
    }
    else {
        Write-Warning "Unity exited with code $($process.ExitCode). See $LogFile for details."
    }
    exit $process.ExitCode
}

Write-Host "Unity WebGL build succeeded. 'npm run dev' now runs the Unity version; 'npm run cap:sync' packages it for Android/iOS." -ForegroundColor Green
