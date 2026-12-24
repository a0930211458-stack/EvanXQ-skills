import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const messages = {
  MISSING_SHOP: '需要目标店铺的 myshopify.com 域名。',
  INVALID_SHOP: '店铺必须是合法 myshopify.com 域名、店铺短名或 Shopify 后台店铺地址。',
  MISSING_CREDENTIALS: '需要 Client ID 与 Client secret，或现有 Admin API access token。',
  MASKED_CREDENTIAL: '凭证含有遮盖符或占位符，请提供完整凭证。',
  CREDENTIAL_FILE_ERROR: '无法读取凭证文件，请检查路径与读取权限。',
  CREDENTIAL_FORMAT: '凭证格式无效；请使用 JSON、dotenv 或带标签的文本。',
  INVALID_ARGUMENT: '命令参数无效，请运行 --help。',
  RUNTIME_UNSUPPORTED: '需要 Node 22 或更新版本。',
  INVALID_CLIENT: 'Shopify 拒绝应用凭证；核对 Client ID、secret 是否配对或已轮换。',
  APP_NOT_INSTALLED: '应用尚未在目标店铺安装，请完成 Shopify 安装授权。',
  SHOP_NOT_PERMITTED: '应用不能访问该店铺；核对安装、组织关系及是否需要 OAuth。',
  SHOP_UNAVAILABLE: 'Shopify 返回 HTTP 402（店铺冻结），请店主登录 Shopify 后台核对账单并恢复店铺状态。',
  AUTH_REJECTED: 'Shopify 拒绝认证；核对应用安装、凭证和 client credentials 适用条件。',
  UNAUTHORIZED: '令牌无效或已失效，请更新凭证或完成安装授权。',
  DNS_ERROR: '无法解析目标域名，请检查域名和网络。',
  TIMEOUT: '连接超时，请检查网络权限、代理与店铺域名。',
  TLS_ERROR: 'TLS 证书验证失败，请检查可信 CA 配置；不要关闭证书校验。',
  NETWORK_ERROR: '网络连接失败，请检查执行平台网络权限和已有代理。',
  REDIRECT_BLOCKED: '目标返回重定向，已停止以免向其他地址发送凭证。',
  SHOP_MISMATCH: 'API 返回的店铺与指定域名不同，已停止后续操作。',
  MISSING_SCOPES: '已连接，但缺少当前任务要求的授权范围。',
  GRAPHQL_ERROR: 'Shopify GraphQL 查询失败，请检查 API 版本与查询权限。',
  API_ERROR: 'Shopify API 返回异常，未能确认连接。',
  REPORT_WRITE_ERROR: '无法保存不含密钥的连接报告，请检查报告路径与写入权限。',
};

export class ConnectionError extends Error {
  constructor(code, status) {
    super(messages[code] ?? messages.API_ERROR);
    this.name = 'ConnectionError';
    this.code = code;
    if (Number.isInteger(status)) this.status = status;
  }
}
const fail = (code, status) => { throw new ConnectionError(code, status); };

export function normalizeShop(input) {
  if (!input || typeof input !== 'string') fail('MISSING_SHOP');
  let value = input.trim().toLowerCase();
  if (!value) fail('MISSING_SHOP');
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)) value += '.myshopify.com';
  if (!value.includes('://')) value = 'https://' + value;
  let u;
  try { u = new URL(value); } catch { fail('INVALID_SHOP'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash) fail('INVALID_SHOP');
  if (u.hostname === 'admin.shopify.com') {
    const m = /^\/store\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\/.*)?$/.exec(u.pathname);
    if (!m) fail('INVALID_SHOP');
    return m[1] + '.myshopify.com';
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/.test(u.hostname)) fail('INVALID_SHOP');
  if (!['', '/', '/admin', '/admin/'].includes(u.pathname)) fail('INVALID_SHOP');
  return u.hostname;
}

const aliases = {
  shop: 'shop', shopdomain: 'shop', shopifyshop: 'shop', shopifydomain: 'shop', 店铺域名: 'shop',
  clientid: 'clientId', shopifyclientid: 'clientId', 客户端id: 'clientId',
  clientsecret: 'clientSecret', shopifyclientsecret: 'clientSecret', 客户端密钥: 'clientSecret',
  accesstoken: 'accessToken', shopifyaccesstoken: 'accessToken', 访问令牌: 'accessToken',
};
function fromObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('CREDENTIAL_FORMAT');
  const result = {};
  for (const [k, v] of Object.entries(obj)) {
    const field = aliases[k.toLowerCase().replace(/[\s_-]/g, '')];
    if (field && typeof v === 'string') result[field] = v.trim();
  }
  return result;
}
export function parseCredentials(input) {
  const value = input.replace(/^\uFEFF/, '').trim();
  if (value.startsWith('{')) {
    try { return fromObject(JSON.parse(value)); } catch { fail('CREDENTIAL_FORMAT'); }
  }
  const obj = {};
  for (const line of value.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const m = /^\s*(?:export\s+)?([^=:：]+?)\s*[=:：]\s*(.*?)\s*$/.exec(line);
    if (!m) fail('CREDENTIAL_FORMAT');
    let v = m[2];
    if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1);
    obj[m[1]] = v;
  }
  return fromObject(obj);
}
export async function loadCredentials({ file, env = process.env, input } = {}) {
  const result = fromObject(env);
  if (file) {
    let content;
    try { content = await readFile(file, 'utf8'); } catch { fail('CREDENTIAL_FILE_ERROR'); }
    Object.assign(result, parseCredentials(content));
  }
  if (input !== undefined) Object.assign(result, parseCredentials(input));
  return result;
}

