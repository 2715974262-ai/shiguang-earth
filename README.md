# 拾光地球 · Shiguang Travel Atlas

<p align="center">
  <img src="./项目源码/web/brand-mark.png" width="88" height="88" alt="拾光地球 Logo">
</p>

<p align="center">
  <strong>把走过的地点、日期、照片、高空航线与当时心境留在同一颗可旋转的 3D 星球上</strong>
</p>

<p align="center">
  <a href="https://shiguang-earth.litawang271.workers.dev/"><img src="https://img.shields.io/badge/在线体验-Cloudflare%20Workers-ff7a66?style=flat-square" alt="在线体验"></a>
  <a href="./拾光地球-项目交付说明.pdf"><img src="https://img.shields.io/badge/课程文档-项目交付说明%20PDF-9dbcff?style=flat-square" alt="项目交付说明 PDF"></a>
  <img src="https://img.shields.io/badge/前端-原生%20HTML%2FCSS%2FJS-f5d48a?style=flat-square" alt="零第三方依赖">
  <img src="https://img.shields.io/badge/存储-D1%20%2B%20Workers%20KV-89d7ff?style=flat-square" alt="D1 + KV">
</p>

---

## 快速访问

- **在线站点（无需登录 ChatGPT，完全免费托管）**：https://shiguang-earth.litawang271.workers.dev/
- **项目交付说明（PDF 版，共 4 页 A4）**：[拾光地球-项目交付说明.pdf](./拾光地球-项目交付说明.pdf)
- **项目交付说明（交互网页版）**：[项目交付说明.html](./项目交付说明.html)
- **离线演示（双击即开，仅访客模式）**：[离线演示/index.html](./离线演示/index.html)

---

## 界面预览

| 3D 互动地球与时间线主界面 | 高清分享海报工坊（1080×1520 PNG） |
| :---: | :---: |
| <img src="./docs/preview-main.jpg" alt="拾光地球主界面预览" width="540"> | <img src="./docs/preview-poster.jpg" alt="分享海报工坊预览" width="270"> |

---

## 核心功能

- **交互式 3D 地球与大气光影**：WebGL 渲染球面纹理、瑞利大气散射辉光与晨昏线暖色过渡，支持**实时昼夜 / 全域明亮 / 星夜模式**切换；Canvas 叠加国界、省界、中英文地名、经纬网与立体高空弧线航线（含动态流光粒子）。支持惯性拖动、双击聚焦与**随机漫游**。
- **双状态记录与分步向导**：区分 **✦ 已点亮足迹（金色光点）** 与 **✧ 心愿清单（极光青菱形）**；提供热门城市快捷芯片、内置城市检索、地球落针与联网搜索，支持照片拖拽/批量上传与一键将心愿转为已到访。
- **时间线、数据统计与成就徽章**：侧栏实时汇总足迹数、国家/地区、Haversine 球面累计飞行里程与照片数；支持状态切换、换行标签芯片与多维筛选。内置「统计与成就」面板（大洲探索进度条、年度柱状图、全球占比、约绕赤道圈数、8 枚成就徽章及 JSON 备份导入导出）。
- **海报工坊、明信片与 3D 相册**：实时截取 3D 地球画面生成 `1080×1520` 旅行海报（深空夜幕 / 星河金辉双配色）和单地点 `1080×1380` 专属明信片；详情内置 3D 透视滑动相册，支持原图缩放下载与手机扫码传图。
- **影院级回忆播放**：逐站转向、放大、停留并展示进度条、本段/累计航程与旅途感想，支持上/下一站与 `0.75× / 1× / 1.5×` 倍速切换。
- **访客模式与独立云端同步**：脱离 ChatGPT 身份限制，支持直接注册、登录、修改密码与多设备跨端同步（乐观并发版本锁与三方合并）。

---

## 内置示例照片

开箱即包含 5 张高清风景示例（访客默认可见）：
- **上海**：外滩与陆家嘴暮色天际线（AI 生成示例图，仅用于课程演示）
- **京都**：伏见稻荷大社、岚山与桂川（Wikimedia Commons）
- **巴黎**：埃菲尔铁塔、塞纳河与巴黎圣母院（Wikimedia Commons）

图片来源详情见 [项目源码/web/demo-photos/credits.html](./项目源码/web/demo-photos/credits.html)。

---

## 技术架构与目录结构

```text
BROWSER (原生 HTML/CSS/JS · WebGL + Canvas · LocalStorage + IndexedDB)
    ⇄
CLOUDFLARE WORKERS (Static Assets 边缘托管 · 账号鉴权 PBKDF2-SHA256 · 乐观锁 API)
    ⇄
STORAGE (D1 数据库存账号/档案/小图 · Workers KV 存 ≤24MB 大图原图)
```

| 路径 | 说明 |
| :--- | :--- |
| `项目源码/web/` | 前端页面、Overture Nocturne 视觉系统、`app.js` 核心逻辑与 `earth-*.js` 地球渲染引擎 |
| `项目源码/web/travel-*.js` | 模块化的向导、相册、IndexedDB 存储、云端同步及 `travel-extras.js`（统计/徽章/海报/备份） |
| `项目源码/web/demo-photos/` | 5 张内置示例风景图及来源说明 |
| `项目源码/worker/index.mjs` | Cloudflare Worker 服务端入口（独立账号认证、D1 + KV 混合存储与 API 校验） |
| `项目源码/drizzle/` | D1 数据库表结构迁移 SQL（`0000_travel_accounts.sql`） |
| `项目源码/scripts/build.mjs` | 零依赖构建脚本（`npm run build` 打包产出 `dist/server/index.js`） |
| `离线演示/` | 与在线版同步的免服务端本地演示包 |
| `拾光地球-项目交付说明.pdf` | 4 页 A4 排版课程交付说明文档 |
| `项目交付说明.html` | 可交互网页版课程交付说明 |

---

## 快捷操作

| 按键 | 功能 |
| :--- | :--- |
| `/` | 快速搜索地点、国家或标签 |
| `N` | 打开「点亮新地点」向导 |
| `Space` | 切换地球自转 / 暂停回忆播放 |
| `R` | 开启或停止回忆播放 |
| `G` | 随机漫游到一处旅行记录 |
| `↑↓←→` / `+ -` | 旋转与缩放 3D 地球 |
| `?` | 打开快捷键指南 |
| `Esc` | 关闭弹窗或重置地球全景 |

---

## 本地构建与部署

本项目不依赖任何第三方 npm 包，仅需 Node.js：

```bash
cd 项目源码
npm run build
```

部署至 Cloudflare Workers 时需绑定 D1 数据库（`DB`）、Workers KV 命名空间（`STORAGE`，或可选 R2 桶 `BUCKET`）与 Static Assets（`ASSETS`），并执行 `drizzle/0000_travel_accounts.sql` 初始化表结构。
