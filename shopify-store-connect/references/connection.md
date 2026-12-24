# Shopify 连接参考

## 凭证与授权条件

Client credentials grant 用于应用与店铺属于同一 Shopify 组织且应用已安装的场景。请求 `POST https://{shop}.myshopify.com/admin/oauth/access_token`，表单字段为 `grant_type=client_credentials`、`client_id`、`client_secret`。采用响应的 `expires_in`，不要假设令牌永久有效。

如果用户跨商家分发应用，不能保证仅靠域名、Client ID、secret 完成授权。需要应用支持的安装/OAuth 流程：登记的 redirect URI、用户批准安装、state 校验、回调 HMAC 校验、一次性 code 交换。不要伪造 code/state、跳过校验或使用未登记的回调。此包只自动执行 client credentials 或验证现有 access token；遇到需要 OAuth 的店铺，明确报告需要 Shopify 安装授权，由现有合规 OAuth 应用完成流程后再验证令牌。

官方资料（规则变化或认证失败时查阅当前版本）：

- https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/client-credentials-grant
- https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/authorization-code-grant
- https://shopify.dev/docs/api/admin-graphql/latest/queries/shop
- https://shopify.dev/docs/api/usage/access-scopes
- https://shopify.dev/docs/api/usage/versioning
- https://shopify.dev/docs/api/usage/response-codes

## 最小环境与修复

- Node 22+，优先使用当前宿主运行时。无 npm、Shopify CLI 或桌面工具依赖。
- Windows `bootstrap.ps1` 优先 PATH、`SHOPIFY_NODE_PATH`、常见宿主目录。缺失时在当前工作目录下载官方 Node 24 LTS ZIP；通过同一官方源 SHA256 校验后才执行。执行平台的网络/文件批准仍必须正常取得。
- PowerShell 下载失败时，若机器已有 Python 3.10+，自动使用其标准库下载（支持 `SHOPIFY_PYTHON_PATH`）；否则尝试 Windows 自带 curl。所有方式保留 TLS 校验并拒绝重定向；均失败时报告 `RUNTIME_SETUP_FAILED` 及具体阶段，不把环境失败当作 Shopify 认证失败。无需为此安装 Python。
- macOS/Linux 无运行时时，先读取官方 `https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt`，只选择符合 OS/CPU 的 `node-v24.*-darwin-arm64.tar.gz`、`darwin-x64.tar.gz`、`linux-x64.tar.xz` 或 `linux-arm64.tar.xz`。下载同目录文件，校验 SHA256 后在工作目录内解压。用该目录 Node 的绝对路径运行；不替换系统 Node、不改全局 PATH。官方未提供的架构应明确报告。
- 网络需要可达 `nodejs.org`（仅缺运行时时）及目标 `*.myshopify.com` 的 HTTPS 443。沙盒拦截需申请执行平台网络权限，不能靠本地包修复。
- Node 24.5+ 可在子进程设置 `NODE_USE_ENV_PROXY=1` 使用现有 `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY`。Node 22 默认 fetch 不自动读取这些代理变量；若代理必要，改用已校验 Node 24.5+。不要输出含账号密码的代理地址。
- 企业 CA 可用用户批准的 `NODE_EXTRA_CA_CERTS`。不得设置 `NODE_TLS_REJECT_UNAUTHORIZED=0` 或关闭证书校验。

## 错误分流

| 结果 | 下一步 |
|---|---|
| MISSING_SHOP / MISSING_CREDENTIALS | 只补充缺失的域名或应用凭证；已有 access token 可验证 |
| INVALID_SHOP / MASKED_CREDENTIAL | 获取有效 myshopify 域名/完整凭证；不猜测密钥 |
| DNS_ERROR / NETWORK_ERROR / TIMEOUT | 查域名、平台网络权限、已有代理；修复后一次重试 |
| TLS_ERROR / REDIRECT_BLOCKED | 核对域名/可信 CA；不向重定向地址转发密钥 |
| INVALID_CLIENT | 核对应用 Client ID 与 secret 的配对、是否已轮换 |
| APP_NOT_INSTALLED / SHOP_NOT_PERMITTED / AUTH_REJECTED | 核对安装店铺、组织、应用类型；可能需要 Shopify 安装/OAuth |
| UNAUTHORIZED | 令牌失效；有应用凭证时自动重取一次，否则更新 access token |
| SHOP_UNAVAILABLE（HTTP 402） | Shopify 官方定义为店铺冻结；由店主登录后台核对未付账单并恢复店铺，禁止自动付款、选套餐或改账单 |
| MISSING_SCOPES | 已连接，但当前任务权限不足；在 Shopify 更新并批准授权后重新验证 |
| SHOP_MISMATCH | 返回店铺域名不一致，停止后续操作 |
| GRAPHQL_ERROR / API_ERROR | 核对实际 API 版本与查询权限，安全报告错误代码，不输出原始响应 |

报告只证明本次读取成功，不能证明未来永久在线。

## 后续任务的权限

完整清单、推荐组合和 Shopify 授权步骤见 [权限清单](permissions.md)。连接、商品操作、主题编辑分别检查，避免为单纯连接申请全权限。
