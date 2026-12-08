---
name: commit-message
description: 写提交信息与提交前检查：type(scope): 一句话 + 为什么。用户说“提交”“commit message”时使用。
---

# 提交信息

## 格式

```
type(scope): 一句话说清改了什么

正文：为什么改。说清动机与取舍，不复述 diff。
```

- `type`：`feat` / `fix` / `refactor` / `docs` / `test` / `chore` / `perf`。
- `scope`：模块名（`skills`、`canvas`、`permissions`）。
- 标题 ≤ 50 字，不加句号；正文每行 ≤ 72 字符。

## 提交前必做

1. 跑测试（`node --test` 或项目脚本），把结果写进正文（通过 / 失败数）。
2. `git diff` 自查：有没有调试输出、临时文件、被注释掉的代码。
3. 确认没有把 `.env`、密钥、大文件带进来。

## 不要

- 不要写「update」「fix bug」这种没有信息的标题；
- 不要在标题里堆多个改动（拆成多个提交）；
- 不要为了通过测试而改测试断言。
