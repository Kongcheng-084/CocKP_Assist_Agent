$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$projectRoot = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version
$releaseRoot = Join-Path $projectRoot ('release\'+$version)
$sourceRoot = (Resolve-Path -LiteralPath (Join-Path $releaseRoot 'win-unpacked')).Path
$zipPath = Join-Path $projectRoot ('release\KP备团台-'+$version+'-本地优先版-Windows-x64.zip')
if (Test-Path -LiteralPath $zipPath) { throw '发布包已存在，避免覆盖。' }
$guide = @'
KP 备团台 @version@ · 本地优先、后台同步

各面墙统一通过「自定义事实」建卡。在描述墙会预选「描述」。选择「描述」后可以手写正文，也可以填写场景概述、选择「AI 扩写」，采用草稿后保存。卡片重叠时，叠放高度越大越靠上，同高度时后加的在上。
地图卡片默认跟随原卡高度。在地图右侧「叠放高度」中可单独指定，清空后恢复跟随。

完整解压后打开 KP备团台.exe，保留同目录的其他文件。
已经可以直接连接服务器的电脑，双击 KP备团台.exe 即可。
使用过换机连接包的电脑，把连接包的三个文件放到新版 EXE 的同一文件夹，再双击「打开备团台.cmd」。
首次使用输入原服务器工作台的登录密码，登录状态会在本机保留。
登录后，可在「应用设置 → 修改登录密码」中更改密码。
「模组书库 → 本机备份」可离线打包已缓存的项目、PDF、校对记录和地图底图。可从书库或登录页恢复为新项目。
采用云端版本会一起更新校对页。采用前的本机版本可在「本机历史」中恢复为副本。
本次已为当前电脑配置服务器及 SSH 主机校验；私钥不在发布包内。
换电脑需要另行配置 SSH 访问权限，复制程序包本身不授予服务器访问权限。

项目、事实墙、地图和描述先保存到本机，变化在后台同步到服务器。
已保存本机与云端同步状态分别显示，点击同步状态可立即同步、下载草稿或处理冲突。
地图底图和 PDF 持久保存本机，重复打开不下载；首次读取本机没有的内容需要联网。
同一内容会复用旧本地目录的 PDF 和地图图片，先核对内容摘要，避免读到错误文件。
旧 %APPDATA%\KeeperPrepDesk 资料保留不变。
新的本机工作数据在 %APPDATA%\KeeperPrepClient 内的 IndexedDB 与 local-files，包含完整项目及待上传队列，请勿当作临时缓存清除。
断网可以继续使用已准备好的项目。待同步内容会跨重启保留，恢复网络后继续上传。
关闭客户端会先保存本机；尚未上传完的变化在下次打开时补传。
云端保留最新已同步的副本，网页版读取这份资料。离线修改尚未上传时，网页会暂时显示旧版本。
云端和本机都有修改时会阻止覆盖；请先下载本机草稿，再选择需要的版本。

关闭客户端不停止服务器已经启动的提取任务。
PDF 解析与 OCR 在当前设备执行；导入尚未完成时请保持客户端打开。
开始云端 AI 提取前需要完成相关资料同步。服务器重启会保留提取进度，由你手动继续尚未完成任务。
API Key 在应用设置中填写，加密保存在服务器。
客户端自身不会自动调用 AI；提取和描述扩写仍由你主动发起。

若连接中断，客户端会尝试恢复连接。按 Alt 显示菜单，可重新连接或查看连接日志。
连接地址被占用或服务器身份不符时会停止云端访问，本机已保存资料仍可使用。
升级时先关闭旧版，再将新版完整解压到一个文件夹。0.16 系列可直接读取原来的本机工作资料。
'@
$guidePath = Join-Path $sourceRoot '使用说明.txt'
[IO.File]::WriteAllText($guidePath,$guide.Replace('@version@',$version),[Text.UTF8Encoding]::new($true))
$zip = [IO.Compression.ZipFile]::Open($zipPath,[IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in Get-ChildItem -LiteralPath $sourceRoot -Recurse -File -Force) {
        $relative = $file.FullName.Substring($sourceRoot.Length+1).Replace('\','/')
        if ($relative.StartsWith('.vs/') -or $relative -eq 'resources/default_app.asar') { continue }
        if ($relative -match '(^|/)(\.vs|\.env[^/]*|id_ed25519|openai-key\.dat|deepseek-key\.dat|original\.pdf|\.runtime)(/|$)') { throw '发布包包含私人或开发文件。' }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,('KP备团台/'+$relative),[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally { $zip.Dispose() }
[pscustomobject]@{Package=$zipPath;SizeMB=[math]::Round((Get-Item -LiteralPath $zipPath).Length/1MB,1);SHA256=(Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash} | ConvertTo-Json -Compress
