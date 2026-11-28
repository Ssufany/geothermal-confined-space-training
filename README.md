# 地热井下有限空间培训游戏

基于 **Vite + TypeScript + Three.js + React** 的浏览器 3D 培训游戏。最小可玩版包含第 5 关“气体检测”和第 7 关“应急救援”，可从首页连续玩到成绩单。

## 已实现

- 低多边形第三人称 3D 地热站、阀门井、防爆风机、三脚架、报警点和角色。
- 上层、中层、下层独立气体模型；通风后各层读数逐步变化。
- 氧气、硫化氢、一氧化碳、二氧化碳和可燃气读数及安全判定。
- 暴露累积、生命值和“正常／轻度／中度／重度／意识丧失”症状。
- 第 5 关：启动风机 → 完整通风 → 井外三层采样 → 合格判定 → 记录作业票。
- 第 7 关：阻止盲目施救 → 呼救报警 → 三脚架非进入式救援 → 判断伤员 → 简化 CPR。
- 错误操作扣分、事故复盘、本关重试、暂停、静音和本地最佳成绩。
- 中文成绩单、逐关得分、错误纠正、CSV 导出。
- 键盘、鼠标和手机虚拟摇杆操作；手机界面自适应。

## 启动

建议 Windows 11 + PowerShell，Node.js 22 或更高版本。本次验证环境为 Node.js 24.21.0、npm 11.12.1。

在项目目录执行：

```powershell
cd "C:\Users\Administrator\Documents\Kimi\Workspaces\工作\app"
npm install
npm run dev -- --host 127.0.0.1 --port 7100
```

看到 Vite 的 Local 地址后，用浏览器打开：

```text
http://127.0.0.1:7100/
```

停止服务：在运行命令的 PowerShell 窗口按 `Ctrl+C`。

源码包不包含 `node_modules`，解压后必须先执行 `npm install`。依赖安装需要访问 npm；安装完成后，游戏运行不请求外部字体、图片、音频或后端接口，国内网络可直接游玩。

## 操作

| 操作 | 电脑 | 手机 |
|---|---|---|
| 移动 | `WASD` 或方向键 | 左下角虚拟摇杆 |
| 旋转视角 | 在 3D 画面按住并拖动 | 在 3D 画面按住并拖动 |
| 设备／人员交互 | 靠近后按 `E`，或点击交互按钮 | 靠近后点击右下角“交互” |
| 暂停／继续 | `Esc` 或右上角暂停按钮 | 右上角暂停按钮 |
| CPR 按压 | 点击“按压”或按空格 | 点击“按压” |
| 面板操作 | 鼠标点击 | 触控点击 |

正常流程：首页点击“开始培训” → 完成第 5 关 → 进入第 7 关 → 查看成绩报告。首页也可点击“单独演练应急救援”；此时第 5 关成绩显示“未培训”。

## 构建与预览

```powershell
npm run build
npm run preview -- --host 127.0.0.1 --port 7100
```

生产文件输出到 `dist/`。这是纯前端静态应用，可部署到普通静态网站服务器；部署子路径时保留 `vite.config.ts` 中的 `base: "./"`。

## 数据配置

培训内容数据集中在 `src/data/`：

| 文件 | 内容 |
|---|---|
| `thresholds.json` | 三层气体初始值、通风目标值、判定阈值、健康参数、通风及救援时限 |
| `levels/05-gas.json` | 第 5 关目标、操作文案、反馈和扣分值 |
| `levels/07-rescue.json` | 第 7 关目标、操作文案、反馈和扣分值 |
| `knowledge-cards.json` | 分层检测、嗅觉误区、盲目施救和 CPR 纠正知识 |
| `equipment.json` | 装备与检查要点；当前 MVP 作为后续装备选择环节的数据准备 |

修改 JSON 后重新启动开发服务或重新构建。界面通用按钮文字和 3D 场景几何样式分别位于 `src/pages/Home.tsx`、`src/game/scene.ts`。

**安全边界：** 默认阈值只是教学参数，正式用于企业培训前必须由安全部门按公司制度和适用标准审核。`ventilationSeconds` 默认 6 秒是游戏节奏压缩，不代表现场只需通风 6 秒。`detectionValidMinutes` 当前是保留配置，MVP 尚未实现检测 30 分钟有效期倒计时。气体、健康和 CPR 均为简化教学模型，不能替代真实仪器、作业票制度、现场处置方案或线下急救培训。

## 评分与保存

- 每次完整培训从 100 分开始，错误操作按关卡 JSON 中的配置扣分。
- 第 5 关完成后分数带入第 7 关；重试当前关会恢复到本关起点分数。
- 单独救援只记录第 7 关，第 5 关不计为已完成。
- 成绩保存在浏览器 `localStorage`，键名为 `game.trainingReport` 和 `game.trainingBestScore`。
- 本地成绩不会跨浏览器或跨设备同步；清除浏览器数据会丢失。
- CSV 由浏览器直接生成，不会上传成绩。

## 验收

首次运行浏览器验收前安装 Playwright Chromium：

```powershell
npx playwright install chromium
```

一条命令执行类型检查、ESLint、单元测试、生产构建和两套浏览器验收：

```powershell
npm run verify:all
```

也可分别执行：

```powershell
npm run check
npm run lint
npm run test
npm run build
npm run verify
npm run verify:training
```

`verify:training` 覆盖完整两关通关、事故失败与重试、单独救援成绩、CSV、localStorage 和 390 × 844 手机模拟视口中的摇杆输入。截图写入 `verification-shots/`，属于验收过程文件，可删除。

无头浏览器可能使用 SwiftShader 软件渲染，只能证明渲染与交互逻辑可运行，不能据此承诺真实 GPU 帧率；真实手机触控和性能仍应在目标设备上复测。

## 目录

```text
app/
├─ src/
│  ├─ data/                 # 培训 JSON 数据
│  ├─ game/
│  │  ├─ systems/           # 气体、健康、评分及单元测试
│  │  ├─ controller.ts      # 两关流程状态机
│  │  ├─ scene.ts           # Three.js 场景与角色
│  │  ├─ input.ts           # 键鼠输入
│  │  └─ boot.ts            # 游戏启动与状态订阅
│  ├─ pages/Home.tsx        # 中文界面与手机控制
│  └─ index.css             # 桌面／手机样式
├─ scripts/                 # 构建输出与 Playwright 验收
├─ eslint.config.js
├─ package.json
└─ vite.config.ts
```

## MVP 边界

未实现大纲中的其他关卡、正式装备选择计分、账号体系、联网排行榜、真实检测仪器联动和企业后台。当前版本没有公开发布配置。
