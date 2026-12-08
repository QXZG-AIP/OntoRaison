# 本体与绑定的执行快照

用于将平台中已选定的本体与 binding 固定为后续执行输入。保留原有 YAML 格式，文档归属仍由 `ontologyId` 关联，模型匹配仍由 `boundOntology`、`boundOntologyVersion` 表达；具体修订和全文摘要记录在快照清单中。

## 前置条件

- 本体、binding 已保存，用户已明确选定两个 ID 和各自 revision。先通过 REST 读取全文并核对；不要用本体 revision 代替 binding revision。
- 配对校验使用本仓库的 `aol-validate`（或库 API `validatePair`）。`python -c 'from aol_validator import validate_pair'` 仅在与上游 Python 包对齐的环境中适用；本仓默认用 Node 工具链。
- API 根地址按部署配置解析；经 gateway 时为 **`{gateway}/ontology-platform/api`**（去掉尾部 `/`）。公共目录由部署提供，选择新的快照目录，不覆盖现有目录或原始交付文件。

## 准备、确认与执行前复核

以下 ID、revision、路径和摘要均为示例，执行时替换为本次实际值。

1. **拉取选定 revision 的全文**（示例）：

```sh
curl -sS "$BASE/api/ontologies/<ontologyId>?revision=<ontologyRevision>"
curl -sS "$BASE/api/ontologies/<ontologyId>/bindings?revision=<bindingRevision>"
```

2. **写入工作目录**并运行配对校验：

```sh
aol-validate --pair ontology.aol.yaml binding.aol.binding.yaml
```

prepare 只接受当前服务端仍可读取的选定 revision，不自动切换最新版。显式配对运行 schema 与语义校验；在保存清单前再次核对 revision 与全文摘要，发现变化即停止。ERROR 阻断，WARNING 按原校验规则保留并展示。

成功时目录包含：

```text
snapshot-run-01/
├── ontology.aol.yaml
├── binding.aol.binding.yaml
└── snapshot.json
```

清单保存快照 ID、来源服务指纹、两份文档的 ID/revision/SHA256、相对文件名、模型标识、业务版本和校验结果。校验本体标识、版本、类、属性、关系、数据源引用及类型规则时，只使用指定的本体，不检索历史备份。

prepared 尚不能作为已确认执行输入。展示选定的 ID/revision、两份文件摘要、校验结论与 WARNING，按用户对本次快照的确认继续；不要自动将 prepare 的成功当作确认。

3. **确认与离线复核**：将用户确认时间与 `manifestSha256` 写入独立的 `confirmation.json`（不覆盖已有确认记录）。离线复核时重新计算两份 YAML 的摘要、重跑 `aol-validate --pair`，并与清单中的摘要比对。

只有离线复核成功才可把返回的两个路径交给后续已授权流程；实例化始终显式使用返回的本体路径，不使用 `latest.aol.yaml` 或目录自动查找。

## 修改与失败

- 本体或 binding 修改后，重新读取服务端文档、完成确认和校验，再在新目录准备新快照。旧清单、确认记录和执行证据保留，不就地更新摘要以跳过变更检测。
- `REVISION_CONFLICT` / `REMOTE_CHANGED`：所选修订或准备期间内容已变化；展示差异后重新选择，不自动提高 revision。
- `PAIR_INVALID`：配对或 schema/语义检查失败；根据规则编号修订模型或映射，不替换历史文件绕过。
- `SNAPSHOT_CHANGED` / `INVALID_SNAPSHOT`：文件、清单或确认记录已变化、缺失或无效；停止使用，不手工改摘要补救。
- `TARGET_MISMATCH`：当前服务来源与快照不一致；先核对服务目标，不在其他服务中重用相同 ID。
- `VALIDATOR_UNAVAILABLE` / `VALIDATOR_FAILED`：校验未完成；不创建可执行结论，交由部署方或工具维护方处理。
- 失败后可能保留不完整目录；没有完整且复核通过的确认记录就不是可执行快照。保留现场，使用新目录重新准备。

快照固定输入并检测变更，不提供服务端跨文档事务或数字签名，也不能阻止外部程序改写文件；远端复读只能观察读取时的状态。执行前立即做离线复核，并按部署串行约定使用文件，避免检查后再修改或替换文件。静态校验不证明源数据唯一性、SQL 可执行性或图写入成功。后续执行结果应记录本次 `snapshotId` 和清单摘要；本接口不执行发布、实例化或进度恢复，也不因确认快照而自动获得写图授权。

执行时使用经授权的实例化流程并检查退出码、核对实际图数据。快照复核成功不等于实例化成功；失败时保留输入和诊断供排查。

快照由调用方保管，执行期间不得修改或删除；任务结束后按部署方的保留策略清理。工具不自动清理快照。