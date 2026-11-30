# 食安小卫士 · Food Guardian

AI + 食品主题的纯前端演示站点：拍照/OCR 提取配料表、大白话解读添加剂、过敏原提示、科普问答，以及注意事项与新闻案例详情页。

## 构建说明

本项目为**纯静态站点**，不需要 npm 安装或编译构建：

- 入口：`index.html`
- 样式：`css/style.css`
- 逻辑：`js/app.js`、`js/knowledge.js`、`js/articles.js`
- 图片：`assets/`

访问此链接可直接进行预览 <https://qing-996.github.io/food-guardian/>

本地预览可在本目录执行 `python3 -m http.server 8000`，然后访问 <http://localhost:8000/>。

## 发布

GitHub Pages 从仓库的 `gh-pages` 分支（或 `main` 分支）直接发布根目录静态文件，仓库根目录包含 `.nojekyll` 以避免 Jekyll 处理。
