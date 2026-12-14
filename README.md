# DouFish — 斗鱼第三方客户端

轻量、无广告的第三方斗鱼直播客户端，基于 Node.js + Express + WebSocket 代理与 React + TypeScript + `mpegts.js` 构建。

## 核心功能

- **热门直播与全部分类**：实时获取斗鱼热门直播间与全部分类分区，支持分页加载与关键词筛选。
- **搜索与房间直达**：支持按主播昵称、标题搜索，或输入短/长房间号（如 `6657`）直接进入直播间。
- **原生低延迟播放**：服务端实时解析并签名 `getH5Play` 直播流，通过本地安全代理以 HTTP-FLV 供给 `mpegts.js` 播放，支持清晰度切换、CDN 线路切换、画中画、剧场模式与全屏。
- **实时弹幕与屏蔽词**：通过 WebSocket 桥接斗鱼弹幕服务器，支持 60fps Canvas 屏幕滚动弹幕（透明度、字号、速度、显示区域可调）与右侧弹幕流、自定义屏蔽词。
- **本地关注与历史记录**：数据保存在本地 `data/store.json`，无需登录斗鱼账号即可集中追踪关注主播的开播状态。

## 快捷键（播放器内）

- `Space`：暂停 / 恢复
- `M`：静音切换
- `F`：全屏切换
- `T`：剧场模式（隐藏 / 显示右侧弹幕栏）
- `D`：开启 / 关闭屏幕弹幕
- `R`：重新拉流

## 启动方式

```powershell
# 1. 安装依赖
pnpm install

# 2. 开发模式（前端 Vite + 后端 tsx 热重载）
pnpm dev

# 3. 生产构建与启动
pnpm build
pnpm start
```

或运行独立桌面窗口启动器（使用 Edge / Chrome `--app` 模式）：

```powershell
.\start-desktop.ps1
```

## 打包与运行单文件 `DouFish.exe`

可将内置前端、Go 代理后端与原生 WebView2 窗口打包为单文件绿色可执行程序（双击即可运行，无需 Node.js 环境）：

```powershell
pnpm run build:exe
```

生成的可执行文件位于 `release\DouFish.exe`，本地关注与设置保存在 `%APPDATA%\DouFish\store.json`。
