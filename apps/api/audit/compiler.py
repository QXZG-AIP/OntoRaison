"""Local, deterministic numeric-audit v1 compiler. Adapted from qxzg numeric-audit 1.0.0 (MIT).
The subscription delivers instructions only. The agent supplies JSON, never executable code.
"""
import datetime
import json
import os
import re
import sys

SCHEMA_VERSION = "1.0.0"

DEFAULT_REQUIREMENT = {
    "title": "数值审计",
    "userStory": "业务人员能够对智能体回复中的任一数字进行审计，以便确认数值的可信度。",
    "acceptanceCriteria": [
        {"id": "AC1", "text": "用户可在会话中追问数字，也可在聊天界面点击数字查看依据",
         "jsonSupport": "audits[].target.{value,description,sourceMessageId,answerExcerpt,occurrences}"},
        {"id": "AC2", "text": "智能体按需追溯，生成后在本体编辑器中保存并查看",
         "jsonSupport": "lifecycle + audits[].auditId"},
        {"id": "AC3", "text": "待审计数值与回复一致，下方小字为数值描述",
         "jsonSupport": "target.value.display + target.description"},
        {"id": "AC4", "text": "总结一句话，范围不超过最终结果节点的爷爷节点",
         "jsonSupport": "audits[].summary + summaryScope.maxDepth"},
        {"id": "AC5", "text": "置信度：每步有本体依据 2 分、无依据 1 分；总分 / 满分 × 100%",
         "jsonSupport": "graph.nodes[].score + confidence"},
        {"id": "AC6", "text": "计算步骤画布：每步展示标题与值，左侧最终结果、向右为上游",
         "jsonSupport": "graph.nodes[].{title,value,depth} + graph.edges"},
        {"id": "AC7", "text": "步骤详情：标题/值/描述/本体依据（默认折叠）/计算过程（可跳转）/实际取数（库.表、SQL、参数）",
         "jsonSupport": "nodes[].{title,value,description,ontologyBasis,calculation,dataFetch}"},
    ],
}

DEFAULT_UI_MAPPING = [
    {"requirement": "1.1 数字 hover 提示 / 点击审计", "jsonPath": "audits[].target",
     "note": "target.answerExcerpt 可直接用于在回复 markdown 中定位高亮"},
    {"requirement": "2.1 点击时生成、不默认生成", "jsonPath": "lifecycle.generatedOnReply"},
    {"requirement": "2.2 生成后保存、再次点击不重新生成", "jsonPath": "lifecycle.cacheKey + audits[].generatedAt"},
    {"requirement": "2.3 重新审计按钮", "jsonPath": "lifecycle.regenerate"},
    {"requirement": "3.1 待审计数值 + 描述", "jsonPath": "audits[].target.value.display / .description"},
    {"requirement": "3.2 总结（≤ 爷爷节点）", "jsonPath": "audits[].summary / .summaryScope.maxDepth"},
    {"requirement": "3.3 置信度", "jsonPath": "audits[].confidence.{score,max,percent,level}"},
    {"requirement": "3.4 画布步骤卡（标题 + 值）", "jsonPath": "audits[].graph.nodes[].{title,value,depth}"},
    {"requirement": "3.4 画布连线（左结果 → 右上游）", "jsonPath": "audits[].graph.{rootNodeId,edges,direction}"},
    {"requirement": "3.5.1–3.5.3 标题 / 值 / 描述", "jsonPath": "nodes[].{title,value.display,description}"},
    {"requirement": "3.5.4 本体依据（默认折叠）", "jsonPath": "nodes[].ontologyBasis[]"},
    {"requirement": "3.5.5 计算过程（含上游、可跳转）", "jsonPath": "nodes[].calculation.{expression,template,inputs}"},
    {"requirement": "3.5.6 实际取数（库.表 / SQL / 参数）", "jsonPath": "nodes[].dataFetch + sqlLibrary + datasources"},
]