export function defaultApiVersion(now = new Date()) {
  return `${now.getUTCFullYear()}-${String(Math.floor(now.getUTCMonth() / 3) * 3 + 1).padStart(2, '0')}`;
}
export function doctor() {
  return { nodeVersion: process.versions.node, supported: Number(process.versions.node.split('.')[0]) >= 22,
    platform: process.platform, architecture: process.arch, executable: process.execPath,
    proxyConfigured: Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy),
    envProxyEnabled: process.env.NODE_USE_ENV_PROXY === '1' };
}

function transportError(error) {
  if (error instanceof ConnectionError) return error;
  const code = error?.cause?.code ?? error?.code ?? '';
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return new ConnectionError('DNS_ERROR');
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || /TIMEOUT/.test(code)) return new ConnectionError('TIMEOUT');
  if (/CERT|TLS|SSL|SELF_SIGNED/.test(code)) return new ConnectionError('TLS_ERROR');
  return new ConnectionError('NETWORK_ERROR');
}
function authError(body, status) {
  // Inspect server diagnostics only for classification; never return raw messages.
  const hint = JSON.stringify(body ?? {}).toLowerCase();
  if (/not.installed|app_not_installed/.test(hint)) return new ConnectionError('APP_NOT_INSTALLED', status);
  if (/same.organization|not.permitted|not.allowed|not.authorized.for|shop_not_permitted/.test(hint)) return new ConnectionError('SHOP_NOT_PERMITTED', status);
  if (/invalid_client|invalid.client|client.secret|client_id/.test(hint)) return new ConnectionError('INVALID_CLIENT', status);
  return new ConnectionError('AUTH_REJECTED', status);
}

export async function connectShopify({ shop, credentials = {}, apiVersion = defaultApiVersion(), requiredScopes = [],
  fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 30000 } = {}) {
  const domain = normalizeShop(shop || credentials.shop);
  if (!/^\d{4}-(01|04|07|10)$/.test(apiVersion) || !Array.isArray(requiredScopes) ||
      requiredScopes.some(s => !/^(read|write)_[a-z0-9_]+$/.test(s))) fail('INVALID_ARGUMENT');
  const { clientId, clientSecret, accessToken } = credentials;
  if (!accessToken && !(clientId && clientSecret)) fail('MISSING_CREDENTIALS');
  for (const value of [clientId, clientSecret, accessToken].filter(Boolean)) {
    if (/[\s*•…<>]/.test(value) || /^(redacted|masked|your[_-].*|replace[_-].*)$/i.test(value)) fail('MASKED_CREDENTIAL');
  }
  let token = accessToken;
  let expiresAt = accessToken ? Infinity : 0;
  let tokenObtained = false;
  let method = accessToken ? 'existing_access_token' : 'client_credentials';
  let actualVersion = apiVersion;
  const canRefresh = Boolean(clientId && clientSecret);
  async function send(path, options) {
    let response;
    try {
      response = await fetchImpl(`https://${domain}${path}`, { ...options, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) { throw transportError(e); }
    if (response.status >= 300 && response.status < 400) fail('REDIRECT_BLOCKED', response.status);
    let body;
    try { body = await response.json(); } catch { fail('API_ERROR', response.status); }
    return { response, body };
  }
  async function refresh() {
    if (!canRefresh) fail('UNAUTHORIZED');
    const { response, body } = await send('/admin/oauth/access_token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString(),
    });
    if (!response.ok || typeof body?.access_token !== 'string' || !body.access_token) throw authError(body, response.status);
    token = body.access_token;
    const ttl = Number(body.expires_in);
    expiresAt = Number.isFinite(ttl) && ttl > 0 ? now() + ttl * 1000 : now() + 60000;
    tokenObtained = true;
    method = 'client_credentials';
  }
  async function request(query, variables = {}) {
    if (typeof query !== 'string') fail('INVALID_ARGUMENT');
    if (!token || expiresAt <= now() + 30000) await refresh();
    for (let attempt = 0; attempt < 2; attempt++) {
      const { response, body } = await send(`/admin/api/${apiVersion}/graphql.json`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query, variables }),
      });
      if (response.status === 401) {
        if (attempt === 0 && canRefresh) { await refresh(); continue; }
        fail('UNAUTHORIZED', 401);
      }
      if (response.status === 403) fail('SHOP_NOT_PERMITTED', 403);
      if (response.status === 402) fail('SHOP_UNAVAILABLE', 402);
      if (!response.ok) fail('API_ERROR', response.status);
      actualVersion = response.headers.get('x-shopify-api-version') || apiVersion;
      if (body?.errors?.length || !body?.data) fail('GRAPHQL_ERROR');
      return body.data;
    }
  }
  let data;
  try {
    data = await request('query StoreConnectionIdentity { shop { id name myshopifyDomain currencyCode } currentAppInstallation { accessScopes { handle } } }');
  } catch (error) {
    if (error instanceof ConnectionError) error.tokenObtained = tokenObtained;
    throw error;
  }
  if (!data.shop?.id || !data.shop?.myshopifyDomain) fail('API_ERROR');
  if (data.shop.myshopifyDomain.toLowerCase() !== domain) fail('SHOP_MISMATCH');
  if (!Array.isArray(data.currentAppInstallation?.accessScopes)) fail('API_ERROR');
  const scopes = [...new Set(data.currentAppInstallation.accessScopes.map(s => s.handle).filter(s => typeof s === 'string'))].sort();
  // Shopify write scopes include their matching read capabilities.
  const missingScopes = [...new Set(requiredScopes)].filter(s => !scopes.includes(s) &&
    !(s.startsWith('read_') && scopes.includes('write_' + s.slice(5))));
  const report = { connected: true, readyForRequestedWork: missingScopes.length === 0,
    verifiedAt: new Date(now()).toISOString(), shop: { id: data.shop.id, name: data.shop.name,
      domain: data.shop.myshopifyDomain, currency: data.shop.currencyCode },
    authentication: { method, tokenExpiresAt: Number.isFinite(expiresAt) ? new Date(expiresAt).toISOString() : null },
    apiVersionRequested: apiVersion, apiVersionServed: actualVersion, scopes, requiredScopes, missingScopes };
  if (missingScopes.length) report.error = { code: 'MISSING_SCOPES', message: messages.MISSING_SCOPES };
  // Do not expose the token through enumerable session fields.
  return { report, request };
}

