# KP 备团台 0.14 · 自托管服务器版

电脑和手机使用同一个网址访问自己的工作台。第一版是单人私有应用：一个登录密码，一套模组资料；没有公开注册，也没有玩家访客权限。

## 已实现

- Linux / Windows / macOS 上使用 Node.js 24 运行网页服务器，无需 Electron 或显卡。服务器代码只使用 Node 内置模块及仓库已有代码，不需要安装生产依赖。
- 个人密码登录、HttpOnly 会话、请求来源和 CSRF 校验、登录限速；模组、PDF、底图、任务与下载接口都需要登录。
- OpenAI / DeepSeek 沿用现有提取与扩写逻辑；API Key 在服务器使用 AES-256-GCM 加密，不回传浏览器，不进入 `.kpproj` 备份。
- 模组书库、六面墙、地图、描述扩写、后台提取、历史恢复、完整备份导入导出。
- 同一模组在不同设备上保存时检查版本，拒绝覆盖过期版本。冲突和网络失败保留浏览器本机草稿，可以下载 `.kp-draft.json` 或恢复成独立副本。
- 不同浏览器标签页分别记住当前模组；PDF 校对范围明确传递，不使用全局“当前项目”。同页校对冲突也会被拒绝。
- PDF 使用二进制上传并显示实际上传字节进度；可取消上传。保留 50 MB、200 页限制。
- 手机导航抽屉、全屏编辑窗口、适合触摸的按钮、双列纸张墙、地图底部详情、单指平移/编辑与双指缩放。地图预览查看卡片不会强制居中。

## 本机试用

需要 Node.js 24。在项目根目录运行：

Windows 用户也可以直接双击 `start-web.cmd`：首次设置密码，以后直接启动。

```sh
npm run server:setup
npm run server
```

设置时输入至少 12 个字符的登录密码，输入不会回显。随后打开 `http://localhost:4176`。

服务数据默认存放在 `server-data/`，与 Windows 桌面端的资料目录独立。本机试用只监听回环地址，不会自动暴露到公网。

设置脚本创建 `.env`，其中包含密码哈希和加密主密钥。不要上传、粘贴或公开这个文件。密钥在网页的“应用设置”中填写；桌面端 Windows 加密密钥不能直接搬到 Linux。

## Linux 部署

建议起步配置：Ubuntu 24.04 LTS、2 核、4GB 内存、40–80GB SSD。按个人使用估算，容量尚未经过生产压测。先准备：

1. 安装 Docker Engine 与 Compose 插件。
2. 将域名的 A 记录指向服务器；只有实际配置 IPv6 时才添加 AAAA。
3. 放行 TCP 80、443；SSH 仅按自己的管理需要放行。不要把应用内部 4176 端口暴露到公网。
4. 上传本项目源码，或从包含 0.14 服务器改造的版本检出源码。旧的 0.13 仓库没有本部署入口。

如果服务器已安装 Node.js 24：

```sh
node server/setup.mjs --domain=keeper.your-domain.com
docker compose up -d --build
```

只有 Docker、没有 Node.js 时，可以在项目目录运行：

```sh
docker run --rm -it --user "$(id -u):$(id -g)" -v "$PWD:/work" -w /work node:24-bookworm-slim node server/setup.mjs --domain=keeper.your-domain.com
docker compose up -d --build
```

把示例域名换成自己的域名。Caddy 为该域名申请并续期 HTTPS 证书，访问 `https://你的域名` 登录。不要使用服务器 IP 的 HTTP 地址登录公网版本。

Compose 提供两个服务：`keeper` 运行应用，`caddy` 提供 HTTPS 入口。应用使用非 root 用户和只读程序目录，资料写入独立的 `keeper_data` 卷。持久化数据不在容器镜像内。只运行一个应用实例，不要把同一个资料卷同时挂给多个写入实例。

服务器能否连接 AI 平台取决于部署地区、网络与账号资格。第一次在“应用设置”保存 API Key 后，主动点击“保存并测试”；程序不会在安装时自动发起付费提取。

## 从 Windows 迁移