# ----------------------------------------------------------------- 基础

def now_iso():
    tz = datetime.timezone(datetime.timedelta(hours=8))
    return datetime.datetime.now(tz).isoformat(timespec="seconds")


NUM_RE = re.compile(r"^([−\-+]?)([\d,]+(?:\.\d+)?)\s*(.*)$")


def value_of(v):
    """'1,219 件' / '−35.3%' / {'display':...} → 规范 value 对象。"""
    if isinstance(v, dict):
        out = dict(v)
        out.setdefault("type", "text")
        if "display" not in out:
            raise ValueError("value 对象缺少 display: %r" % (v,))
        return out
    s = str(v).strip()
    m = NUM_RE.match(s)
    if not m:
        return {"display": s, "type": "text"}
    sign, digits, rest = m.groups()
    num = float(digits.replace(",", ""))
    if sign in ("−", "-"):
        num = -num
    unit = rest.strip() or None
    if unit == "%":
        typ = "percentage"
    elif "." in digits:
        typ = "decimal"
    else:
        typ = "integer"
    if typ == "integer":
        num = int(num)
    out = {"display": s, "number": num, "unit": unit, "type": typ}
    if typ == "decimal":
        out["precision"] = len(digits.split(".")[1])
    return out


def norm_kind(k):
    return k


# ----------------------------------------------------------------- 编译一条审计

