param(
    # Unity Editor version used to build the unity-project. Override with -UnityVersion if needed.
    [string]$UnityVersion = "6000.6.11f1"
)

$ErrorActionPreference = "Stop"

$UnityExe = "C:\Program Files\Unity\Hub\Editor\$UnityVersion\Editor\Unity.exe"
$ProjectPath = Join-Path $PSScriptRoot "..\unity-project"
$LogFile = Join-Path $PSScriptRoot "..\.project\unity-webgl-build.log"

if (-not (Test-Path $UnityExe)) {
    Write-Error "Unity $UnityVersion was not found at $UnityExe. Install it via Unity Hub (with WebGL Build Support) or pass -UnityVersion <installed version>."
}

Write-Host "Starting Unity $UnityVersion WebGL build into public/unity-build..." -ForegroundColor Cyan
Write-Host "(Note: Ensure you are signed into Unity Hub with an active Personal/Pro license token)" -ForegroundColor Yellow

& $UnityExe `
    -batchmode `
    -quit `
    -projectPath $ProjectPath `
    -executeMethod ApexSovereign.EditorTools.WebGLBuildPipeline.BuildWebGLForIonic `
    -logFile $LogFile

if ($LASTEXITCODE -ne 0) {
    Write-Warning "Unity exited with code $LASTEXITCODE. Check $LogFile (if license token expired, sign in via Unity Hub first)."
    exit $LASTEXITCODE
}

Write-Host "Unity WebGL build succeeded! Run 'npm run dev' or 'npm run cap:sync' to package." -ForegroundColor Green
