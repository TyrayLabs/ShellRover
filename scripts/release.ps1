<#
Publishes a version of ShellRover: tests, packages, signs the update manifest and creates the GitHub release.

Before running it: set "version" (and raise "build") in nsh.json, write release-notes/<version>.md, commit and push main.

    powershell -ExecutionPolicy Bypass -File scripts/release.ps1            # asks before publishing
    powershell -ExecutionPolicy Bypass -File scripts/release.ps1 -DryRun    # everything but publishing

The signing key stays out of the repository: ~\.shellrover-keys\update.secret, or -Key.
#>
param(
    [string]$Key = (Join-Path $HOME '.shellrover-keys\update.secret'),
    [switch]$DryRun,
    # Publishes without asking.
    [switch]$Yes
)
$ErrorActionPreference = 'Stop'
$repo = 'TyrayLabs/ShellRover'
Set-Location (Split-Path $PSScriptRoot)
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Fail($message) { Write-Host "停止：$message" -ForegroundColor Red; exit 1 }
function Step($message) { Write-Host "`n== $message" -ForegroundColor Cyan }
# Runs a program; its exit code decides, not what it writes to stderr.
function Run($what, [scriptblock]$command) {
    $ErrorActionPreference = 'Continue'
    & $command
    if ($LASTEXITCODE -ne 0) { Fail "$what 失败（退出码 $LASTEXITCODE）" }
}

$app = Get-Content nsh.json -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $app.version
$tag = "v$version"
$notes = "release-notes/$version.md"

Step "检查 $tag"
if (-not (Test-Path $notes)) { Fail "缺少更新说明 $notes" }
if (-not (Test-Path $Key)) { Fail "找不到签名私钥 $Key" }
$public = [IO.Path]::ChangeExtension($Key, '.pub')
if ((Test-Path $public) -and (Get-Content $public -Raw).Trim() -ne $app.updater.publicKey) { Fail '私钥和 nsh.json 里的公钥不是一对' }
if (-not $DryRun) {
    if (git status --porcelain) { Fail '有没提交的改动' }
    if ((git branch --show-current) -ne 'main') { Fail '当前不在 main 分支' }
    Run 'git fetch' { git fetch --quiet --tags origin }
    if ((git rev-parse HEAD) -ne (git rev-parse origin/main)) { Fail '本地 main 和 GitHub 上的不一致，请先推送或拉取' }
    if (git tag --list $tag) { Fail "标签 $tag 已经存在，请先改 nsh.json 里的版本号" }
}
$commit = git rev-parse HEAD

Step '运行测试'
Run '测试' { nsh test }

Step '打包'
Run '打包' { nsh package --target windows }

Step '生成签名的更新清单'
$out = '.nsh/release'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory $out | Out-Null
$zip = "ShellRover-$version-windows-x86_64.zip"
$setup = "ShellRover-$version-windows-x64-setup.exe"
Copy-Item ".nsh/out/$zip" $out
Copy-Item '.nsh/out/ShellRover-setup.exe' "$out/$setup"
Run '生成更新清单' { nsh update-manifest "$out/$zip" --notes $notes --key $Key --base-url "https://github.com/$repo/releases/download/$tag" --out $out }
foreach ($file in 'latest.json', 'latest.json.sig') { if (-not (Test-Path "$out/$file")) { Fail "没有生成 $file" } }

$hashes = foreach ($file in $setup, $zip) { "$((Get-FileHash "$out/$file").Hash.ToLower())  $file" }
$body = @"
$((Get-Content $notes -Raw -Encoding UTF8).Trim())

## 下载

| 文件 | 说明 |
| :-- | :-- |
| ``$setup`` | 安装版，只为当前用户安装，不需要管理员权限 |
| ``$zip`` | 免安装版，解压后运行 ``ShellRover.exe`` |

需要 64 位的 Windows 10 1809 或更高版本。程序没有代码签名，第一次运行时 Windows 可能会弹出 SmartScreen 提示。

``latest.json`` 和 ``latest.json.sig`` 供应用在线更新使用，不用下载。

## SHA-256

``````text
$($hashes -join "`n")
``````
"@
$bodyFile = Join-Path (Resolve-Path $out) 'body.md'
[IO.File]::WriteAllText($bodyFile, $body, (New-Object Text.UTF8Encoding $false))
Get-ChildItem $out | Format-Table Name, Length

if ($DryRun) { Write-Host "演练完成，没有发布。文件在 $out" -ForegroundColor Green; exit 0 }
if (-not $Yes -and (Read-Host "发布 $tag 到 $repo？输入 y 继续") -ne 'y') { Write-Host '没有发布。'; exit 0 }

Step "发布 $tag"
# All files at once: the release becomes the latest with its manifest in place.
Run '发布' { gh release create $tag -R $repo --target $commit --title "ShellRover $version" --notes-file $bodyFile "$out/$setup" "$out/$zip" "$out/latest.json" "$out/latest.json.sig" }