def compile_audit(a, bases, sql_ids, reply_texts, default_ds="ds-1"):
    problems = []
    audit_id = a["auditId"]
    t = a["target"]
    target = {
        "value": value_of(t.get("value")),
        "description": t.get("description", ""),
        "answerExcerpt": t.get("answerExcerpt", ""),
        "occurrences": t.get("occurrences", []),
        "sourceMessageId": t.get("sourceMessageId", ""),
    }
    if not target["description"]:
        problems.append("%s: target.description 为空" % audit_id)

    nodes_raw = a.get("nodes") or []
    if not nodes_raw:
        problems.append("%s: 没有节点" % audit_id)

    # 第一遍：节点骨架 + 依据展开 + 分数
    nodes = []
    by_id = {}
    for raw in nodes_raw:
        nid = raw["nodeId"]
        if nid in by_id:
            problems.append("%s: nodeId 重复 %s" % (audit_id, nid))
        basis = []
        for ref in raw.get("basis") or []:
            if ref not in bases:
                problems.append("%s/%s: basis 未登记 %s" % (audit_id, nid, ref))
                continue
            b = dict(bases[ref])
            b["ref"] = ref
            b.setdefault("score", 2)
            basis.append(b)
        node = {
            "nodeId": nid,
            "title": raw["title"],
            "value": value_of(raw.get("value")),
            "description": raw.get("description", ""),
            "kind": raw.get("kind", "derived"),
            "method": raw.get("method", ""),
            "score": 2 if basis else 1,
            "scoreReason": ("有本体依据（%d 条）" % len(basis) if basis
                            else "无本体依据：口径自建 / 经验阈值 / 未确认假设"),
            "ontologyBasis": basis,
        }
        if not node["method"] or len(node["method"]) < 10:
            problems.append("%s/%s: method 太短，写清“为什么这一步”" % (audit_id, nid))
        if raw.get("series"):
            node["series"] = raw["series"]
        if raw.get("refAuditId"):
            node["refAuditId"] = raw["refAuditId"]
        if raw.get("related"):
            node["relatedNodeIds"] = list(raw["related"])
        if raw.get("fetch"):
            f = raw["fetch"]
            sql_id = f.get("sqlId")
            if sql_id not in sql_ids:
                problems.append("%s/%s: fetch.sqlId 未登记 %s" % (audit_id, nid, sql_id))
            params = []
            raw_params = f.get("params") or []
            if isinstance(raw_params, dict):
                raw_params = [{"key": k, "value": v} for k, v in raw_params.items()]
            for p in raw_params:
                params.append({
                    "key": p["key"],
                    "type": p.get("type", "String"),
                    "value": p["value"],
                    "meaning": p.get("meaning", ""),
                })
            node["dataFetch"] = {
                "datasourceId": f.get("datasourceId", default_ds),
                "sqlRef": sql_id,
                "params": params,
                "readOnly": True,
            }
            if f.get("rowsRead") is not None:
                node["dataFetch"]["rowsRead"] = f["rowsRead"]
            if f.get("note"):
                node["dataFetch"]["note"] = f["note"]
        nodes.append(node)
        by_id[nid] = node

    # 第二遍：计算过程（inputs 允许写字符串，自动补 label/value）
    for raw, node in zip(nodes_raw, nodes):
        calc = raw.get("calc")
        if not calc:
            continue
        inputs = []
        for inp in calc.get("inputs") or []:
            if isinstance(inp, str):
                ref_node = by_id.get(inp)
                if not ref_node:
                    problems.append("%s/%s: calc 引用不存在的节点 %s" % (audit_id, node["nodeId"], inp))
                    continue
                inputs.append({"nodeId": inp, "label": ref_node["title"],
                               "value": ref_node["value"]["display"]})
            else:
                ref_node = by_id.get(inp.get("nodeId"))
                if not ref_node:
                    problems.append("%s/%s: calc 引用不存在的节点 %s"
                                    % (audit_id, node["nodeId"], inp.get("nodeId")))
                    continue
                inputs.append({
                    "nodeId": inp["nodeId"],
                    "label": inp.get("label") or ref_node["title"],
                    "value": inp.get("value") or ref_node["value"]["display"],
                })
        node["calculation"] = {
            "expression": calc.get("expression", ""),
            "template": calc.get("template", ""),
            "inputs": inputs,
        }
        if calc.get("note"):
            node["calculation"]["note"] = calc["note"]

    # 图：边 / 唯一最终结果 / 拓扑深度
    edges = []
    referenced = set()
    for n in nodes:
        for inp in (n.get("calculation") or {}).get("inputs", []):
            edges.append({"from": n["nodeId"], "to": inp["nodeId"], "kind": "depends_on"})
            referenced.add(inp["nodeId"])
        for rel in n.get("relatedNodeIds", []):
            if rel not in by_id:
                problems.append("%s/%s: related 引用不存在 %s" % (audit_id, n["nodeId"], rel))
                continue
            edges.append({"from": n["nodeId"], "to": rel, "kind": "related"})

    roots = [n["nodeId"] for n in nodes if n["nodeId"] not in referenced]
    if len(roots) != 1:
        problems.append("%s: 应有唯一最终结果节点，实际 %s" % (audit_id, roots))
        root = roots[0] if roots else (nodes[0]["nodeId"] if nodes else "")
    else:
        root = roots[0]

    adj = {n["nodeId"]: [] for n in nodes}
    indeg = {n["nodeId"]: 0 for n in nodes}
    for e in edges:
        if e["kind"] != "depends_on":
            continue
        adj[e["from"]].append(e["to"])
        indeg[e["to"]] += 1
    topo, ready = [], [root]
    while ready:
        cur = ready.pop(0)
        topo.append(cur)
        for nxt in adj[cur]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                ready.append(nxt)
    if len(topo) != len(nodes):
        problems.append("%s: 依赖图有环或断链（可达 %d/%d）" % (audit_id, len(topo), len(nodes)))
    depth = {n["nodeId"]: 0 for n in nodes}
    for cur in topo:
        for nxt in adj[cur]:
            depth[nxt] = max(depth[nxt], depth[cur] + 1)
    for n in nodes:
        n["depth"] = depth[n["nodeId"]]

    total = sum(n["score"] for n in nodes)
    maximum = 2 * len(nodes) or 1
    percent = round(total / maximum * 100, 1)
    level = ("高" if percent >= 90 else "中高" if percent >= 75
             else "中" if percent >= 60 else "低")

    # 原文逐字一致
    text = reply_texts.get(target["sourceMessageId"])
    if text is not None:
        if target["answerExcerpt"] not in text:
            problems.append("%s: answerExcerpt 不是回复原文子串：%r"
                            % (audit_id, target["answerExcerpt"][:50]))
    elif target["sourceMessageId"]:
        problems.append("%s: sourceMessageId 不在会话中 %s" % (audit_id, target["sourceMessageId"]))

    summary = a.get("summary", "")
    if len(summary) > 160:
        problems.append("%s: summary 超过 160 字" % audit_id)

    audit = {
        "auditId": audit_id,
        "answerSection": a.get("answerSection", ""),
        "target": target,
        "summary": summary,
        "summaryScope": {
            "maxDepth": a.get("summaryScope", 2),
            "note": "总结只描述深度 ≤ %s 的节点（最终结果及其上游 2 层）" % a.get("summaryScope", 2),
        },
        "confidence": {
            "score": total,
            "max": maximum,
            "percent": percent,
            "level": level,
            "rule": "每个计算步骤：有本体依据 2 分，无依据 1 分；置信度 = 所有节点总分 / (2 × 节点数) × 100%",
            "nodeCount": len(nodes),
            "fullScoreNodes": sum(1 for n in nodes if n["score"] == 2),
        },
        "graph": {
            "rootNodeId": root,
            "direction": "left_to_right = 下游 → 上游（从结果回溯到数据源）",
            "maxDepth": max(depth.values()) if depth else 0,
            "nodes": nodes,
            "edges": edges,
        },
        "caveats": a.get("caveats", []),
    }
    return audit, problems