1. 在原桌面软件中打开“模组书库 → 备份当前项目”，得到 `.kpproj`。
2. 在网页版中打开“模组书库 → 恢复备份”，上传该文件。
3. 检查 PDF、卡片和地图，随后在应用设置中配置所需服务商的 Key。

完整备份包含原 PDF、校对、事实、描述、地图底图和提取记录。恢复后创建新项目和新的提取组编号。未完成的提取保持暂停，由你手动继续。

`.kp-draft.json` 只用于同一服务器上的未同步修改恢复，它不包含 PDF、底图或任务文件；不能代替完整备份。浏览器恢复草稿也会创建副本，不覆盖服务器上另一设备的修改。

## 日常使用与边界

- **AI 提取：**确认启动后由服务器执行；关闭网页、退出登录和手机锁屏不停止已启动的任务。再次登录可查看结果。服务器重启时保留已完成批次，待你手动继续，不自动重发可能计费的请求。
- **PDF / OCR：**仍在浏览器执行。上传与识别期间保持页面打开；手机锁屏可能暂停识别。较大的扫描模组建议先在电脑完成识别，再用手机查看和带团。
- **描述扩写：**按一次请求返回草稿，使用当前已保存的服务商。尚未做独立的持久化扩写任务；扩写期间请保留页面，采用后保存。
- **跨设备：**重新打开或刷新可读取已保存资料；不是实时协同编辑器。发生保存冲突时先恢复/下载本机草稿，再重新载入服务器版本；不会自动合并卡片和地图。
- **网络中断：**不能把网页版视作完整离线应用。未同步项目草稿保存在本机浏览器；PDF 未上传完成和独立 PDF 页编辑失败仍需重试。清除浏览器站点数据会清除这些本机草稿。
- **访问权限：**登录者具有全部 KP 权限，能查看秘密和修改模型配置。不要将登录密码分享给玩家。需要玩家材料时使用应用中的明确批准与导出功能。
- **会话：**登录有效期为七天；服务重启后需要重新登录。
- **兼容性：**目标为现代 Chrome / Edge / Firefox / Safari。当前自动化界面检查使用 Chromium 的电脑和手机尺寸、触控模拟；真实 iOS / Android 设备仍需部署后验证。

## 更新、查看日志与密码重置

更新前导出重要项目备份，再更新源码并运行：

```sh
docker compose up -d --build
docker compose logs --tail=100 keeper
```

数据卷会保留。不要使用 `docker compose down -v`，它会删除数据卷。更新前保留旧源码包，出现问题可回退代码；重大数据格式更新前另做完整数据备份。

日常在「应用设置 → 修改登录密码」中输入当前密码、新密码和确认密码。保存后当前会话继续使用，其他设备需要重新登录。密码记录保存在数据目录内，重启后继续有效。

忘记密码时，在部署仓库中运行 `node server/setup.mjs --reset-password`，将更新后的配置应用到服务并重启。保留原加密主密钥，以便继续使用已有的 AI 密钥。

## 备份

日常通过应用下载 `.kpproj`。需要整机迁移时，另备份 `.env` 与 Docker 的 `keeper_data` 卷。`.env` 要单独加密保管，不能放入公开仓库。

可以在项目目录执行以下离线数据快照；暂停服务会暂停未完成提取：

```sh
mkdir -p server-backups
docker compose stop keeper
docker compose run --rm --no-deps --user root -v "$PWD/server-backups:/backup" keeper sh -c 'tar -czf /backup/keeper-data.tgz -C /app/data .'
docker compose start keeper
```

该命令覆盖 `server-backups/keeper-data.tgz`，如需保留多个历史备份，请先给旧快照改名。定期将备份复制到另一台设备；仅放在同一服务器上不能应对整机丢失。自动异地备份计划需要在确定云服务商后配置。

## 开发与验证

```sh
npm run test:server
```

服务器集成检查使用临时合成资料和模拟 AI，覆盖权限、版本冲突、文件、备份、后台任务和重启保存。Windows 上安装了本项目 Electron 开发依赖时，`node scripts/run-server-ui.cjs` 可运行电脑/手机网页界面检查，不调用实际 AI。

部署配置参考：[Caddy 反向代理与流式响应](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)、[上传大小限制](https://caddyserver.com/docs/caddyfile/directives/request_body)。
