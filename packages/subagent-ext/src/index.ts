/**
 * 子任务扩展（修改 4 · M4）。
 *
 * 每次调用 spawn 一个独立的 pi 子进程（`--mode json --no-session`），
 * 于是子任务有**自己的上下文窗口**，不占主对话的 token——这是它存在的理由。
 *
 * 三条硬上限（与 DAWN 同一组数字，来自 pi 自带的 subagent 示例）：
 *   - 一次最多 8 个任务、同时最多 4 个；
 *   - 单个任务墙钟 10 分钟（卡死的子进程不能永远占着名额）；
 *   - 单任务输出 50 KB 截断。
 *
 * 另有一条**跨进程**的上限：主进程的子任务并发闸。只看本条对话的 4 个并发是不够的，
 * 两个槽同时跑就是 8 个请求，provider 会直接 429。领不到名额就明确拒绝，
 * 不偷偷超额。
 *
 * 开关：`OMCP_PLUGINS` 里要有 `subagent`（ADR-045 同一套族开关，默认关）。
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

declare const process: {
  env: Record<string, string | undefined>;
  execPath: string;
  argv: string[];
  cwd(): string;
};

type ContentBlock = { type: "text"; text: string };

interface ToolResult {
  content: ContentBlock[];
  details?: Record<string, unknown>;
}

interface ExtensionAPI {
  registerTool(definition: Record<string, unknown>): void;
  /** 下面两个是可选的：不同版本 pi 的暴露程度不同，有就用 */
  getActiveTools?(): string[];
  setActiveTools?(names: string[]): void;
}

const MAX_TASKS = 8;
const MAX_CONCURRENCY = 4;
const WALL_CLOCK_MS = 10 * 60_000;
const OUTPUT_CAP = 50 * 1024;
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high"];

/* ------------------------------------------------------------------ */
/* 子 agent 定义                                                       */
/* ------------------------------------------------------------------ */

export interface AgentConfig {
  name: string;
  description: string;
  tools?: string[];
  model?: string;
  systemPrompt: string;
  source: string;
  /** 内置名册靠目录决定模式；项目/用户级不看这个字段（扩展只做过滤，不做 UI） */
  modes?: string[];
}

/** 极简 frontmatter：`---` 之间的 key: value。不引 yaml 依赖。 */
function parseFrontmatter(raw: string): { data: Record<string, string>; body: string } {
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) return { data: {}, body: text };
  const end = text.indexOf("\n---", 3);
  if (end < 0) return { data: {}, body: text };
  const head = text.slice(3, end);
  const body = text.slice(end + 4).replace(/^\r?\n/, "");
  const data: Record<string, string> = {};
  for (const line of head.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const value = match[2]!.trim().replace(/^["']|["']$/g, "");
    if (value) data[match[1]!] = value;
  }
  return { data, body };
}

function readAgentsFrom(dir: string, source: string): AgentConfig[] {
  if (!dir || !existsSync(dir)) return [];
  const out: AgentConfig[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".md")) continue;
    if (name.endsWith(".md.example")) continue;
    try {
      const { data, body } = parseFrontmatter(readFileSync(join(dir, name), "utf8"));
      const agentName = (data.name ?? name.replace(/\.md$/, "")).trim();
      if (!agentName) continue;
      out.push({
        name: agentName,
        description: (data.description ?? "").trim(),
        ...(data.tools ? { tools: data.tools.split(",").map((t) => t.trim()).filter(Boolean) } : {}),
        ...(data.model ? { model: data.model } : {}),
        systemPrompt: body.trim(),
        source,
      });
    } catch {
      // 单个文件坏了不该让整张名册消失
    }
  }
  return out;
}

