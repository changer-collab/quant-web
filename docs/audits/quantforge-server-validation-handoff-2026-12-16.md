# QuantForge 服务器内测交接

## 入口与登录

- 内测地址为 `https://quantforge.yaozhineng.com`。
- 内层服务只监听 `127.0.0.1`。现有 Caddy 处理 HTTPS 并反代到本机 `10988`。
- Caddy Basic Auth 用户名为 `quantforge-preview`。临时密码保存在本机 [验证凭据文件](</C:/Users/37588/AppData/Local/Temp/quantforge-validation.credentials.json>)，服务器副本位于 `/home/aistock/quantforge-validation/runtime/credentials.json`。两个文件权限为 600。不要提交或粘贴这两个文件。
- 域名 HTTPS、登录拦截、前端静态资源和 Worker 内部路径拦截均已核验。外部 `/api/internal/*` 返回 404。API 默认仅监听回环地址 `127.0.0.1:3002`，Worker 内部调用使用独立 Bearer Token。

## 部署版本和隔离

- 部署来源为 GitHub `changer-deploy-validation` 分支，提交 `f5c00c1`。该版本包含 Worker 研究采集游标改用 PUT 的修复，已部署并重启 Worker 验证。
- 程序、API 数据库、行情库、快照和运行日志均位于 `/home/aistock/quantforge-validation`。
- Aistock 服务、进程、配置、数据库与定时任务未改动。验证期间 Aistock 健康探针返回 HTTP 200。
- 目前运行单个 Worker。Worker 的 Git 同步间隔设置为 24 小时。

## 数据和实际回测

- 导入独立 QuantForge SQLite 的验证行情来自 Aistock 已核对结果。快照包含完整 2026 年 SSE 日历、70 个暖机与回测行情行、沪深 300 基准、涨跌停和复权因子。
- 回测区间为 2026-10-01 至 2026-12-15，暖机始于 2026-09-02。覆盖检查返回 49 个交易日，缺失行情和基准日期均为 0。
- 2026-12-16 因缺少已核验市场状态而被预检拒绝。回测没有越过该数据边界。
- 服务器行情库 SHA-256 为 `0dc4145620b8fc60a83bcf0fbdb7604067a16e982037e575f3349dc494f0ed15`。逐日行情、来源批次 ID、公告链接与哈希记录在服务器 `runtime/quantforge-validation-evidence.json`。
- 本次运行 ID 为 `43049ba9-42a5-41d2-8edb-64b128883e93`，任务 ID 为 `83fa1759-0dfc-4252-857e-d27a59e7beae`，报告 ID 为 `3eafcff7-f9be-4721-ab2f-cc839fbd19c1`，快照 ID 为 `cc83686c6f0676401783e13c865a2bdcae1e2edccb136b1e88a38fbc54208cc6`。共 49 个回放点，完成 1 笔交易。重复提交返回同一个任务，重读报告和快照哈希均通过。

## 验收记录

- 本机 `pnpm install --frozen-lockfile`、`pnpm exec turbo build --force` 通过，5 个 workspace 构建成功。
- 本机全量 `pnpm test` 通过，5 个 workspace 共 453 项测试通过，Worker 另有 4 项环境相关测试跳过。Python 回测、快照和撮合测试 28 项通过。
- 服务器 Node 为 v24.16.0，pnpm 为 9.15.0，Python 为 3.11.15。网页构建通过，API、Worker 与反代健康检查通过。
- 服务器 API 内部端点不带 Worker Token 返回 401，带有效 Token 返回 200。公网反代对 `/api/internal/*` 返回 404。
- API、Worker 和验证用 Caddy 作为独立前台目录进程运行，通过 SSH 断开后仍在运行。完整日志在 `runtime/logs/`。

## 查看和停服

```bash
cd /home/aistock/quantforge-validation/runtime
cat smoke-result.json
cat logs/api.log
cat logs/worker.log
```

停止时只操作 QuantForge 验证进程，不操作系统主 Caddy 或 Aistock 进程。

```bash
cd /home/aistock/quantforge-validation/runtime
for service in worker api caddy; do
  pid=$(cat "$service.pid")
  children=$(pgrep -P "$pid" || true)
  if [ -n "$children" ]; then kill $children; fi
  kill "$pid"
done
```

运行数据和凭据保留在隔离目录。清理该验证目录前先确认内测记录已不再需要。