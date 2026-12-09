# Spotify 搜索转发部署说明

Apify 和 Social Fetch 默认由 OVO 网页直接查询。ScrapeSocial 如果无法从网页直连，可以使用这个小服务转发。公开 Spotify 歌单导入无需密钥或转发。

转发程序只接收当前搜索词和用户自己的 ScrapeSocial 密钥，把它们转交给 ScrapeSocial。程序没有数据库，不保存这些资料，也不提供公用密钥。服务器运营者应确保反向代理和日志系统不记录请求头或请求正文。OVO 不收费，不从第三方服务抽成，也没有商业合作关系。第三方额度和费用由服务商负责。

## 自己的电脑或服务器

下载并解压 `spotify-relay-deploy.zip`。安装 Node.js 22 或更新版本。Node.js 是运行这份服务程序的软件。部署包没有第三方依赖，解压后直接运行即可。

先在浏览器打开自己的 OVO 网页。把下面示例里的 `https://你的OVO域名` 换成该网页的协议和域名，不带页面路径，也不带结尾斜线。多个 OVO 网站可用英文逗号隔开。

### Windows PowerShell

```powershell
$env:OVO_ALLOWED_ORIGINS = 'https://你的OVO域名'
node spotify-relay.mjs
```

### Linux 或 macOS

```sh
OVO_ALLOWED_ORIGINS='https://你的OVO域名' node spotify-relay.mjs
```

同一台设备访问 `http://127.0.0.1:8788/healthz`，看到 `{"ok":true}` 说明服务已启动。在 OVO 的「音乐设置 → Spotify 搜索设置」选择 ScrapeSocial，填自己的密钥，并展开「ScrapeSocial 可选转发与隐私说明」。将 `http://127.0.0.1:8788` 填入转发地址，勾选同意后保存。

如果要给其他设备使用，把服务器的 HTTPS（加密网页连接）反向代理指向 `127.0.0.1:8788`，并在 OVO 里填写该 HTTPS 地址。反向代理负责对外提供加密连接。若挂在子路径，比如 `https://example.org/spotify-relay`，让反向代理去掉 `/spotify-relay` 前缀，并把这个完整地址填入 OVO。服务默认只监听本机地址，端口可用 `OVO_RELAY_PORT` 调整。

## 安卓 Termux

Termux 是安卓终端应用。这份程序只使用 Node.js 自带功能，安装后可以在手机上尝试同机运行，无需安装容器或其他依赖。[Termux 官方安装说明](https://github.com/termux/termux-app#installation) · [Termux 的 Node.js 长期支持版软件包](https://github.com/termux/termux-packages/tree/master/packages/nodejs-lts)

1. 把部署包保存到安卓「下载」目录。
2. 打开 Termux，执行下面命令，并允许它读取下载目录。

```sh
pkg update
pkg install nodejs-lts unzip
termux-setup-storage
unzip "$HOME/storage/downloads/spotify-relay-deploy.zip" -d "$HOME/ovo-spotify-relay"
cd "$HOME/ovo-spotify-relay"
OVO_ALLOWED_ORIGINS='https://你的OVO域名' node spotify-relay.mjs
```

3. 保持 Termux 中的服务运行。在同一部手机的浏览器打开 `http://127.0.0.1:8788/healthz`，确认能看到 `{"ok":true}`。
4. 回到用 HTTPS 打开的 OVO 页，按上文填入 `http://127.0.0.1:8788`。如果 Chrome 询问是否允许 OVO 访问本机网络，允许后再搜索。若浏览器不允许网页连接手机本机服务，可使用有 HTTPS 的服务器地址。[Chrome 的本机访问说明](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)

安卓可能在后台停止 Termux。遇到连接失败，先回 Termux 确认程序还在运行，再检查浏览器权限。该包已用桌面 Node.js 验证，具体安卓机型和浏览器组合需以实机为准。