# ----------------------------------------------------------------- 编包

def build_bundle(spec, spec_path, reply_texts):
    bases = spec.get("bases") or {}
    sql_lib = spec.get("sqlLibrary") or []
    sql_ids = {s["sqlId"] for s in sql_lib}
    datasources = spec.get("datasources") or []
    default_ds = datasources[0]["datasourceId"] if datasources else "ds-1"

    audits, problems = [], []
    for a in spec.get("audits") or []:
        audit, errs = compile_audit(a, bases, sql_ids, reply_texts, default_ds)
        audits.append(audit)
        problems.extend(errs)

    src = spec.get("source") or {}
    bundle = {
        "schemaVersion": SCHEMA_VERSION,
        "kind": "numeric-audit-bundle",
        "generatedAt": now_iso(),
        "generator": {
            "name": "numeric-audit skill",
            "script": "apps/api/audit/compiler.py",
            "spec": os.path.basename(spec_path),
            "deterministic": True,
        },
        "requirement": spec.get("requirement") or DEFAULT_REQUIREMENT,
        "provenance": {
            "conversationFile": src.get("conversationFile", ""),
            "conversationId": src.get("conversationId", ""),
            "exportAt": src.get("exportAt", ""),
            "title": src.get("title", ""),
            "messages": src.get("messages", {}),
            "method": src.get("method", "抽取回复中的数字 → 回溯取数步骤 → 挂本体依据 → 重建实际取数 → 按 2 分规则算置信度。"),
            "limitations": spec.get("limitations", []),
        },
        "lifecycle": spec.get("lifecycle") or {
            "trigger": "on_click",
            "generatedOnReply": False,
            "note": "按用户追问或点击生成，首次回复不预生成。",
            "cacheable": True,
            "cacheKey": "sha256(owner, generate, {answer, evidence, target})",
            "saved": True,
            "regenerate": "原始回答或证据改变时保留新记录",
        },
        "uiMapping": spec.get("uiMapping") or DEFAULT_UI_MAPPING,
        "datasources": spec.get("datasources") or [],
        "sqlLibrary": sql_lib,
        "ontology": spec.get("ontology"),
        "audits": audits,
        "auditIndex": [
            {
                "auditId": a["auditId"],
                "value": a["target"]["value"]["display"],
                "description": a["target"]["description"],
                "section": a["answerSection"],
                "confidence": a["confidence"]["percent"],
                "level": a["confidence"]["level"],
                "nodes": a["confidence"]["nodeCount"],
            }
            for a in audits
        ],
        "coverage": spec.get("coverage") or {"replies": [], "audited": [], "coveredAsNode": [], "notAudited": []},
        "consistency": spec.get("consistency") or {"checks": [], "passed": 0, "total": 0, "allPassed": True},
        "weakSpots": spec.get("weakSpots") or [],
        "stats": {},
    }

    conf = [a["confidence"]["percent"] for a in audits] or [0]
    nodes_all = [n for a in audits for n in a["graph"]["nodes"]]
    bundle["stats"] = {
        "audits": len(audits),
        "totalNodes": len(nodes_all),
        "avgConfidence": round(sum(conf) / len(conf), 1),
        "minConfidence": min(conf),
        "maxConfidence": max(conf),
        "nodesWithBasis": sum(1 for n in nodes_all if n["score"] == 2),
        "nodesWithoutBasis": sum(1 for n in nodes_all if n["score"] == 1),
        "sqlStatements": len(sql_lib),
        "datasources": len(bundle["datasources"]),
        "consistencyChecks": len(bundle["consistency"].get("checks") or []),
        "weakSpots": len(bundle["weakSpots"]),
    }
    return bundle, problems


