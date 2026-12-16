# 🎲 超能大富翁 · RICH RALLY（3D 肉鸽卡牌大富翁 · 全栈版）

基于 **Three.js 实时 3D 卡通渲染（Cel-Shading） + Vite + Node.js / Express + SQLite（better-sqlite3） + WebSocket** 构建的 36 格肉鸽卡牌构筑大富翁全栈项目。

## ✨ 核心特性

- **实时 3D 卡通海港世界（Three.js）**
  - 内置 3 套可实时切换的 3D 主题世界：**🌅 落日海港**、**🌸 樱花游园**、**🌃 霓虹海湾**
  - 旋转摩天轮、漂浮动物热气球、摇曳椰树、漂浮帆船、3D 弹跳建筑（旗帜 → 小屋 → 别墅 → 金星摩天楼）与 3D 立体骰子
  - 支持 **俯瞰全景 / 英雄跟拍 / 高空战术** 三视角切换与鼠标拖拽旋转
- **36 格肉鸽卡牌构筑玩法**
  - **19 张可锻造强化（`+`）卡牌**：移动牌 / 策略牌 / 破坏牌，行动点连招驱动
  - **14 件核心流派遗物**：支持 **弃牌循环流 / 杠杆借贷流 / 强拆收购流 / 跑圈无限流 / 龟甲反伤地主流** 五大套路
  - **丰富功能格**：⚒️ 锻造炉（免费升级卡牌）、🏪 构筑店（买卡/买遗物/升级/删牌）、🎁 遗物亭、🏦 信贷银行（分红或杠杆贷款）
  - **胜负规则**：其余对手全部破产即获胜，每 5 回合触发物价上涨加速决胜
- **前后端联机与持久化服务**
  - **玩家档案与战绩**：自动记录胜场、最高总资产与奖励钻石
  - **云端存档 / 读档**：对局中随时保存完整 36 格棋盘、卡组与遗物进度到后端，标题页一键续玩
  - **富豪排行榜**：每局结束自动上报战绩并持久化排名
  - **WebSocket 实时联机大厅**：支持创建 6 位房间码、好友加入、房间实时聊天与同步开局

## 📁 目录结构

```text
rich-rally/
├── shared/
│   └── gameData.js        # 前后端共享配置（36格地图、19张卡牌、14件遗物、3套3D世界）
├── server/
│   ├── src/
│   │   ├── index.js       # Express REST API + WebSocket 服务 + 生产静态资源托管
│   │   ├── store.js       # SQLite 持久化数据库（better-sqlite3，WAL 模式，含 profiles / matches / cloud_saves 表）
│   │   ├── rooms.js       # WebSocket 实时联机房间管理器
│   │   └── smokeTest.js   # SQLite + REST + WebSocket 自动化冒烟测试
│   └── data/              # 运行时数据目录（自动生成 rich-rally.db）
└── client/
    ├── index.html         # 街机风 UI 入口
    ├── vite.config.js     # Vite 开发代理（/api & /ws -> :3001）
    └── src/
        ├── main.js        # 肉鸽大富翁状态机、HUD 与联机大厅交互
        ├── scene3d.js     # Three.js 3D 卡通场景、建筑与角色动画引擎
        ├── api.js         # REST & WebSocket 客户端封装
        ├── audio.js       # Web Audio 合成音效
        └── style.css      # 暗藏青 + 电光黄/青街机样式
```

## 🚀 快速启动

```bash
# 1. 安装根目录、后端、前端依赖
npm run install:all

# 2. 开发模式（同时启动后端 :3001 与前端 :5173，自动代理 /api 和 /ws）
npm run dev
```

打开浏览器访问：`http://localhost:5173`

### 生产构建与单端口运行

```bash
# 构建前端产物到 client/dist
npm run build

# 启动后端（自动托管 client/dist，单端口即可完整访问）
npm start
# 访问 http://localhost:3001
```

### 运行后端测试

```bash
npm run test:api
```

## 🔌 后端接口一览

| 接口 | 说明 |
| :--- | :--- |
| `GET /api/health` | 健康检查 |
| `GET /api/meta` | 获取共享地图/卡牌/遗物元信息 |
| `GET /api/profile/:name` | 获取或创建玩家档案及云存档状态 |
| `POST /api/matches` | 上报对局结果并更新档案与排行榜 |
| `GET /api/leaderboard` | 拉取富豪榜与近期高分对局 |
| `GET / PUT / DELETE /api/saves/:name` | 读取 / 保存 / 删除玩家云端存档 |
| `GET /api/rooms` | 查看公开联机房间列表 |
| `WS /ws` | 实时联机大厅（创建/加入房间、准备、聊天、同步开局） |