export function discoverAgents(cwd: string, agentsDir?: string, builtinRoot?: string, mode?: string): AgentConfig[] {
  const project = readAgentsFrom(join(cwd, ".omcp", "agents"), "project");
  const user = agentsDir ? readAgentsFrom(agentsDir, "user") : [];
  /**
   * 内置名册（M6-02）：`builtin-agents/<mode>/<name>.md`。
   * 没有 OMCP_MODE 时按「全部模式」加载——宁可多列出几个，也不要因为模式没传就一个都没有。
   */
  const builtin: AgentConfig[] = [];
  if (builtinRoot && existsSync(builtinRoot)) {
    const modes = mode && ["research", "developer", "office", "creative"].includes(mode)
      ? [mode]
      : ["research", "developer", "office", "creative"];
    for (const m of modes) {
      for (const agent of readAgentsFrom(join(builtinRoot, m), "builtin")) {
        builtin.push({ ...agent, modes: [m] } as AgentConfig);
      }
    }
  }
  // 优先级：项目 > 用户 > 内置（同名时高优先级覆盖）
  const byName = new Map<string, AgentConfig>();
  for (const agent of builtin) byName.set(agent.name, agent);
  for (const agent of user) byName.set(agent.name, agent);
  for (const agent of project) byName.set(agent.name, agent);
  return [...byName.values()];
}

/**
 * 子任务能拿哪些工具（0.7.1 · B1）。
 *
 * 子进程里**没有审批通道**：主进程的 permission-ext 是按 `--extension` 挂上去的，
 * 子进程不带它，pi 的内置工具就是"裸的"。所以「给不给写类工具」只能静态决定：
 *
 *  - 父会话是 `allow-all` → 名册要什么给什么（它本来就不逐次审批）；
 *  - 其余档位 → 只给只读工具；名册里写了 bash/write 的，裁掉并如实告诉模型。
 *
 * 这不是"少给点功能"，是**子任务不能成为绕过审批的后门**。
 */
const READ_ONLY_TOOLS = ["read", "grep", "find", "ls", "glob"] as const;
const READ_ONLY = new Set<string>(READ_ONLY_TOOLS);

export interface ToolPlan {
  /** 传给 pi 的 `--tools`；undefined = 不传（pi 默认全套） */
  tools: string[] | undefined;
  /** 被裁掉的（要写进结果里，别让模型以为能用） */
  dropped: string[];
}

export function planTools(
  requested: string[] | undefined,
  parentMode: string | undefined,
  parentTools?: string[],
): ToolPlan {
  const wants = (requested ?? []).map((t) => t.trim()).filter(Boolean);
  const allowsWrite = parentMode === "allow-all";
  const parent = parentTools && parentTools.length > 0 ? new Set(parentTools) : null;
  const inParent = (t: string) => parent === null || parent.has(t);

  if (allowsWrite) {
    // 允许写：名册要什么给什么（但要落在父会话激活的工具里）；没写就不传（沿用 pi 默认）
    if (wants.length === 0) return { tools: undefined, dropped: [] };
    const tools = wants.filter(inParent);
    return { tools: tools.length > 0 ? tools : undefined, dropped: wants.filter((t) => !inParent(t)) };
  }
  // 只读档：名册没写工具时也要显式收紧（不传 = pi 默认全套，含 bash/write）
  const wanted = wants.length > 0 ? wants : [...READ_ONLY_TOOLS];
  const tools = wanted.filter((t) => READ_ONLY.has(t) && inParent(t));
  const dropped = wanted.filter((t) => !(READ_ONLY.has(t) && inParent(t)));
  return { tools: tools.length > 0 ? tools : [...READ_ONLY_TOOLS].filter(inParent), dropped };
}

/* ------------------------------------------------------------------ */
/* 子进程                                                              */
/* ------------------------------------------------------------------ */

interface ChildOutcome {
  ok: boolean;
  text: string;
  usage: { turns: number; input: number; output: number; cost: number };
  /** 墙钟毫秒（审计用） */
  ms: number;
  error?: string;
}

/** 找到"再来一个 pi"的命令：当前解释器 + 当前入口（Electron 内置 node 也适用） */
function piInvocation(args: string[]): { command: string; args: string[]; env: NodeJS.ProcessEnv } {
  const script = process.argv[1];
  const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  if (script && existsSync(script)) return { command: process.execPath, args: [script, ...args], env };
  return { command: process.execPath, args, env };
}