# ----------------------------------------------------------------- 校验

def check_bundle(b):
    problems = []
    warn = []

    def need(cond, msg):
        if not cond:
            problems.append(msg)

    need(b.get("kind") == "numeric-audit-bundle", "kind 应为 numeric-audit-bundle")
    for k in ["schemaVersion", "generatedAt", "requirement", "provenance", "lifecycle", "audits",
              "auditIndex", "coverage", "consistency", "weakSpots", "stats"]:
        need(k in b, "缺少顶层字段 " + k)

    sql_by_id = {s["sqlId"]: s for s in b.get("sqlLibrary", [])}
    ds_by_id = {d["datasourceId"] for d in b.get("datasources", [])}
    ontology = b.get("ontology") or {}
    if ontology.get("classes") is not None:
        need(len(ontology["classes"]) == ontology.get("stats", {}).get("classes", len(ontology["classes"])),
             "ontology.stats.classes 与 classes 数量不一致")

    audit_ids = set()
    for a in b["audits"]:
        aid = a["auditId"]
        need(aid not in audit_ids, "auditId 重复 %s" % aid)
        audit_ids.add(aid)
        t = a["target"]
        need(bool(t["value"]["display"]), "%s: target.value.display 为空" % aid)
        need(bool(t["description"]), "%s: target.description 为空" % aid)
        need(bool(t["answerExcerpt"]), "%s: answerExcerpt 为空" % aid)
        need(len(a["summary"]) <= 160, "%s: summary 超过 160 字" % aid)
        need(a["summaryScope"]["maxDepth"] <= 2, "%s: summaryScope 超过爷爷节点" % aid)

        nodes, edges = a["graph"]["nodes"], a["graph"]["edges"]
        by_id = {}
        for n in nodes:
            need(n["nodeId"] not in by_id, "%s: 节点重复 %s" % (aid, n["nodeId"]))
            by_id[n["nodeId"]] = n
            need(n["score"] in (1, 2), "%s/%s: score 必须 1 或 2" % (aid, n["nodeId"]))
            need(bool(n["ontologyBasis"]) == (n["score"] == 2),
                 "%s/%s: score 与本体依据不匹配" % (aid, n["nodeId"]))
            need(bool(n["method"]) and len(n["method"]) >= 10, "%s/%s: method 太短" % (aid, n["nodeId"]))
            for bl in n["ontologyBasis"]:
                need(bl.get("score") == 2, "%s/%s: 依据 score 应为 2" % (aid, n["nodeId"]))
                need(bool(bl.get("title")) and bool(bl.get("source")),
                     "%s/%s: 依据缺 title/source" % (aid, n["nodeId"]))

        conf = a["confidence"]
        need(conf["score"] == sum(n["score"] for n in nodes), "%s: 置信度总分不复算" % aid)
        need(conf["max"] == 2 * len(nodes), "%s: 置信度满分不复算" % aid)
        need(abs(conf["percent"] - round(conf["score"] / (2 * len(nodes)) * 100, 1)) < 0.05,
             "%s: 置信度百分比不复算" % aid)

        for e in edges:
            need(e["from"] in by_id, "%s: 边 from 不存在 %s" % (aid, e["from"]))
            need(e["to"] in by_id, "%s: 边 to 不存在 %s" % (aid, e["to"]))
        dep = [e for e in edges if e["kind"] == "depends_on"]
        referenced = {e["to"] for e in dep}
        roots = [n["nodeId"] for n in nodes if n["nodeId"] not in referenced]
        need(len(roots) == 1, "%s: 应唯一最终结果，实际 %s" % (aid, roots))
        need(a["graph"]["rootNodeId"] in roots, "%s: rootNodeId 不是最终结果" % aid)

        adj = {n["nodeId"]: [] for n in nodes}
        for e in dep:
            adj[e["from"]].append(e["to"])
        state = {}

        def dfs(u):
            state[u] = 1
            for v in adj[u]:
                if state.get(v) == 1:
                    return True
                if state.get(v) is None and dfs(v):
                    return True
            state[u] = 2
            return False

        need(not any(state.get(n["nodeId"]) is None and dfs(n["nodeId"]) for n in nodes),
             "%s: 依赖图有环" % aid)
        for e in dep:
            need(by_id[e["to"]]["depth"] > by_id[e["from"]]["depth"],
                 "%s: 边 %s→%s 深度未递增" % (aid, e["from"], e["to"]))
        need(by_id[a["graph"]["rootNodeId"]]["depth"] == 0, "%s: 根节点深度非 0" % aid)

        for n in nodes:
            inputs = (n.get("calculation") or {}).get("inputs", [])
            need({i["nodeId"] for i in inputs} == {e["to"] for e in dep if e["from"] == n["nodeId"]},
                 "%s/%s: calculation.inputs 与依赖边不一致" % (aid, n["nodeId"]))
            f = n.get("dataFetch")
            if f:
                need(f["datasourceId"] in ds_by_id, "%s/%s: datasourceId 未登记" % (aid, n["nodeId"]))
                need(f["sqlRef"] in sql_by_id, "%s/%s: sqlRef 未登记" % (aid, n["nodeId"]))
                if f["sqlRef"] in sql_by_id:
                    sql = sql_by_id[f["sqlRef"]]["sql"]
                    placeholders = set(re.findall(r"\{(\w+):\w+\}", sql))
                    keys = {p["key"] for p in f["params"]}
                    need(placeholders == keys,
                         "%s/%s: SQL 占位符 %s ≠ 参数 %s" % (aid, n["nodeId"], placeholders, keys))
                for p in f["params"]:
                    need(bool(p.get("meaning")), "%s/%s: 参数 %s 缺含义" % (aid, n["nodeId"], p["key"]))
            if n.get("refAuditId"):
                need(n["refAuditId"] in audit_ids or n["refAuditId"] in
                     {x["auditId"] for x in b["audits"]}, "%s/%s: refAuditId 不存在" % (aid, n["nodeId"]))

    need(len(b["auditIndex"]) == len(b["audits"]), "auditIndex 条目数不一致")
    for idx in b["auditIndex"]:
        real = next((a for a in b["audits"] if a["auditId"] == idx["auditId"]), None)
        need(real is not None, "auditIndex 引用了不存在的审计 %s" % idx["auditId"])
        if real:
            need(abs(idx["confidence"] - real["confidence"]["percent"]) < 1e-9,
                 "%s: 索引置信度与主体不一致" % idx["auditId"])

    cov = b["coverage"]
    for item in cov.get("audited", []):
        need(item["auditId"] in audit_ids, "coverage.audited 引用不存在的审计 %s" % item["auditId"])
    for item in cov.get("coveredAsNode", []):
        need(item["auditId"] in audit_ids, "coverage.coveredAsNode 引用不存在的审计 %s" % item["auditId"])
        real = next((a for a in b["audits"] if a["auditId"] == item["auditId"]), None)
        if real:
            ids = {n["nodeId"] for n in real["graph"]["nodes"]}
            for nid in item.get("nodeIds", []):
                need(nid in ids, "coverage.coveredAsNode 引用不存在的节点 %s/%s" % (item["auditId"], nid))

    cons = b["consistency"]
    need(len(cons.get("checks") or []) == cons.get("total", 0), "consistency 条数不符")
    need(cons.get("allPassed", False) or not cons.get("checks"), "consistency 存在未通过项")
    for c in cons.get("checks") or []:
        need(c["passed"], "交叉校验未通过: " + c["name"])

    # 原文逐字一致
    for a in b["audits"]:
        for n in a["graph"]["nodes"]:
            need(n.get("value", {}).get("display"), "%s/%s: value 为空" % (a["auditId"], n["nodeId"]))
    return problems, warn





