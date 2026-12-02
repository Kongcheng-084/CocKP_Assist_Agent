# 本地优先客户端 0.16.0

默认入口 `desktop/main.mjs` 启动本地优先客户端。Electron 从安装包读取 UI，通过 OpenSSH 隧道同步云端接口。

本机工作数据：`%APPDATA%\KeeperPrepClient` 的 IndexedDB（项目、页校对、图片、PDF、持久同步队列）和 local-files（校验过的不可变文件）。它们是工作资料，不是可随意清除的临时缓存。

修改先提交本机事务，随后合并同项目变化并后台上传。图片与 PDF 以摘要作为标识，只保存新内容；移动地图块只同步项目 JSON。未上传内容跨客户端重启保留；同步期间继续编辑的版本不会被旧请求的回执清除。版本冲突阻止覆盖，页面校对也单独检查版本。

首次读取项目时从云端建立工作副本，后台准备其余项目。原 KeeperPrepDesk 中摘要相同的 PDF 与底图会直接复用，不回滚旧地图或事实。已有图片的重复请求合并，地图重绘不会重复下载。

云端沿用 JSON、PDF、图片与任务文件存储。浏览器查看最新已同步的云端副本。API 密钥与 AI 提取继续放在云端，PDF 解析及 OCR 在当前设备执行。未下载资料、云端历史和完整云端备份需要联网。

`desktop/cloud-profile.json` 保存服务器地址、端口和公开实例标识；`desktop/cloud-known_hosts` 保存公开主机密钥。私钥留在当前用户的 `.ssh/id_ed25519`，不打包。远程窗口不提供 Node 或本地 IPC 权限。

从 GitHub 检出后，请在本机创建上述两个配置文件后再构建或运行云端客户端。`desktop/cloud-profile.json` 的字段如下，实例标识取自你自己的备团台服务器 `healthz` 接口。将通过可信渠道核验的 SSH 主机公钥记录写入 `desktop/cloud-known_hosts`，采用 OpenSSH `known_hosts` 格式。

```json
{
  "host": "keeper.example.com",
  "user": "keeper",
  "sshPort": 22,
  "localPort": 4176,
  "remotePort": 4176,
  "instanceId": "replace-with-your-server-instance-id"
}
```

原 `%APPDATA%\KeeperPrepDesk` 不修改。维护旧离线版本可显式使用 `--local-mode`；默认入口使用自动同步的本地工作副本。

服务端 `.server-instance.json` 是持久实例标识，备份与迁移时一并保留。`/healthz` 只公开健康状态、模式和实例标识。已有隧道匹配实例后复用；客户端只结束自己创建的 SSH 进程。

构建：`node scripts/build-cloud.cjs`，检查包：`node scripts/verify-release.cjs`，压缩包：`scripts/package-cloud.ps1`。

定向检查：`node --test tests/cloud-connection.test.mjs tests/local-content.test.mjs tests/server.test.mjs` 与 `node scripts/run-cloud-client-test.cjs`。覆盖离线重开、底图只下载一次、断线补传、上传期间继续修改、离线新项目、冲突保护；不产生付费 AI 调用。
