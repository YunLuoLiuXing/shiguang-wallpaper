# 拾光壁纸

一款基于微信小程序的每日壁纸应用。每日展示必应精选壁纸，支持按主题分类浏览、搜索、收藏、下载原图与设为壁纸，并提供往期推荐分页浏览。

## 功能

- **今日推荐**：实时拉取必应当日精选壁纸，含中文标题、地点描述、日期说明
- **主题分类**：按国家/地区、自然、动物、艺术等主题浏览壁纸
- **往日推荐**：分页加载历史壁纸，可滚动到底持续加载
- **收藏与下载**：本地收藏、下载 4K 原图到相册
- **玻璃质感 UI**：自绘玻璃底部导航、悬浮提示、骨架屏加载
- **双环境运行**：真机小程序 + WorkBuddy 预览卡，预览环境用原生 fetch 兜底

## 技术栈

- 微信小程序原生开发（WXML / WXSS / JS，无框架）
- 数据源：必应官方 `HPImageArchive.aspx`、`cn.bing.com` Spotlight，镜像 `api.xygeng.cn`
- WorkBuddy 云服务 SDK（登录、数据同步），配置见 `utils/public-config.js`
- 单页架构：`pages/index/index`，自绘底部导航

## 目录结构

```
app.js / app.json / app.wxss     小程序入口与全局配置
pages/index/                     主页面（推荐、分类、查看、详情）
utils/bing.js                    数据层：实时拉取 + 快照兜底
utils/bing-snapshot.js           今日推荐快照数据
utils/spotlight-snapshot.js      主题分类快照数据
utils/local-images.js            内嵌 base64 图片数据（离线兜底，不随仓库分发）
utils/local-images.example.js    图片数据结构示例
utils/image-meta.js              图片尺寸/体积元数据
utils/store.js                   收藏状态与云同步
utils/cloud.js                   云服务接入
utils/public-config.js           可公开的云服务配置
utils/icons.js / app-logo.js     图标资源（base64）
tools/                           数据生成与维护脚本（不参与打包）
```

## 本地运行

需要用微信开发者工具打开本项目：

1. 打开微信开发者工具，选择「导入项目」，目录选本仓库根目录。
2. AppID 可先用测试号，或填入自己的小程序 AppID（`project.config.json` 的 `appid` 字段）。
3. 如需真机实时拉取壁纸，在小程序后台配置 request / downloadFile 合法域名：
   - `https://www.bing.com`
   - `https://cn.bing.com`
   - `https://api.xygeng.cn`
4. 首次打开若提示找不到云 SDK，在开发者工具里点「工具 → 构建 npm」生成 `miniprogram_npm/`（该目录为构建产物，未随仓库分发）。
5. 编译预览即可。

> 说明：配置合法域名后会优先走实时数据源。内嵌图片数据 `utils/local-images.js`
> 出于版权原因不随仓库分发（见「图片版权」）；缺失时数据层自动降级为纯实时拉取，
> 仍可正常编译运行，只是离线时没有图片兜底。需要离线兜底时自行生成：

```bash
python tools/refresh-daily-live.py
```

生成的文件结构参照 `utils/local-images.example.js`。

## 数据刷新

`tools/` 下脚本用于重新生成快照数据：

- `refresh-daily-live.py`：抓取必应 API，重建今日推荐、分类快照与图片元数据
- `build-bing-data.py` / `build-image-meta.py` / `build-local-images.js`：分步生成各类数据文件
- `gen-icons.js` / `add-top-icon.js`：生成图标 base64

## 图片版权

项目内嵌及运行时展示的壁纸图片来自 **Microsoft Bing**，版权归微软及各图片摄影师所有。
本项目仅在应用内标注来源，供个人欣赏使用；图片版权不属于本仓库的 MIT 许可范围。
若用于商业用途，请先取得相应授权，或替换为 CC0 / 公有领域图源。

## 许可

源代码采用 [MIT License](LICENSE)。图片版权见上节。
