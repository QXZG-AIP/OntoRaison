# 本体平台目标架构

> 交付「本体编辑器」与 Ontology API；默认无用户体系、无内置对话产品。  
> **整体结构**见 [`overall-architecture.html`](./overall-architecture.html)。  
> **开源边界**见 [`oss-architecture.html`](./oss-architecture.html)。

---

## 1. 设计目标

| 目标 | 做法 |
|---|---|
| 编辑器与 API **同仓维护** | 画布 / YAML / 校验、本体与数据源 CRUD |
| 可独立自托管 | 默认 SQLite，一条命令起 API + Web |

---

## 2. 核心组成

```mermaid
flowchart LR
  subgraph Platform["Ontology Platform"]
    Editor["编辑器<br/>Workspace / Graph / YAML"]
    CRUD["本体 / 数据源 API<br/>validate + revision"]
    Store[("SQLite 默认<br/>可选 MongoDB")]
  end

  Editor --> CRUD
  CRUD --> Store
```

| 组件 | 职责 |
|---|---|
| Ontology Web | 工作区、图编辑、YAML、数据源管理 |
| Ontology API | `/ontologies`、`/datasources`、校验、`expectedRevision` 乐观锁 |
| 存储 | 默认 `data/ontology.db`；`STORAGE_DRIVER=mongo` 时连外部 MongoDB |

用户登录、组织权限、对话界面等**不在本仓实现**。

---

## 3. 运行时部署

| 端口 / 服务 | 作用 |
|---|---|
| 3091 | Ontology Web（静态 SPA + 开发服务器） |
| 3088 | Ontology API |
| — | MongoDB 仅 `STORAGE_DRIVER=mongo` 时需要 |

```mermaid
flowchart TB
  User([用户]) --> Web["Ontology Web :3091"]
  Web --> API["Ontology API :3088"]
  API --> DB[("SQLite / MongoDB")]
```

鉴权与网络可达性由部署方在网关 / 反向代理层处理，见 `oss-architecture.html`。

---

## 4. 写库与 revision

智能体编辑、页面保存、导入及绑定各自在何时生成版本，见[本体从修改到生效（流程图）](./ontology-version-flow.md)。

```mermaid
flowchart LR
  Edit["保存 / 外部客户端写回"] --> V["校验 YAML"]
  V --> R{"expectedRevision<br/>匹配?"}
  R -->|是| W["写入 content<br/>revision+1"]
  R -->|否| C["409 冲突"]
```

原则：

1. **写库必须经 Ontology API**（校验 + `expectedRevision`）。
2. 编辑器在保存或检测到 `revision` 变化时重新加载草稿 / 画布。
3. 外部自动化客户端与人工编辑使用同一套 API 契约。

---

## 5. API 分工（本仓）

| 系统 | 职责 |
|---|---|
| Ontology API | 本体与数据源 CRUD、校验、revision、实例化回调等 |
| Ontology Web | 调用上述 HTTP API |

---

*实现以仓库代码为准。*
