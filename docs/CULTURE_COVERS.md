# 文化地图宣传图 · 2026-11-14

## 页面入口

打开“文化地图”并展开，在“经典路线”或“全部主题”查看带图卡片。打开任意路线，点击“保存宣传图”下载完整竖版海报。

## 资源和结构

| 路径 | 内容 |
| --- | --- |
| data/media/culture-covers/{routeId}.webp | 140 张 1200×800 卡片轻封面 |
| data/media/culture-covers/posters/{routeId}.webp | 140 张 1200×1600 完整宣传海报 |
| data/culture/cover-manifest.json | 路线、主题、尺寸、字节数、三张照片的原始来源 |
| scripts/build-culture-covers.mjs | 本地 Sharp/Pango 排版生成器 |
| docs/screenshots/culture-covers/sheet-*.jpg | 全部封面的七页缩略检查表 |

截图检查表留在本机工作副本；分享打包沿用原规则排除 screenshots 目录。网页需要的 280 张 WebP 和来源 manifest 均会进入交付包。

每条选择该路线三个不同景点的照片，按大主图加两张副图合成。海报包括主题、简介、地点及节点数。卡片继续用页面原生文字显示标题，沿用暗色金色界面，以细微强调色区分类别。

来源记录沿用原图库。这些是主题关联景点的照片拼图，不是历史事件复原图；来源记录不代表新增商用授权。原照片、水印、图库数据不作修改。已换掉发现的导览图、石碑特写、地铁站照、新闻人物照及文字宣传页。

## 后续维护

安装依赖后，在项目根目录运行：

    node scripts/build-culture-covers.mjs

只重做指定路线：

    node scripts/build-culture-covers.mjs --only=mazu-strait,grand-canal

局部模式合并更新现有 manifest 并重建全量缩略表。不要同时运行两个生成任务。换图时维护脚本内的 photoOverrides（景点照片）和 curatedNodes（主题主次节点），不必改变原文化路线节点顺序。

生成器需要本地微软雅黑或脚本列出的 Noto Sans CJK 字体；此版本已在 Windows 环境生成全部图片，日常打开网页不需要重新生成。

全部主题使用 API 返回的 routeId，不是 c001 等主题编号；修改前后端后应重新构建并重启，避免旧 server/dist 缺少该字段。

    npm run build --workspace server
    npm run build --workspace web -- --configLoader native

当前副本的 node_modules 为本机依赖 junction。发给搭档时使用项目原有分享打包方式跳过依赖，接收后由 start.bat 安装或运行 npm ci。

## 验收

- 140 条路线、140 个主题、140 条 manifest 一一对应；每条三张照片来自本路线不同节点。
- 280 张图片完整解码及尺寸检查通过，280 个 HTTP 请求全部返回 200；资源合计 44,949,912 字节。
- 景点、文化路线和主题 JSON 与原 D 盘版本 SHA-256 一致。
- 前端类型检查、前后端生产构建通过。
- 浏览器检查经典卡片、全部主题搜索、路线详情和保存入口；已实际下载完整 WebP 宣传图。
- 桌面和 390×844 手机布局检查；手机页面无横向溢出，面板收起为 52px。

本次仅优化文化图像展示；原有文化内容的“来源待补”状态按原数据保留。
