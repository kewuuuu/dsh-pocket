# dsh-pocket · 进度

> 把 DeepSeek Harness 装进你的口袋：手机扫码同步访问电脑上的 DSH（局域网 + 公网）。

## 已定的决策

- 2026-11-12：在 Pocket 认证通过后，把公网 transport 的 `/remote/api/` 和 `/remote/sidebar/api/` 路径转到本地 Host 的对应 API。HTTP 与 WebSocket 共用处理；保留请求方法、body、query 和原有认证，避免改动宿主 transport 或禁用翻译插件。
- 只兼容已确认的 API 前缀；普通 API、其他 remote 路由、query 内的 URL 保持原样。

## 当前进度

- 已修复公网入口 `@deepseek-ai/dsh-experimental-client-ui-cot-translation` 激活失败。旧代码在公网 Host 下向 `/remote/api/cotTranslation/limits` 请求并得到 405，导致整个 Web boot 报错。
- 新增 `test/remote-api.test.js`：验证公网 POST/query、侧栏设置、路由边界、未登录 HTTP/WS 拒绝和认证后 WS 数据收发。
- 验证：相关代理/认证/polyfill/transport 测试 52 项通过；最终全量 204 项，199 通过、5 失败。5 项均在未修改的代码上复现，没有新增失败：download 测试遇 Node runner 的 `Unable to deserialize cloned data due to invalid or unsupported version.`，4 项 tunnel-args 测试在 Windows 执行无扩展名的假 cloudflared 时 ENOENT。
- 已备份并更新 pack-test 当前安装的 `node_modules/dsh-pocket/lib/proxy.mjs`，通过 Launcher 重启套件。重启后确认运行中的源文件与项目一致，并在 390×844 手机视口、公网域名映射本机的浏览器中复核：界面完整打开，无 Failed to load plugins，翻译初始化返回 200，未再出现 405。
- 真实 HTTPS 隧道另做了验证，但本机浏览器在 50 秒预算内未完成导航，不能据此宣称真实外网端到端通过；映射域名测试与真实隧道测试已分别记录。
- 修复前安装文件备份：D:/engine/DSH/Workspace/_cache/pocket-proxy-before-remote-api-20261112.mjs。
- 历史工作：2026-10-29 已修复移动端抽屉层级与触屏交互。

## 下一步

- 本地修复已应用；后续如需分发，发布包含该修复的新版本。升级或重装时使用包含此提交的源码。
- 后续独立处理 Windows 测试夹具和 Node runner 兼容问题；本次未改动下载、隧道或 PIN 配置。

## 坑 / 验证注意

- 模拟公网 Host 必须用 node:http.request 或浏览器 DNS 映射；Node fetch 会忽略自定义 Host，不能据此验证公网分支。
- 本机/loopback 正常并不能证明公网分支正常；必须检查公网页面的 transport API 路径。
- 执行验证使用 D:/engine/DSH/test/ 下的普通完整性副本，验证后清理。诊断脚本和测试记录留在 Workspace/_cache/。
