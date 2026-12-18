# AGENTS.md

## 常用命令

```bash
npm run install:all   # 安装根目录、server、client 依赖
npm run dev           # 后端 :3001 + 前端 :5173
npm run build         # 构建前端到 client/dist
npm run test:api      # 后端冒烟测试
```

## 部署

线上部署在 `txy`（本机 `~/.ssh/config` 里的 SSH 别名，用户 `ubuntu`）。

- 服务器仓库路径：`/opt/app/rich-rally`
- 运行方式：`docker compose`，容器 `rich-rally`（应用）和 `game-hub`（nginx 网关，对外端口 `8998`）
- 依赖外部 Docker 网络 `rummikub_default`（由 Rummikub 项目创建）

服务器连不上 GitHub，不能在服务器上 `git pull origin`。用 git bundle 传代码：

```bash
# 1. 本地：先提交并推送到 origin/main，然后把服务器缺的提交打包
OLD=$(ssh txy 'git -C /opt/app/rich-rally rev-parse HEAD')
git bundle create /tmp/rr.bundle "$OLD"..main
scp /tmp/rr.bundle txy:/tmp/rr.bundle

# 2. 服务器：快进合并并重建应用容器
ssh txy 'set -e
  cd /opt/app/rich-rally
  git pull --ff-only /tmp/rr.bundle main
  docker compose up -d --build rich-rally'

# 3. 验证
ssh txy 'docker ps --filter name=rich-rally --format "{{.Names}}\t{{.Status}}"
  curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8998/'
```

注意：

- 远程命令用 `set -e`，不要在 `git pull` 后面接管道再 `&&`，否则拉取失败也会继续构建。
- 重建 `rich-rally` 容器会断开正在进行的联机房间。
- 只改了 `gateway/` 下的 nginx 配置或门户页时，改为重启 `game-hub`：`docker compose restart game-hub`。
- 数据库在 Docker 卷 `rich_rally_data` 里，重建容器不会丢数据。
