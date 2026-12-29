# MarkText Replica

按原生 **MarkText 0.24** 的界面与交互方式复刻的双端 Markdown 编辑器：电脑端是 MiniMax Code 的 Mini App，安卓端是离线 WebView APK；本仓库同时作为两端的 GitHub 自动更新通道。

> 与 MarkText 官方无关。界面与使用方式参考原生 MarkText 0.24，未使用或分发其源码。

## 功能

- 原生 MarkText 风格的顶栏、面包屑、字数统计、可折叠大纲侧栏、文档库与七组菜单
- 点击区块实时排版编辑、列表自动续写、源代码模式（Ctrl+E）、查找替换（Ctrl+F / Ctrl+H）
- 数学公式：`$...$`、`$$...$$`、`\[...\]`、`\(...\)`，支持 `\frac`、`\boxed`、`\underbrace` 等常用命令
- 安全的 ` ```svg ` 围栏图示渲染，并保留「编辑源码」入口
- ChatGPT 导出文档中的 `:codex-file-citation{...}` 与 `sandbox:` 链接显示为可读文件标签
- 浅色 / 深色 / 跟随系统主题、偏好设置、Markdown / HTML / PDF 导出、本地自动保存
- **检查更新**：帮助菜单（安卓端另有设置页与更多菜单）内置「检查更新…」，自动检查、下载并安装新版本

## 更新通道

更新清单位于 [`updates/latest.json`](updates/latest.json)，原始地址：

`https://raw.githubusercontent.com/hood-git/marktext-replica/main/updates/latest.json`

清单字段：

- `version`：发布版本号（SemVer）
- `notes`：更新说明数组
- `desktop`：`version`、`size`、`sha256`（对重组后的桌面端客户端 bundle JSON 字节取哈希）、`parts`（相对于 `updates/` 的 base64 分片路径）
- `android`：`versionCode`、`versionName`、`size`、`sha256`（对重组后的 APK 字节取哈希）、`parts`

工作方式：

- **电脑端（Mini App）**：`miniapp/node/server.mjs` 读取清单并比较版本；点击「下载并安装」后下载 `updates/desktop/*.part*`，重组并校验 SHA-256，把新的 `index.html / styles.css / app.js / md.js / math.js` 写入插件数据目录的 `updates/`，原子更新 `active.json`，页面自动重新加载。字体等未变更资源继续从原插件包回退读取。
- **安卓端（APK）**：`UpdateManager.java` 读取清单，比较 `versionCode`；下载 `updates/android/*.part*`，校验 SHA-256 后写入缓存，通过只读 `InstallProvider` 调起系统安装程序，由用户确认安装。
- 所有下载均使用 HTTPS；校验失败或版本不匹配时不会覆盖现有版本。

### 发布新版本

1. 更新电脑端 `.minimax-plugin/plugin.json` 与客户端 `APP_VERSION`，更新安卓端 `AndroidManifest.xml`、`UpdateManager.CURRENT_VERSION_CODE / CURRENT_VERSION_NAME`。
2. 重新构建安卓 APK。
3. 生成桌面端 bundle（`{ "version", "files" }` 的 JSON）并做 base64 分片；安卓 APK 直接做 base64 分片（每片 200000 字符，且为 4 的倍数）。
4. 先上传新的分片文件，再更新 `updates/latest.json`（确保清单不会短暂指向不存在的分片）。

## 目录结构

```text
desktop/                     电脑端 Mini App 插件包源码
  .minimax-plugin/plugin.json
  package.json
  miniapp/miniapp.json
  miniapp/node/server.mjs    本地服务、文档持久化与桌面端更新安装
  miniapp/client/            编辑器前端（index.html / styles.css / app.js / md.js / math.js）
android/                     安卓端离线 WebView 包装
  AndroidManifest.xml
  build-apk.ps1              无 Gradle 构建脚本（aapt2 + javac + d8 + zipalign + apksigner）
  src/cn/mcode/marktext/     MainActivity / UpdateManager / InstallProvider
  res/values/styles.xml
updates/                     GitHub 更新通道（latest.json 与 base64 分片）
```

## 从源码构建

- **电脑端**：把 `desktop/` 作为 Mini App 插件包导入 MiniMax Code，由宿主校验并发布。仓库未提交二进制字体（Open Sans、DejaVu Sans Mono）与 favicon，缺失时界面自动回退到系统字体且不影响功能；可从本机原生 MarkText 安装目录的 `resources/app.asar` 中补齐到 `desktop/miniapp/client/assets/`。
- **安卓端**：准备 JDK 17+ 与 Android SDK（platform 36.1 或可用平台、build-tools 36.1.0 或更新），设置 `ANDROID_HOME` 与 `JAVA_HOME` 后运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\android\build-apk.ps1
```

输出位于 `android/dist/MarkText-Android.apk`。首次构建会自动生成 `android/marktext-debug.keystore`；图标缺省时由 `res/drawable/ic_launcher.png.b64` 还原。**仓库不包含签名密钥**：本仓库更新通道中的 APK 由作者本机密钥签名，自行重新构建的 APK 使用新密钥，无法直接覆盖安装已有版本。

## 数据与隐私

- 文档库保存在 Mini App 插件数据目录或安卓应用私有目录，不上传云端。
- 「检查更新」只会访问 `raw.githubusercontent.com` 下的本仓库更新清单与分片。
