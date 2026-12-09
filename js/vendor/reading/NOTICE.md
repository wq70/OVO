# 一起读的第三方组件

- 电子书读取代码来自 [Foliate JS](https://github.com/johnfactotum/foliate-js/tree/78914aef4466eb960965702401634c2cb348e9b1)。本项目调整了旧版 Kindle 电子书插入章节定位时的内存分配。
- [PDF.js 5.4.624](https://github.com/mozilla/pdf.js/releases/tag/v5.4.624) 负责逐页显示 PDF，附带该版本的字体和解码文件。
- [libarchive.js 2.0.2](https://github.com/nika-begiashvili/libarchivejs) 和 [Comlink 4.4.2](https://github.com/GoogleChromeLabs/comlink) 负责在浏览器后台解压文件。
- [CHMKit 1.3.1](https://github.com/fwx5618177/chm-kit) 读取 CHM 手册，[DjVu.js 0.5.4](https://github.com/RussCoder/djvujs/releases/tag/L.0.5.4_V.0.10.1) 读取 DjVu 扫描书。
- [Mammoth 1.12.0](https://github.com/mwilliamson/mammoth.js)、[Marked 15.0.12](https://github.com/markedjs/marked) 和 [DOMPurify 3.3.3](https://github.com/cure53/DOMPurify) 用于提取和清理正文。[Dexie 4.4.7](https://github.com/dexie/Dexie.js) 是 OVO 原有的浏览器数据工具，这里保存了一份本地副本供断网启动。
- [LibreOffice 网页转换工具 0.2.0](https://github.com/eze-paz/libreoffice-wasm/releases/tag/v0.2.0) 用于按原版式打开旧文档、表格和演示文稿。压缩文件按块保存，拼接后会核对上游发布的 SHA-256（文件校验值）。转换页限定本机网页与同源文件访问，读完后的文件保存在当前浏览器。
