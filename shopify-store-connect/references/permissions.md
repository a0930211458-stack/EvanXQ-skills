# Shopify 连接与建站权限清单

## 本机执行权限（不在 Shopify scopes 里配置）

| 权限 | 用途 | 何时需要 |
|---|---|---|
| 读取用户指定的凭证文件 | 读取 Client ID、secret 或现有 access token | 使用凭证文件时 |
| 运行本地脚本 | 执行 Node 连接脚本；Windows 可使用 PowerShell 入口 | 连接时 |
| HTTPS 网络访问目标 `xxx.myshopify.com:443` | 获取令牌、调用 Admin API | 连接时 |
| 工作目录写入 | 保存无密钥报告、临时文件与便携运行时 | 保存报告或补环境时 |
| HTTPS 网络访问 `nodejs.org:443` | 下载官方运行时和 SHA256 清单 | 缺少可用 Node 时 |
| 个人 Skill 目录写入 | 安装或更新 Skill | 仅安装或更新时 |

通常不需要 Windows 管理员权限或全局安装。读取其他网站的公开布局时另需访问目标网站；这不是 Shopify 权限。执行平台限制的网络和目录权限需按平台批准，不能用用户的 Shopify 密钥解除。

## Shopify Admin API scopes

下面列出读、写两个 scope 名称便于对照。Shopify 的写权限包含对应读取能力，例如 `write_products` 包含 `read_products`；无需为了读取再额外重复申请相同资源的 read scope。以当前 API 文档、应用安装实际授予的 scopes 和 API 返回为准。

| 操作 | 读取 scope | 写入 scope | 必需性与说明 |
|---|---|---|---|
| 验证店铺身份、查看本应用已授予 scopes | 不额外申请资源 scope | 无 | 已安装应用及有效认证即可；连接脚本实际查询 `shop` 与 `currentAppInstallation.accessScopes` |
| 商品、变体、价格、商品描述、商品模板分配 | `read_products` | `write_products` | 创建新品、替换商品内容、将商品分配到模板时必需；模板分配不等于上传主题模板文件 |
| 主题与主题文件 | `read_themes` | `write_themes` | 读取现有主题、上传 Liquid/JSON/CSS/JS、修改首页与详情模板；主题文件写入可能还需 Shopify 额外批准 |
| Shopify Files 文件库的图片、视频等 | `read_files` | `write_files` | 将素材创建到 Files 文件库及管理这些文件时需要；商品媒体操作应核对具体 mutation，可由商品权限覆盖的流程不强制加 Files 权限 |
| 库存数量、库存项目 | `read_inventory` | `write_inventory` | 需要设置或调整真实库存时添加；只设计页面不需要 |
| 库存地点 | `read_locations` | 无（本流程只读取） | 需要查找库存地点 ID、配合库存操作时添加 |
| 商品发布渠道 | `read_publications` | `write_publications` | 查看渠道或将商品发布到销售渠道时添加；不等于发布店铺主题 |
| 独立页面、博客内容 | `read_content` | `write_content` | 创建 About、FAQ 等 Shopify Page/博客时添加；仅在主题 section 内写 FAQ 不需要 |
| Metaobject 内容条目 | `read_metaobjects` | `write_metaobjects` | 可复用详情数据采用 Metaobject 时添加 |
| Metaobject 结构定义 | `read_metaobject_definitions` | `write_metaobject_definitions` | 需要新建或修改 Metaobject 定义时添加；只使用已定义条目时按实际任务决定 |

商品 metafield 通常遵循所属商品资源的 `read_products` / `write_products`，主题 schema 设置本身不要求 Metaobject 权限。不要发明通用 `read_metafields` / `write_metafields` scope。Metaobject 还需符合定义访问控制，API scope 不覆盖所有资源访问限制。

### 推荐组合

- **只连接店铺**：不为身份验证额外申请资源 scopes；应用必须安装且凭证有效，店铺状态正常。
- **创建商品并分配已有模板**：`write_products`。如需真实库存另加 `write_inventory`、`read_locations`；若发布到渠道，另加 `write_publications`。
- **复刻首页、详情模板并替换商品**：`write_products`、`write_themes`；使用 Files 文件库上传素材时另加 `write_files`。只读取某资源则使用相应 read scope。
- **详情采用 Metaobject 数据结构**：在所需商品/主题权限之外，按条目和定义操作添加 `write_metaobjects`、`write_metaobject_definitions`。若采用商品 metafield，不自动添加 Metaobject scopes。

不为上述工作申请客户、订单、支付、退款等无关权限。`write_themes` 不代表用户已同意发布主题；`write_publications` 也不代表用户已同意发布商品。实际写入仍遵循用户当前任务授权。

## Shopify 授权和检查

1. 在应用配置中声明当前任务需要的 scopes。对于 Dev Dashboard 应用，按当前界面创建并发布包含这些 scopes 的版本。
2. 由有权安装和管理应用的店主/员工在目标店铺批准安装或更新权限。视应用类型与安装方式，使用 Shopify 提供的权限更新、重新授权或安装流程；不要默认卸载应用。
3. 重新获取/验证令牌，查询 `currentAppInstallation { accessScopes { handle } }`。应用配置里的声明不是实际已授予的权限；可选权限可能被用户拒绝。
4. 运行连接脚本并重复指定需要的 scope，例如：

```text
node <skill-dir>/scripts/connect.mjs --shop example.myshopify.com --credentials-file <file> --require-scope write_products --require-scope write_themes --report <workspace>/shopify-connection.json
```

报告应展示已授予的 scopes、该任务所需 scopes、缺少项；有令牌但未能验证店铺时不要声称已验证权限。权限缺失时，列出确切 scope、对应操作、需要用户完成的 Shopify 步骤。不要把提供 Client secret 当成授予全店权限。

`write_themes` 有两层限制：应用安装必须实际授予 scope；使用受限主题文件 mutation 的应用还可能需要 Shopify 对主题 API 的批准/豁免。scope 已有但 API 仍拒绝时，按具体错误和官方文档诊断，不能承诺自动突破平台限制。

官方资料：

- https://shopify.dev/docs/api/usage/access-scopes
- https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes
- https://shopify.dev/docs/api/admin-graphql/latest/queries/currentAppInstallation
- https://shopify.dev/docs/api/admin-graphql/latest/mutations/themeFilesUpsert
- https://shopify.dev/docs/api/admin-graphql/latest/mutations/productUpdate
