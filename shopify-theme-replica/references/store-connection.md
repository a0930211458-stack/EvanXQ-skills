# 店铺连接入口

本复刻 Skill 与 `shopify-store-connect` 配套使用。连接实现已包含凭证读取、运行环境准备、令牌获取、店铺身份核对及权限验证，不要求用户先打开 Shopify 桌面工具，也不依赖旧任务文件。

## 定位入口

1. 优先读取当前宿主列出的 `shopify-store-connect/SKILL.md`，按其实际目录定位 `scripts/bootstrap.ps1`、`scripts/connect.mjs` 和 `references/permissions.md`。
2. 若未被宿主列出，检查本 Skill 的同级目录 `../shopify-store-connect/`；配套分发时保留两个目录。不要硬编码原作者盘符、工作目录或历史 `work/giftsur/session.mjs`。
3. 若配套目录确实缺失，报告缺少连接组件并补齐已提供的配套包；不要据此声称不知道 Shopify 的连接方式，也不要依赖未安装的 MCP 工具或猜测密钥。

## 输入与执行

从用户当前授权中确定 `xxx.myshopify.com` 域名，以及凭证文件路径或现有 access token。更换店铺时明确使用新域名和对应凭证，重新验证；不回退到旧店铺缓存、旧令牌或旧凭证文件。仅询问真正缺失的信息。Client ID 和 secret 不能唯一推导店铺域名。

Windows 使用已定位的连接目录：

```powershell
& '<connect-skill-dir>/scripts/bootstrap.ps1' -Shop '<target>.myshopify.com' -CredentialsFile '<user-authorized-file>' -Report '<workspace>/shopify-connection.json'
```

已有 Node 22+ 时也可运行：

```text
node <connect-skill-dir>/scripts/connect.mjs --shop <target>.myshopify.com --credentials-file <user-authorized-file> --report <workspace>/shopify-connection.json
```

涉及后续写入时按连接 Skill 的权限清单选取必要 scopes，以重复的 `--require-scope` 传入。一般详情复刻需 `write_products`、`write_themes`，上传 Files 时加 `write_files`；只有发布商品到渠道时才加 `write_publications`。单纯验证连接不额外要求这些资源权限。

后续脚本可从已定位的 `scripts/connect.mjs` 导入 `loadCredentials`、`connectShopify`，使用返回的 `request` 调用 Admin GraphQL。令牌只保留在进程内。密钥不放到命令行参数、Skill、报告或分发包。

## 成功条件与边界

- 先准备环境，再获取或验证令牌；必须实际查询 `shop`，确认 `myshopifyDomain` 与目标一致，并读取 `currentAppInstallation.accessScopes`。历史连接报告不证明本次仍然有效。
- 写入前还需核对目标主题 ID、role 和商品 ID。缺失权限与网络、运行时、认证问题分开报告，不能把其中一种错误概括为工具失效。
- Client credentials 仅适用于 Shopify 支持的应用/组织/安装条件；跨商家应用可能需要安装/OAuth 流程。当前连接脚本不会凭空完成 OAuth 回调。遇到此类限制按配套 `references/connection.md` 分流，不能承诺任意 ID/secret 均可直连。
- 若用户仅要求更新 Skill，不读取实际密钥、不联网连接、不修改店铺。安装验证可采用离线检查。
