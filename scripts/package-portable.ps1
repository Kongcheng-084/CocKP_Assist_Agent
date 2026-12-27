$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$projectRoot = Split-Path -Parent $PSScriptRoot
$releaseRoot = Join-Path $projectRoot 'release'
$releaseVersion = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version
$sourceRoot = (Resolve-Path -LiteralPath (Join-Path $releaseRoot ($releaseVersion + '/win-unpacked'))).Path
$zipPath = Join-Path $releaseRoot ('KP备团台-' + $releaseVersion + '-Windows-x64.zip')
if (Test-Path -LiteralPath $zipPath) { throw '发布包已存在，避免覆盖。' }
$guide = @'
KP 备团台 @version@ · Windows 10/11 x64 免安装版

1. 完整解压压缩包，再打开文件夹内的 KP备团台.exe。
   请保留同一目录内的所有文件，不要单独移动 EXE。
2. 应用设置 → AI 服务商选择 DeepSeek。
3. 在软件内填写自己的 DeepSeek API Key，点击“安全保存 DeepSeek 密钥”。
4. 默认模型 deepseek-flash；也可选择 deepseek-v4-pro。
5. 点击“保存并测试”，导入 PDF 并提取文字，随后点击“AI 提取”。
   连接测试检查认证和模型可用性；实际提取还需要服务商账户有可用余额。

OpenAI 和 DeepSeek 的密钥、模型分别保存，可随时切换。
密钥加密保存在当前 Windows 用户下，不包含在发布包或项目备份里。
确认开始后台提取后，会按计划向选定服务商发送原文和背景索引，包含多个付费请求。
离线 PDF 扫描、OCR、资料整理仍可使用。

事实墙
每次提取单独保存。后台处理结束后，合格卡片会自动加入本次记录。
点任务里的「打开事实墙」查看，也可从「当前记录」切换。
编辑时按 Ctrl+S 保存并继续输入，按 Esc 关闭。点击保存按钮会保存并关闭。
地图的带团预览供 KP 查看，给玩家发图时请先检查是否含有剧透。
'@
$guide = $guide.Replace('@version@',$releaseVersion)
$guidePath = Join-Path $releaseRoot ('使用说明-' + $releaseVersion + '.txt')
[System.IO.File]::WriteAllText($guidePath, $guide, [System.Text.UTF8Encoding]::new($true))
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in Get-ChildItem -LiteralPath $sourceRoot -Recurse -File -Force) {
    $relative = $file.FullName.Substring($sourceRoot.Length + 1).Replace('\', '/')
    if ($relative.StartsWith('.vs/') -or $relative -eq 'resources/default_app.asar') { continue }
    if ($relative -match '(^|/)(\.env[^/]*|openai-key\.dat|deepseek-key\.dat|original\.pdf|test-user|\.runtime)(/|$)') {
      throw '发现不应打包的本地资料。'
    }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, ('KP备团台/' + $relative), [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $guidePath, 'KP备团台/使用说明.txt', [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
} finally { $zip.Dispose() }
$verifyZip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
try {
  $names = @($verifyZip.Entries | ForEach-Object { $_.FullName })
  foreach ($required in @('KP备团台/KP备团台.exe', 'KP备团台/resources/app.asar', 'KP备团台/使用说明.txt')) {
    if ($names -notcontains $required) { throw "发布包缺少文件：$required" }
  }
  if ($names | Where-Object { $_ -match '(^|/)(\.vs|\.env[^/]*|openai-key\.dat|deepseek-key\.dat|original\.pdf|test-user|\.runtime)(/|$)' }) { throw '发布包包含私人或开发文件。' }
  [pscustomobject]@{ File=$zipPath; Entries=$names.Count; SizeMB=[math]::Round((Get-Item -LiteralPath $zipPath).Length/1MB, 1); Verified=$true } | ConvertTo-Json -Compress
} finally { $verifyZip.Dispose() }