function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((block): block is { type: "text"; text: string } => {
      return Boolean(block) && typeof block === "object" && (block as { type?: string }).type === "text";
    })
    .map((block) => block.text)
    .join("");
}

function runChild(
  agent: AgentConfig,
  task: string,
  signal: AbortSignal,
  inherited: { provider?: string; model?: string; mode?: string; parentTools?: string[] } = {},
): Promise<ChildOutcome> {
  const promptDir = mkdtempSync(join(tmpdir(), "omcp-subagent-"));
  const promptPath = join(promptDir, "system.md");
  const args = ["--mode", "json", "-p", "--no-session"];
  // 继承父会话的 provider/model：子进程没有自己的默认值，不传就会落到 pi 的全局默认
  const provider = (inherited.provider ?? process.env.OMCP_PROVIDER)?.trim();
  const model = agent.model ?? (inherited.model ?? process.env.OMCP_MODEL)?.trim();
  if (provider) args.push("--provider", provider);
  if (model) args.push("--model", model);
  const plan = planTools(agent.tools, inherited.mode, inherited.parentTools);
  if (plan.tools && plan.tools.length > 0) args.push("--tools", plan.tools.join(","));
  if (agent.systemPrompt.trim()) {
    writeFileSync(promptPath, agent.systemPrompt, "utf8");
    args.push("--append-system-prompt", promptPath);
  }
  args.push(`Task: ${task}`);

  // M6-05：子进程的深度标记。扩展见到 >0 就不注册 subagent，递归到此为止
  const depth = Number(process.env.OMCP_SUBAGENT_DEPTH ?? 0) || 0;
  const { command, args: argv, env } = piInvocation(args);
  env.OMCP_SUBAGENT_DEPTH = String(depth + 1);
  const usage = { turns: 0, input: 0, output: 0, cost: 0 };
  const startedAt = Date.now();

  return new Promise<ChildOutcome>((resolve) => {
    let proc: ReturnType<typeof spawn>;
    try {
      proc = spawn(command, argv, { stdio: ["ignore", "pipe", "pipe"], env, windowsHide: true });
    } catch (error) {
      rmSync(promptDir, { recursive: true, force: true });
      resolve({ ok: false, text: "", usage, ms: Date.now() - startedAt, error: `子进程起不来：${String(error)}` });
      return;
    }

    let buffer = "";
    let result = "";
    let stderr = "";
    let finished = false;
    const finish = (outcome: Omit<ChildOutcome, "ms">) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      rmSync(promptDir, { recursive: true, force: true });
      resolve({ ...outcome, ms: Date.now() - startedAt });
    };
    const abort = () => {
      try {
        proc.kill("SIGTERM");
        setTimeout(() => {
          if (!finished) proc.kill("SIGKILL");
        }, 3000).unref?.();
      } catch {
        // 已经没了
      }
      finish({ ok: false, text: result, usage, error: "已中止" });
    };
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish({ ok: false, text: result, usage, error: "超时（10 分钟）" });
    }, WALL_CLOCK_MS);
    timer.unref?.();
    signal.addEventListener("abort", abort, { once: true });

    proc.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        let event: { type?: string; message?: Record<string, unknown> };
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (event.type !== "message_end") continue;
        const message = event.message ?? {};
        if (message.role === "assistant") {
          const text = textOfContent(message.content);
          if (text) result = text;
          usage.turns += 1;
          const u = (message.usage ?? {}) as Record<string, number | { total?: number }>;
          const cost = u.cost as { total?: number } | number | undefined;
          usage.input += Number(u.input ?? 0);
          usage.output += Number(u.output ?? 0);
          usage.cost += typeof cost === "number" ? cost : Number(cost?.total ?? 0);
          if (typeof message.errorMessage === "string" && message.errorMessage) {
            result = `${result}\n[错误] ${message.errorMessage}`.trim();
          }
        }
      }
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    proc.on("error", (error) => finish({ ok: false, text: result, usage, error: String(error) }));
    proc.on("close", (code) => {
      if (buffer.trim()) {
        try {
          const event = JSON.parse(buffer) as { type?: string; message?: Record<string, unknown> };
          if (event.type === "message_end" && event.message?.role === "assistant") {
            const text = textOfContent(event.message.content);
            if (text) result = text;
          }
        } catch {
          // 尾行不是完整 JSON，忽略
        }
      }
      const failed = code !== 0;
      finish({
        ok: !failed && Boolean(result),
        text: result,
        usage,
        ...(failed
          ? { error: `子进程退出码 ${code}${stderr.trim() ? "：" + stderr.trim().slice(-400) : ""}` }
          : {}),
      });
    });
  });
}

