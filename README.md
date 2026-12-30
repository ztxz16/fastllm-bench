# FastLLM Bench

FastLLM 的测速报告、启动配置码和离线对比工具。可在没有 GPU 和 Hub 源码的机器上构建。测速请求由 FastLLM Hub 发往用户选择的推理节点。

## 使用

在 Hub 仪表盘选择「四轮测速出图」，导出 JSON。也可在模型运行时采集命令行报告。

```sh
fastllm-hub --connect 8000 bench card --json > result.json
```

在离线页面选择一份或多份报告，即可比较各轮数据、复制分享码以及下载图片、Markdown、JSON 或 CSV。每份报告最多 64 KiB，单页最多载入 64 份。页面关闭后不保留报告。可将速度图粘贴到首页识别二维码，也可把原图、配置码或链接直接粘贴到 Hub 的「模型库 → 导入配置码」，核对当前推理节点的资源、版本和所需下载量后再确认启动。

## 社区配置

从离线首页进入「社区配置」，或直接打开 `.local/site/configs/index.html`。按显卡、模型、上下文下限、部署方式和推测策略筛选，展开「参数与记录」核对测试条件。复制配置码或复现链接后，在 Hub 模型库导入。页面也能临时合并本地报告和独立索引，关闭后清除。

维护者可在本地导入四轮实测，核对新增记录后提交。见[记录格式和收录规则](database/README.md)。

```sh
npm run catalog -- add result.json
npm run catalog -- find "RTX PRO 5000"
npm run build:site
```

## 社区服务

Hub 可以单独更新配置库、在复现后对照四轮测速结果，并由用户预览后主动投稿。签名、投稿复核和部署流程见[社区服务指南](spec/COMMUNITY.md)。独立离线页面继续支持离线导入，不连接服务。

## 构建

使用 Node.js 24 和 npm。运行 `npm run build:site` 生成可直接打开的离线文件 `.local/site/index.html`。运行 `npm run build:web` 生成官网版，可将 `.local/web/` 发布至 [fastllm.com.cn/bench/](https://fastllm.com.cn/bench/)，官网版本需要同时提供带摘要的 JS、CSS 和 configs 子目录。页面在浏览器中解析分享链接的片段，只有点击核对按钮才跳转至本机 17861 端口。安装指引在新标签页打开，手机可以转发链接或复制配置码。测速专区可以带入分享链接，用户确认后才会发帖。

```sh
npm ci
npm test
npm run build:site
```

- `core/` 维护[数据协议与计量规则](spec/FORMATS.md)、启动配置编解码及导入校验。
- `native/` 提供固定提示词与单轮速率计算，使用 Rust 标准库。同步到 Hub 时从同一份负载定义生成轮数、温度和输出上限。命令行使用时无需 Node.js。
- `render/` 提供中英文分享图、二维码和 Markdown。二维码生成使用 qrcode-generator，图片识别使用 jsQR，许可随页面和模块保留。
- `site/` 生成离线 HTML。浏览器只解析本地文件和链接片段，不上传数据。
- `fixtures/` 仅包含用于检查历史协议的合成样例。样例中的速度和设备均不能作为性能依据。
- [GPU Shift 01](examples/gpu-shift/README.md) 是独立的编程助手练习，初始实现故意保留两处失败用例，不参与推理性能评估。

## 更新使用方

在干净的已提交版本中运行同步命令。第二个参数填写对应项目的实际目录。追加 `--check` 可只读核对文件。

```sh
npm run sync -- hub ../fastllm-hub
npm run sync -- acceptance ../fastllm-acceptance
npm run sync -- hub ../fastllm-hub --check
npm run sync -- acceptance ../fastllm-acceptance --check
```

Hub 使用报告生成、配置码和展示模块。验收程序只使用指标计算。使用方的 `vendor/fastllm-bench/package.json` 记录来源提交和每个文件的 SHA-256 摘要。检查变更后，随对应项目提交生成文件。常规编译和离线运行不需要访问本仓库。
