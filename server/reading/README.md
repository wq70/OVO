# 一起读的阅读服务

## 在本机预览

在项目目录运行 `node --use-env-proxy server/reading/start.mjs`，再打开 [一起读本机预览](http://127.0.0.1:54364/?reading=)。使用已安装项目依赖的 Node.js 24 或更新版本，`--use-env-proxy` 让服务沿用终端现有的网络代理设置。服务只接受本机访问。需要在其他端口临时验证时，可以设置 `OVO_READING_PORT`。

「在线搜书」可以同时找小说和漫画，也可以切换作品类型。点「打开读」会进入项目自己的阅读页，并把作品加到当前浏览器的书架。已读小说章节可以离线打开，在线看漫画需要网络。搜索默认使用纵横小说的公开章节、MangaDex 提供的章节和中文绘本 Pepper & Carrot。各来源会改变可读作品、语言和章节范围。

## 给网站访客使用

把 `server/reading/` 作为独立服务放到服务器。在该目录执行 `npm ci --omit=dev` 安装运行所需文件，再使用 Node.js 24 或更新版本启动 `npm start`。启动时设置下列选项。

- `OVO_READING_PUBLIC=1` 让服务在正式网站上使用，只处理 `/reading-api/` 下的搜书、目录和章节查询。
- `OVO_READING_PORT` 是服务端口，默认 `54364`。网站和服务在同一台机器上时，网站服务器可把外部的安全网址 `https://站点域名/reading-api/*` 原样转发给 `http://127.0.0.1:54364`。`OVO_READING_HOST` 默认是 `127.0.0.1`，只有网站服务器必须从其他容器或主机连接时才需要改。
- 在 `OVO_READING_ORIGINS` 填允许查询的其他网站来源。用逗号分隔，只填以 `https://` 开头的域名，带端口时保留端口。例子中的 `/OVO/`、`/TUT/` 和 `/xinOVO/` 同属 `https://wq70.github.io`，填一次即可。

沿用网站自己的域名时，网页会自动请求该域名下的 `/reading-api/`。如果网页和阅读服务在不同的域名上，在发布版的 `src/index.template.html` 页头里添加下列一行，把示例换成阅读服务的安全网址后重新构建发布。

```html
<meta name="ovo-reading-service" content="https://reading.example.com">
```

发布后，在未登录的浏览器里打开「一起读 → 在线搜书」，搜索《剑来》或《辣椒和胡萝卜》，点「打开读」确认首章或漫画页正常显示。某本书能否搜到取决于阅读来源实际提供的公开内容。

## 接入 AnyReader

AnyReader 是支持自行添加书源和漫画源的开源阅读工具。已有 AnyReader 网页服务时，可以先在其页面中设置登录密码、添加可信的来源并启用搜索，然后启动「一起读」本机服务时设置两个变量。

- `OVO_ANY_READER_URL` 填本机的 AnyReader 地址，例如 `http://127.0.0.1:8899`。
- `OVO_ANY_READER_PASSWORD` 填 AnyReader 网页的密码。它由本机阅读服务用于登录。

「一起读」会把同一次查询发给已接入的来源，小说用正文、漫画用图片显示。AnyReader 本身不提供小说或漫画库，只有添加并启用相应来源后才会有结果。来源名称会显示在搜索结果下面。

- [AnyReader 项目](https://github.com/aooiuu/any-reader)
- [MangaDex 接口文档](https://api.mangadex.org/docs/)
- [Pepper & Carrot 作品和授权](https://www.peppercarrot.com/en/about/index.html)