/* ------------------------------------------------------------------ */
/* 主进程的并发闸                                                      */
/* ------------------------------------------------------------------ */

async function leaseGate(
  key: string,
) : Promise<{
  ok: boolean;
  reason?: string;
  release: () => void;
  provider?: string;
  model?: string;
  mode?: string;
}> {
  const url = process.env.OMCP_GATE_URL;
  const token = process.env.OMCP_GATE_TOKEN;
  if (!url || !token) {
    // 没有闸（单机裸跑/测试）：靠本进程的 4 并发兜底
    return { ok: true, release: () => {} };
  }
  try {
    const response = await fetch(`${url}/subagent/lease`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ key }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      provider?: string;
      model?: string;
      mode?: string;
    };
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        ok: false,
        reason: `全局子任务名额已满（${response.status}）${detail ? "：" + detail.slice(0, 200) : ""}`,
        release: () => {},
      };
    }
    return {
      ok: true,
      ...(payload.provider ? { provider: payload.provider } : {}),
      ...(payload.model ? { model: payload.model } : {}),
      ...(payload.mode ? { mode: payload.mode } : {}),
      release: () => {
        void fetch(`${url}/subagent/release`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ key }),
        }).catch(() => undefined);
      },
    };
  } catch (error) {
    return { ok: false, reason: `并发闸不可用：${String(error)}`, release: () => {} };
  }
}

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function cap(text: string): string {
  if (Buffer.byteLength(text, "utf8") <= OUTPUT_CAP) return text;
  return text.slice(0, OUTPUT_CAP) + "\n\n…（已截断）";
}

interface TaskInput {
  agent: string;
  task: string;
}

function line(name: string, outcome: ChildOutcome, dropped: string[] = []): string {
  const head = outcome.ok ? "✓" : "✗";
  const usage = outcome.usage.turns
    ? `（${outcome.usage.turns} 轮 · $${outcome.usage.cost.toFixed(4)}）`
    : "";
  if (outcome.ok) return `${head} ${name}${usage}\n${cap(outcome.text)}`;
  return `${head} ${name}${usage}\n${outcome.error ?? "未产出结果"}${
    outcome.text ? "\n" + cap(outcome.text) : ""
  }`;
}

/** 兼容两种写法：JSON 数组（主进程实际下发的）与逗号串（人手调试时的） */
export function readPluginFamilies(raw: string | undefined): string[] {
  const text = String(raw ?? "").trim();
  if (!text) return [];
  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) return parsed.map((x) => String(x).trim()).filter(Boolean);
    } catch {
      // 掉到逗号切分
    }
  }
  return text
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * M6-06：把一次运行的结果回报给主进程（写审计、进面板）。
 * 失败一律吞掉——审计不该影响子任务本身。
 */
