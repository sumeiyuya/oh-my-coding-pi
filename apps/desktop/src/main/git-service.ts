import { execFile } from "node:child_process";
import type { GitChange, GitCommit, GitDiffResult, GitStatus } from "@oh-my-coding-pi/shared";

/**
 * 只读 git 服务（M2-01）。
 *
 * 三条硬约束：
 * 1. **子命令白名单**：只有读命令能进；add / commit / push / checkout / reset 一律拒绝。
 * 2. **不走 shell**：`execFile` 直接传参数数组，路径里有空格、引号、`;` 都不会被解释。
 * 3. **有上限**：15 秒超时、4 MB 输出上限；超了给 `truncated`，不是崩掉。
 *
 * 解析逻辑抽成纯函数，方便单测（见 `parseStatusPorcelain`）。
 */

export const GIT_TIMEOUT_MS = 15_000;
export const GIT_MAX_BUFFER = 4 * 1024 * 1024;

/** 白名单：只读命令。改这个集合等于放宽权限，必须同步改文档与测试。 */
const ALLOWED_SUBCOMMANDS = new Set([
  "status",
  "diff",
  "log",
  "rev-parse",
  "branch",
  "show",
  "ls-files",
]);

export function isAllowedGitSubcommand(sub: string): boolean {
  return ALLOWED_SUBCOMMANDS.has(sub);
}

export interface GitRunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** 进程退出码；启动失败时为 null */
  code: number | null;
  /** 输出超过上限被截断 */
  truncated?: boolean;
}

export function runGit(root: string, args: string[]): Promise<GitRunResult> {
  const sub = args[0] ?? "";
  if (!isAllowedGitSubcommand(sub)) {
    return Promise.resolve({
      ok: false,
      stdout: "",
      stderr: `不允许的 git 子命令：${sub || "(空)"}`,
      code: null,
    });
  }
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      {
        cwd: root,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_MAX_BUFFER,
        windowsHide: true,
        encoding: "utf8",
        // 不让仓库里的配置拉起外部 diff / pager，避免执行任意程序
        env: { ...process.env, GIT_PAGER: "cat", GIT_EXTERNAL_DIFF: "", GIT_OPTIONAL_LOCKS: "0" },
      },
      (err, stdout, stderr) => {
        const errAny = err as (NodeJS.ErrnoException & { code?: string; killed?: boolean }) | null;
        const truncated = errAny?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
        const killed = errAny?.killed === true;
        const message = errAny
          ? errAny.code === "ENOENT"
            ? "找不到 git 命令"
            : truncated
              ? "git 输出超过上限，已截断"
              : killed
                ? "git 超时"
                : String(errAny.message ?? errAny)
          : "";
        resolve({
          ok: !err || truncated,
          stdout: String(stdout ?? ""),
          stderr: [String(stderr ?? ""), message].filter(Boolean).join("\n").trim(),
          code: typeof errAny?.code === "number" ? errAny.code : err ? null : 0,
          ...(truncated ? { truncated: true } : {}),
        });
      },
    );
  });
}

/* ---------------------------------------------------------------- 状态解析 */

function parseAheadBehind(header: string): { ahead: number; behind: number } {
  const bracket = /\[([^\]]+)\]/.exec(header);
  if (!bracket) return { ahead: 0, behind: 0 };
  const ahead = /ahead (\d+)/.exec(bracket[1] ?? "");
  const behind = /behind (\d+)/.exec(bracket[1] ?? "");
  return { ahead: ahead ? Number(ahead[1]) : 0, behind: behind ? Number(behind[1]) : 0 };
}

/**
 * 解析 `git status --porcelain=v1 -z --branch` 的输出。
 *
 * - 第一段可能是 `## main...origin/main [ahead 1, behind 2]`；
 * - 其余每段前两位是 XY，第三位是空格，之后是路径；
 * - 重命名/复制（R/C）后面还会跟一段原路径。
 */
export function parseStatusPorcelain(raw: string): GitStatus {
  const parts = raw.split("\0");
  let branch: string | null = null;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  const changes: GitChange[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? "";
    if (!part) continue;

    if (part.startsWith("## ")) {
      const header = part.slice(3).trim();
      const counts = parseAheadBehind(header);
      ahead = counts.ahead;
      behind = counts.behind;
      const name = header.replace(/\s*\[[^\]]+\]\s*$/, "").trim();
      if (name.startsWith("No commits yet on ")) {
        branch = name.slice("No commits yet on ".length);
      } else if (name.startsWith("HEAD (no branch)")) {
        branch = null;
      } else {
        const [left, right] = name.split("...");
        branch = left ?? name;
        upstream = right ?? null;
      }
      continue;
    }

    if (part.length < 4) continue;
    const x = part[0] as GitChange["staged"];
    const y = part[1] as GitChange["unstaged"];
    const path = part.slice(3);
    const change: GitChange = { path, staged: x, unstaged: y };
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      const from = parts[i + 1];
      if (from) {
        change.from = from;
        i += 1;
      }
    }
    changes.push(change);
  }

  return { isRepo: true, branch, upstream, ahead, behind, changes };
}

/** 汇总口径：面板与状态栏都看这里，避免两处各算一遍。 */
export function summarizeChanges(changes: GitChange[]): { total: number; staged: number; unstaged: number; untracked: number } {
  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  for (const c of changes) {
    if (c.staged === "?" || c.unstaged === "?") {
      untracked += 1;
      continue;
    }
    if (c.staged !== " ") staged += 1;
    if (c.unstaged !== " ") unstaged += 1;
  }
  return { total: changes.length, staged, unstaged, untracked };
}

/* ---------------------------------------------------------------- 对外接口 */

export async function gitStatus(root: string): Promise<GitStatus> {
  const inside = await runGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok || inside.stdout.trim() !== "true") {
    return {
      isRepo: false,
      branch: null,
      upstream: null,
      ahead: 0,
      behind: 0,
      changes: [],
      ...(inside.stderr ? { error: inside.stderr } : {}),
    };
  }
  const res = await runGit(root, [
    "status",
    "--porcelain=v1",
    "-z",
    "--branch",
    "--untracked-files=all",
  ]);
  if (!res.ok) {
    return { isRepo: true, branch: null, upstream: null, ahead: 0, behind: 0, changes: [], error: res.stderr };
  }
  const parsed = parseStatusPorcelain(res.stdout);
  return { ...parsed, ...(res.truncated ? { error: "变更太多，输出被截断" } : {}) };
}

export async function gitDiff(root: string, path?: string, staged = false): Promise<GitDiffResult> {
  const args = ["diff", "--no-color", "--no-ext-diff", "--unified=3"];
  if (staged) args.push("--cached");
  if (path) args.push("--", path);
  const res = await runGit(root, args);
  return {
    ok: res.ok,
    patch: res.stdout,
    ...(res.truncated ? { truncated: true } : {}),
    ...(res.ok ? {} : { error: res.stderr }),
  };
}

/** 最近几条提交；解析失败就返回空数组，不抛。 */
export async function gitLog(root: string, limit = 20): Promise<GitCommit[]> {
  const n = Math.max(1, Math.min(100, Math.trunc(limit)));
  const res = await runGit(root, [
    "log",
    "--no-color",
    `-n${n}`,
    "--date=short",
    "--format=%h%x09%an%x09%ad%x09%s",
  ]);
  if (!res.ok) return [];
  return res.stdout
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((cols) => cols.length >= 4)
    .map(([hash, author, date, ...rest]) => ({
      hash: hash ?? "",
      author: author ?? "",
      date: date ?? "",
      subject: rest.join("\t"),
    }));
}
