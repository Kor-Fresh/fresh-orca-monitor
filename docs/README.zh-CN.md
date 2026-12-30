# Bot Monitor

[English](../README.md) · [한국어](README.ko.md) · 简体中文

无需切换聊天窗口，即可查看哪些机器人正在工作、最近的回复以及任务交接情况。你可以按团队整理卡片，按状态筛选机器人。

在 Orca 中打开 Bot Monitor 标签页，即可查看各个状态下的机器人数量。

![Orca 的 Bot Monitor 标签页显示各状态的机器人数量，下方是团队组织结构图和活动记录的标题](images/orca-workspace.png)

![按团队显示的任务状态，所有机器人卡片的回复均已折叠](images/overview.png)

**使用示例** — 团队组织结构图和任务分配示例均使用示例数据。发布协调机器人请一个机器人检查保存后输入的内容是否保留，请另一个检查窄屏上能否看到所有按钮。两项检查均在进行中。沿着箭头就能看出每项任务分配到了哪张卡片。

![两条箭头从发布协调机器人指向分别检查保存后输入内容是否保留和窄屏按钮是否可见的两个机器人。两项检查均在进行中，三张卡片的消息均已展开。](images/workflow.png)

## 安装与打开

请在 Windows 上使用 Orca 桌面版 1.4.326 或更高版本和本地 Orca CLI。如有需要，请启用 **Settings → Plugins → Turn on plugins**。

在 [GitHub 发布页](https://github.com/Kor-Fresh/fresh-orca-monitor/releases) 打开所需版本，将 `v0.9.0` 替换为完整的版本标签。也可以用该版本的独立发布页 URL 替换 `Kor-Fresh/fresh-orca-monitor@v0.9.0`。

```sh
orca plugin install Kor-Fresh/fresh-orca-monitor@v0.9.0
```

首次安装 `trusted-worker` 时，`approval_required` 是正常的授权提示，Orca 会在将插件文件写入安装位置前请求授权。该工作进程以当前用户的权限运行。请核对发布者、版本、权限和源代码。仅在信任该版本时，才原样重新执行 CLI 刚刚显示的含 `--approve` 的命令。请勿分享指纹或授权值，也不要预设固定的授权值。

在以下命令的输出中找到 **Bot Monitor**，确认其 `status` 为 `running` 或 `idle`，并复制对应的 `pluginKey`。

```sh
orca plugin list --json
```

打开桌面工作区，将 `PLUGIN_KEY` 替换为复制的值，运行以下命令即可打开右侧面板。

```sh
orca plugin open PLUGIN_KEY
```

## 检查更新

启用自动检查后，插件会通过 GitHub 公共 API 查询 `Kor-Fresh/fresh-orca-monitor` 的最新正式版本、标签、提交和插件清单。插件不会自动安装更新。

请先查看发布内容和权限。仅在同意更新后，才复制并手动执行面板显示的 `orca plugin install` 命令。该命令通过 `--ref` 指定具体提交。你是否选择安装与 Orca 的权限审批是两回事。若来源相同且未新增权限，CLI 可能沿用原有授权。

## 隐私与自动检测的局限

- **读取范围** — 插件通过 `agent:read` 和 `workspace:read` 读取当前工作区及其中的智能体。它还通过本地 CLI 读取本机各工作区的机器人、智能体、聊天预览和最多 300 条完整的收件箱记录。
- **屏幕显示** — 每张卡片最多显示三条去重后的回复预览。折叠卡片只会隐藏消息，读取仍会继续。敏感内容可能未被遮盖，共享屏幕前请检查面板。
- **本地存储** — 插件在本机保存团队、卡片顺序、负责人设置和折叠状态。可选的任务分配记录只保存元数据。插件不会将消息正文写入磁盘。
- **自动检测** — 首次向 Run 发送请求时，可能需要等到匹配的回复或发送凭据能确认接收方后才会显示连线。会话难以区分、任务耗时过短或启动延迟时，插件可能无法检测到活动。