async function recordRun(
  key: string,
  agent: string,
  task: string,
  outcome: ChildOutcome,
  dropped: string[],
): Promise<void> {
  const url = process.env.OMCP_GATE_URL;
  const token = process.env.OMCP_GATE_TOKEN;
  if (!url || !token) return;
  try {
    await fetch(`${url}/subagent/record`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        key,
        agent,
        taskChars: task.length,
        ok: outcome.ok,
        ms: outcome.ms,
        turns: outcome.usage.turns,
        cost: outcome.usage.cost,
        dropped,
        resultChars: outcome.text.length,
        error: outcome.error ? outcome.error.slice(0, 300) : undefined,
      }),
    });
  } catch {
    // 记录失败不影响结果
  }
}

export default function subagentExt(api: ExtensionAPI): void {
  /**
   * M6-05：递归硬上限 1 层。
   * 子进程会带 `OMCP_SUBAGENT_DEPTH=1`；这里直接返回，于是子代理的工具清单里没有 subagent，
   * 想再派也派不出去——不是靠提示词劝阻，是根本拿不到工具。
   */
  const depth = Number(process.env.OMCP_SUBAGENT_DEPTH ?? 0) || 0;
  if (depth > 0) return;

  /**
   * `OMCP_PLUGINS` 是**主进程下发的 JSON 数组**（`JSON.stringify(enabledFamilyKeys(...))`），
   * 不是逗号串。按逗号切会得到 `['["subagent"]']`，于是这里永远 return，
   * 工具一个都不注册——GUI 冒烟里"模型找不到工具"的真正原因就是这个。
   */
  const families = new Set(readPluginFamilies(process.env.OMCP_PLUGINS));
  if (!families.has("subagent")) return;

  const registered = {
    name: "subagent",
    label: "子任务",
    description:
      "Delegate tasks to a specialized subagent. Each task runs in its own pi process with an isolated context window. " +
      "Modes: single (agent+task), parallel (tasks array, max 8, 4 at a time), chain (sequential, {previous} refers to the last result).",
    promptSnippet: "subagent: delegate a task to a subagent (single/parallel/chain)",
    promptGuidelines: [
      "用 subagent 把「读很多文件后只要结论」这类活儿分出去，主对话的上下文只留要点。",
      "parallel 最多 8 个任务、同时 4 个；chain 里用 {previous} 引上一步的输出。",
      "子任务拿不到主对话的历史：任务描述要自带输入、期望产物与验收口径。",
      "子任务的结论未经你核对之前，不要当成已核实的事实。",
    ],
    parameters: {
      type: "object",
      properties: {
        agent: { type: "string", description: "子 agent 名（模式 single）" },
        task: { type: "string", description: "任务描述（模式 single）" },
        tasks: {
          type: "array",
          description: "并行任务（模式 parallel，最多 8 个）",
          items: {
            type: "object",
            properties: { agent: { type: "string" }, task: { type: "string" } },
            required: ["agent", "task"],
          },
        },
        chain: {
          type: "array",
          description: "顺序任务（模式 chain，可用 {previous}）",
          items: {
            type: "object",
            properties: { agent: { type: "string" }, task: { type: "string" } },
            required: ["agent", "task"],
          },
        },
        mode: { type: "string", enum: ["single", "parallel", "chain"] },
      },
      additionalProperties: false,
    },
    /**
     * pi 的签名是 `execute(toolCallId, params, signal, onUpdate, ctx)`——
     * **第一个参数不是 params**。写成 `execute(params)` 会拿到一个字符串，
     * `params.agent` 永远 undefined，于是 single 模式永远报"需要 agent 与 task"。
     * GUI 冒烟里那条错误就是这么来的。
     */
    async execute(
      _toolCallId: string,
      params: {
        agent?: string;
        task?: string;
        tasks?: TaskInput[];
        chain?: TaskInput[];
        mode?: string;
      },
    ): Promise<ToolResult> {
      const cwd = process.env.OMCP_CWD || process.cwd();
      const agents = discoverAgents(
        cwd,
        process.env.OMCP_AGENTS_DIR,
        process.env.OMCP_BUILTIN_AGENTS_DIR,
        process.env.OMCP_MODE,
      );
      const byName = new Map(agents.map((a) => [a.name, a]));
      const names = agents.map((a) => a.name).join(" / ") || "（一个都没有：在 <工作区>/.omcp/agents/*.md 里定义）";

      const mode = params.mode ?? (params.chain ? "chain" : params.tasks ? "parallel" : "single");
      const tasks: TaskInput[] = params.chain ?? params.tasks ?? [];
      if (mode === "single") {
        if (!params.agent || !params.task) throw new Error("single 模式需要 agent 与 task");
        tasks.push({ agent: params.agent, task: params.task });
      }
      if (tasks.length === 0) throw new Error("没有任务");
      if (tasks.length > MAX_TASKS) {
        throw new Error(`一次最多 ${MAX_TASKS} 个任务（这次 ${tasks.length} 个）；请拆成几批，一个都没跑`);
      }
      for (const task of tasks) {
        if (!byName.has(task.agent)) throw new Error(`没有名为 "${task.agent}" 的子 agent。已有：${names}`);
      }

      const abort = new AbortController();
      /**
       * M6-04：父会话当前激活的工具。子代理能用的 = 名册声明 ∩ 这一组；
       * 拿不到（老版本 pi）就退化成「只读档收窄」。
       */
      let parentTools: string[] | undefined;
      try {
        parentTools = api.getActiveTools?.();
      } catch {
        parentTools = undefined;
      }
      const sessionKey = process.env.OMCP_RUNTIME_ID ?? "subagent";
      const gate = await leaseGate(sessionKey);
      if (!gate.ok) {
        return {
          content: [{ type: "text", text: `子任务没有启动：${gate.reason ?? "名额不可用"}` }],
          details: { gate: "denied", mode },
        };
      }

      try {
        if (mode === "chain") {
          const results: string[] = [];
          let previous = "";
          for (const [index, task] of tasks.entries()) {
            const text = task.task.split("{previous}").join(previous);
            const outcome = await runChild(byName.get(task.agent)!, text, abort.signal, { ...gate, parentTools });
            const plan = planTools(byName.get(task.agent)!.tools, gate.mode, parentTools);
            results.push(line(task.agent, outcome, plan.dropped));
            await recordRun(sessionKey, task.agent, text, outcome, plan.dropped);
            if (!outcome.ok) {
              return {
                content: [{ type: "text", text: results.join("\n\n") }],
                details: { mode, stoppedAt: index + 1 },
              };
            }
            previous = outcome.text;
          }
          return { content: [{ type: "text", text: results.join("\n\n") }], details: { mode } };
        }

        const results: string[] = new Array(tasks.length).fill("");
        let next = 0;
        const worker = async () => {
          for (;;) {
            const index = next++;
            if (index >= tasks.length) return;
            const task = tasks[index]!;
            const outcome = await runChild(byName.get(task.agent)!, task.task, abort.signal, { ...gate, parentTools });
            const plan = planTools(byName.get(task.agent)!.tools, gate.mode, parentTools);
            results[index] = line(task.agent, outcome, plan.dropped);
            await recordRun(sessionKey, task.agent, task.task, outcome, plan.dropped);
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(MAX_CONCURRENCY, tasks.length) }, () => worker()),
        );
        return { content: [{ type: "text", text: results.join("\n\n") }], details: { mode } };
      } finally {
        gate.release();
      }
    },
  };

  api.registerTool(registered);
  /**
   * **必须显式激活**（GUI 冒烟抓到的）。
   *
   * pi 的文档说"registerTool 默认就激活"，但实测在 `--mode rpc` 这条路上并没有：
   * 工具在册，模型的工具清单里却没有它，于是模型只能去 `tool_search` 搜，
   * 搜到之后还要过权限门——一次子任务调用会先卡着一张审批卡。
   */
  try {
    const active = api.getActiveTools?.() ?? [];
    if (!active.includes("subagent")) api.setActiveTools?.([...new Set([...active, "subagent"])]);
  } catch {
    // 老版本没有这两个 API：那就只好靠默认激活
  }
}

export { THINKING_LEVELS };
