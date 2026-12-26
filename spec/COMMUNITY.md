# 社区配置服务

使用 Node.js 24，执行 `npm ci`。服务仅监听回环地址。通过 HTTPS 反向代理将官网的 `/bench/api/v1/` 转发到本机同路径。仅公开下列两个路由，网关应启用限流并限制请求体至 8 KiB，保留 Content-Length。无需传递登录态或凭据。不要公开 SQLite 文件、审核命令或密钥。

| 路由 | 行为 |
| --- | --- |
| GET /bench/api/v1/catalog | 返回最近发布的签名快照，未发布时返回 503 |
| POST /bench/api/v1/submissions | 接收一条规范化记录，返回受理编号和状态。重复提交相同内容返回同一回执 |

```sh
npm run community -- serve 17982
```

投稿仅包括日期、配置码、显卡、驱动、主存容量、Hub 版本及四轮计数和时序。不接收额外字段、命令、原始日志或用户声明的分数。服务按配置、设备与计时去重。待审上限 2000 条，每小时最多新增 300 条。服务和管理员在同一工作目录使用 `.local/community/inbox.sqlite`，请持久化和备份该目录。也可把脱敏投稿 JSON 或 Hub 四轮原始报告交给管理员离线导入。

## 审核

```sh
npm run community -- import submission.json
npm run community -- list
npm run community -- show ID
npm run community -- approve ID "已核对运行配置和硬件"
npm run community -- reject OTHER_ID "缺少实机依据"
```

核对原始计数、型号和版本，检查异常成绩及重复提交。服务不能验证作者身份或证明数据来自物理设备。未确认的记录保留待审。通过后写入 `database/` 并标为社区来源，拒绝理由仅保存在审核端。按 [收录规则](../database/README.md) 检查 Git 变更并测试后再提交。签名工具只读取已整理的数据库，不读取收件箱。

## 发布

专用 Ed25519 公钥在 `core/community.ts` 固定。初次建立独立环境可运行 `npm run community -- keygen /offline/catalog.key`，把输出的公钥配置到源码后重新构建并同步客户端。已有客户端请使用对应旧密钥签名。私钥只保存在离线签名机。不要将私钥交给网站服务或放进发行包。

```sh
npm test
npm run community -- publish 1 /offline/catalog.key
```

每次使用递增的正整数序号。签名机保留上一版 `.local/community/catalog.json`，保存时检查序号和公钥。将新生成的单个文件原子替换到服务同名位置即可，服务无需重启。若要撤回内容，基于更正后的数据库发布更高序号。

Hub 只接受签名验证和全量数据校验通过的快照。每个客户端按公钥保存最近的完整签名包，拒绝低版本、同版本不同内容和超过 4 MiB 的数据。清除浏览器站点数据会重置本机版本记录。离线或更新失败时继续使用缓存或随包配置。首次连接需要支持 Web Crypto Ed25519 与 Web Locks 的 HTTPS 浏览器、回环页面或桌面 WebView。
