# 流媒体解锁检测

Surge 信息面板。每行显示一个服务、两字母地区代码和本次请求指定的策略。未解锁排最前，接着是 `N/A`，已解锁排最后。同一状态按参数顺序排列。

```text
流媒体解锁检测
上次检测 2026-12-22 14:05:08
Netflix  未解锁  [Proxies]
Claude  N/A  [AI]
YouTube  已解锁 HK  [Proxies]
ChatGPT  已解锁 US  [AI]
TikTok  已解锁 JP  [TikTok → Tokyo]
```

## 安装

1. 建议使用 Surge iOS 6.0 或 Mac 6.11 及以上版本，以支持外部节点标识和临时避让列表。确认当前配置包含 `Proxies` 和 `AI` 策略组，名称不同可在模块参数中修改。
2. 在 Surge 的「模块」中选择从 URL 安装，粘贴下方地址，启用模块并允许脚本运行。

   [StreamPanel.sgmodule](https://raw.githubusercontent.com/bouldermf38-collab/surge-stream-panel/main/StreamPanel.sgmodule)

   ```text
   https://raw.githubusercontent.com/bouldermf38-collab/surge-stream-panel/main/StreamPanel.sgmodule
   ```

3. 在 iOS 策略选择页或 Mac 的 Panels 菜单打开面板，点刷新按钮立即检测。上次检测时间使用设备本地时间。更新间隔为 3600 秒，Surge 在打开对应界面时检查是否到期，后台不会按整点强制唤醒。

## 模块参数

在模块详情中编辑参数，保存后手动刷新。参数名区分大小写。

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `services` | 下表全部 12 项 | 用竖线分隔，保留服务名里的空格和加号。忽略大小写、重复项及未知项。留空选全部。 |
| `proxy` | `Proxies` | 普通服务的策略组，也是 TikTok 需要排除的组。 |
| `ai` | `AI` | ChatGPT、Claude、Gemini 及其地区请求使用的策略组。 |
| `tiktok` | `auto` | 自动选择，也可指定一个候选组或节点的完整名称。 |

例如，想只测四项，在 `services` 中填入 `Netflix|Disney+|ChatGPT|TikTok`。策略名称按 Surge 配置原样填写。请避免在参数值中使用 `~`、双引号、换行和逗号。

**TikTok 的选路** 先递归排除 `proxy` 组的所有成员，再排除内置策略和 Surge 标记为避让的节点。自动模式优先从名为 `TikTok` 的组中取合格节点，其余按本地策略列表顺序候选。指定候选组时仅在该组内选择。直接用 TikTok 请求验证连通性，失败优先换第二个候选，只有一个则原节点重试。明确的地区限制会保留为「未解锁」。

方括号显示传给 Surge 的组名。TikTok 直接指定节点，显示来源组和节点或单独的节点名。自动组的最终出口由 Surge 决定。节点排除按配置名和外部标识执行，无法识别不同名称背后是否为同一服务器。无法确认排除范围、没有合格节点、缺少策略组时显示 `N/A` 和「未发出」，脚本不会自行转直连。若 `Proxies` 已覆盖所有节点，需要在该组以外保留独立节点供 TikTok 使用。

## 如何读结果

绿色表示每项都有解锁地区，橙色表示至少一项明确受限，灰色表示有未知项且没有明确受限项。公开页面只反映当前网络下的匿名地区可用性。账号归属、付费权限、完整片库、实际播放和登录后对话能力仍需在相应应用中确认。

| 服务名 | 检测依据 |
| --- | --- |
| YouTube | Premium 页面、地区限制提示及 GL 字段 |
| Netflix | 非自制剧《绝命毒师》片页的可用性与市场。单片下架也可能显示未解锁 |
| Disney+ | 访问地区和该市场的本地推广配置 |
| Apple TV+ | Apple TV 页面中的订阅频道与 storefront。商店可能回退到默认地区 |
| Prime Video | 首页的服务限制标志与 currentTerritory |
| HBO Max | 站点响应中的国家代码与可用市场、附属地区映射 |
| Spotify | Premium 页面返回的市场 |
| ChatGPT | 首页与同域 Cloudflare trace 的 loc |
| Claude | 入口页或登录跳转与同域 Cloudflare trace 的 loc |
| Gemini | 网页应用与 Google 偏好设置页中的国家字段 |
| TikTok | Explore 页网页应用上下文的地区 |
| Twitch | 首页响应中的 twitch.lohp.countryCode |

AI 检测同时检查常见受限地区，参考 [OpenAI](https://help.openai.com/en/articles/7947663-chatgpt-supported-countries)、[Anthropic](https://www.anthropic.com/legal/supported-regions) 和 [Google](https://support.google.com/gemini/answer/13575153?hl=en) 的公开范围。地区规则和页面字段可能变化。使用负载均衡组时，同组的两个请求可能经不同出口，建议选择固定出口复测。

各服务并行运行，每个请求限时 2 秒，每项每轮最多等待约 2.1 秒。连接错误、限流、人机验证或缺少判断字段时重试一次，仍无法判断则显示 `N/A`。脚本启动后约 4.65 秒汇总已完成的结果，模块超时设为 5 秒。首次下载脚本、系统调度和界面渲染时间在脚本控制范围之外。

## 隐私和验证

无需 MITM、证书、账号、密钥或开启外部 HTTP API 监听。脚本只通过 Surge 内置接口读取选路所需的本地策略信息，向所选服务发出匿名 HTTPS 检测请求。禁用自动 Cookie 处理，仅在内存中解析必要响应字段。无遥测、持久化、日志上传或第三方查 IP 服务。目标站点会像正常访问一样看到出口 IP。Surge 自身会缓存上次面板结果。安装与更新从 GitHub Raw 下载模块和脚本。

在仓库根目录用 Node.js 20 或更新版本执行以下命令，无需安装依赖。

```sh
node --check stream-panel.js
node --test verify.cjs
```

离线测试检查模块头、参数占位符、面板和脚本绑定、策略选择、12 项解析、排序、颜色、重试和超时。测试使用模拟的 Surge 接口与时钟，真机效果以设备为准。

Surge 文档见[信息面板](https://manual.nssurge.com/tools/panel.html)、[模块参数](https://manual.nssurge.com/profile/module.html)、[脚本接口](https://manual.nssurge.com/scripting/api.html)和[策略查询](https://manual.nssurge.com/tools/http-api.html)。