function parseArgs(argv) {
  const result = { requiredScopes: [] };
  const keys = { '--shop': 'shop', '--credentials-file': 'file', '--report': 'report', '--api-version': 'apiVersion' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (['--help', '--doctor', '--stdin'].includes(key)) result[key.slice(2)] = true;
    else if (key === '--require-scope') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) fail('INVALID_ARGUMENT');
      result.requiredScopes.push(argv[++i]);
    } else if (keys[key]) {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) fail('INVALID_ARGUMENT');
      result[keys[key]] = argv[++i];
    } else fail('INVALID_ARGUMENT');
  }
  return result;
}
export async function main(argv = process.argv.slice(2)) {
  let args;
  let report;
  let code = 1;
  try {
    args = parseArgs(argv);
    if (args.help) {
      console.log('node connect.mjs --shop example.myshopify.com --credentials-file <file> [--report <json>] [--require-scope write_products] [--api-version YYYY-MM]\nCredentials may also come from SHOPIFY_* environment variables or --stdin JSON. --doctor checks runtime only.');
      return 0;
    }
    const runtime = doctor();
    if (args.doctor) { console.log(JSON.stringify(runtime, null, 2)); return runtime.supported ? 0 : 1; }
    if (!runtime.supported) fail('RUNTIME_UNSUPPORTED');
    let input;
    if (args.stdin) { input = ''; for await (const chunk of process.stdin) input += chunk; }
    const credentials = await loadCredentials({ file: args.file, input });
    const session = await connectShopify({ shop: args.shop, credentials, apiVersion: args.apiVersion, requiredScopes: args.requiredScopes });
    report = session.report;
    code = report.readyForRequestedWork ? 0 : 2;
  } catch (error) {
    const safe = error instanceof ConnectionError ? error : new ConnectionError('API_ERROR');
    report = { connected: false, readyForRequestedWork: false, verifiedAt: new Date().toISOString(),
      ...(safe.tokenObtained ? { authentication: { method: 'client_credentials', tokenObtained: true }, stage: 'verify_store' } : {}),
      error: { code: safe.code, message: safe.message, ...(safe.status ? { httpStatus: safe.status } : {}) } };
  }
  if (args?.report) {
    try { await writeFile(args.report, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 }); }
    catch { console.log(JSON.stringify({ ...report, reportError: { code: 'REPORT_WRITE_ERROR', message: messages.REPORT_WRITE_ERROR } }, null, 2)); return 1; }
  }
  console.log(JSON.stringify(report, null, 2));
  return code;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main();