def require(ok):
    if not ok:
        raise ValueError('inconsistent audit evidence')

def compile_plan(plan, request):
    answer = request['answer']
    evidence = request.get('evidence', '')
    target = request.get('target')
    audits = plan['audits']
    require(isinstance(audits, list))
    require(isinstance(plan.get('limitations', []), list))
    require(0 < len(audits) <= (1 if target else 5))
    spec = {k: plan[k] for k in ('bases', 'audits', 'limitations', 'datasources', 'sqlLibrary', 'weakSpots') if k in plan}
    spec['source'] = {'title': str(plan.get('title') or '数值审计')[:100],
                      'method': '从回答原文及所附证据追溯，未重新查询业务数据。'}
    for basis in spec.get('bases', {}).values():
        require(basis['quote'] and basis['quote'] in evidence)
    for query in spec.get('sqlLibrary', []):
        require(query['sql'] in evidence and query['sqlTextSource'] == 'original')
    for i, a in enumerate(audits):
        t = a['target']
        require(t['answerExcerpt'] in answer and t['value'] in t['answerExcerpt'])
        require(not target or target == t['value'])
        require(a['nodes'][0]['value'] == t['value'] and len(a['nodes']) <= 100)
        t.update(sourceMessageId='answer', occurrences=['正文'])
        a['auditId'] = 'audit-' + str(i+1)
        a['answerSection'] = '回答原文'
        for n in a['nodes']:
            if n.get('calc'):
                require(all(isinstance(k, str) for k in n['calc'].get('inputs', [])))
            if n.get('fetch'):
                require(all(str(p['value']) in evidence for p in n['fetch'].get('params', [])))
    bundle, errors = build_bundle(spec, 'audit.spec.json', {'answer':answer})
    require(not errors)
    bundle['coverage']['replies'] = [{'messageId':'answer'}]
    bundle['coverage']['audited'] = [{'auditId':a['auditId'],'number':a['target']['value']} for a in audits]
    errors, _ = check_bundle(bundle)
    require(not errors)
    return bundle

if __name__ == '__main__':
    payload = json.load(sys.stdin)
    result = compile_plan(payload['plan'], payload['input'])
    result['generator'].update(skillVersion=payload['version'], skillDigest=payload['digest'])
    print(json.dumps(result, ensure_ascii=False))
