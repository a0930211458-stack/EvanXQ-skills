---
name: shopify-store-connect
description: "Connect to a Shopify Admin API using a store domain and user-provided app credentials. Prepare the local runtime, obtain a token, verify the store identity and granted scopes, and diagnose connection failures before product or theme work."
---

# Shopify 店铺连接

先完成真实连接，再执行用户授权的商品或主题任务。无需用户已有的 Shopify 桌面工具、Shopify CLI 或 npm 包。此 Skill 的连接命令只读取店铺身份和权限，不修改店铺。

## 输入

需要店铺的 `xxx.myshopify.com` 域名、应用 **Client ID** 和 **Client secret**。可复用当前用户已提供的域名与授权凭证文件；只询问缺失项。应用 ID 不能推导出店铺域名。也接受现有 Admin API access token。

优先从用户指定的本地文件或进程环境读取密钥，不要求把密钥贴进聊天。不得输出凭证文件内容、令牌、密钥、带密钥的请求或原始认证错误。截图里遮盖的密钥不能使用。不得把真实凭证放进 Skill、报告、压缩包或代码仓库。

## 自动准备并连接

按 [权限清单](references/permissions.md) 区分本机执行权限与 Shopify API scopes。用户询问所需权限时直接列出；执行后续任务时先列出该任务必需项和按需项，再把必需 scopes 传入 `--require-scope` 验证。只验证连接时不额外申请商品、主题、订单或客户权限。缺少 Shopify 授权应由具备安装应用权限的店主/员工批准；不能由本机安装依赖代替。修改应用声明后必须核对店铺实际授予的 scopes，不能将“已配置”当成“已授权”。

1. 在当前授权工作目录运行，报告也写入此目录。检查系统、Node 和网络条件。Windows 优先使用下面的入口，它会寻找现有 Node 22+；找不到时自动下载官方 Node 24 便携版，验证 SHA256 后解压到工作目录。无需全局安装或改变系统 PATH。
2. 沿用宿主允许的网络和文件权限。网络被执行平台拦截时申请网络权限；更换 shell 不会解除平台限制。可使用已配置的代理和可信企业 CA，不关闭 TLS 校验。已有 Node 但不在 PATH 时，可用宿主的依赖发现工具，或指定 `SHOPIFY_NODE_PATH`。
3. 运行连接入口，以实际 `shop` 查询和域名匹配作为成功依据；仅拿到令牌不算成功。

```powershell
& '<skill-dir>/scripts/bootstrap.ps1' -Shop 'example.myshopify.com' -CredentialsFile '<user-authorized-file>' -Report '<workspace>/shopify-connection.json'
```

有 Node 22+ 的任意系统也可直接运行：

```text
node <skill-dir>/scripts/connect.mjs --shop example.myshopify.com --credentials-file <user-authorized-file> --report <workspace>/shopify-connection.json
```

环境变量支持 `SHOPIFY_SHOP`、`SHOPIFY_CLIENT_ID`、`SHOPIFY_CLIENT_SECRET`、`SHOPIFY_ACCESS_TOKEN`。文件支持 JSON、dotenv、`Client ID: ...` / `Client secret: ...` 文本。用 `--doctor` 只检查运行时，不读密钥、不联网。敏感内容不要放进命令行参数；临时输入可通过 `--stdin` 接收 JSON。

macOS/Linux 缺少 Node 时，先查找宿主自带运行时；仍无可用运行时，再按 [连接参考](references/connection.md) 下载校验后的官方便携版到工作目录。Windows 下载失败也用该参考诊断，不反复重装环境。

## 结果与继续工作

- `connected: true` 表示已读取并确认目标店铺。报告包含店铺名称、域名、币种、API 版本、授权范围和验证时间，不包含凭证。
- `readyForRequestedWork` 检查可选 `--require-scope write_products`（可重复）。退出码 0 为连接及所需权限通过；2 为已连接但缺少指定权限；1 为连接失败。仅连接时不额外申请商品、订单或客户权限。
- 输出实际原因和最小修复动作。应用未安装、凭证不匹配、组织不符合 client credentials 条件、缺少授权，不能靠安装本地依赖解决。需要时按 [连接参考](references/connection.md) 引导用户在 Shopify 完成安装或 OAuth 授权，不承诺任意一组 ID/secret 都能直连。
- 凭证正确且环境问题可以修复时，主动修复并重试一次；平台授权或 Shopify 授权仍缺失时停止依赖它的工作。不要无限重试或声称已经连上。
- 已有后续任务授权时继续，不重复询问是否连接。商品、主题、发布等写操作仍以用户任务范围为准；连接成功本身不授权修改或发布。

后续脚本可以导入 `loadCredentials()` 和 `connectShopify()`，使用返回的 `session.request(query, variables)`；令牌只保留在进程内，过期或 401 时至多刷新并重试一次。新进程用原凭证文件重新连接，无需把令牌保存到磁盘。复用实际授予的 scopes；不要把连接成功误报成主题写入能力已获批准。
