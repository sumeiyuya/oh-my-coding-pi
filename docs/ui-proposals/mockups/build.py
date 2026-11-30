# -*- coding: utf-8 -*-
"""生成四套 OMCP 视觉方案样张（同一套 DOM，只换 body 主题类）。

用法： python build.py
产物： a-aurora.html / b-paper.html / c-cockpit.html / d-quiet.html
"""
from pathlib import Path

HERE = Path(__file__).resolve().parent

CHART = """
<svg class="chart" viewBox="0 0 332 132" role="img" aria-label="CH4 通量随盐度的剂量-效应曲线">
  <defs>
    <linearGradient id="ga" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--accent)" stop-opacity=".18"/>
      <stop offset="1" stop-color="var(--accent)" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g class="grid">
    <line x1="30" y1="14" x2="30" y2="104"/>
    <line x1="30" y1="104" x2="318" y2="104"/>
    <line x1="30" y1="59" x2="318" y2="59" stroke-dasharray="2 5" opacity=".55"/>
    <line x1="30" y1="14" x2="318" y2="14" stroke-dasharray="2 5" opacity=".35"/>
  </g>
  <path d="M46 20 C 88 24, 116 32, 146 42 S 204 62, 234 72 S 286 88, 300 92 L300 104 L46 104 Z" fill="url(#ga)"/>
  <path class="fit" d="M46 20 C 88 24, 116 32, 146 42 S 204 62, 234 72 S 286 88, 300 92"/>
  <g class="pts">
    <line class="err" x1="46" y1="13" x2="46" y2="27"/><circle class="pt" cx="46" cy="20" r="3.2"/>
    <line class="err" x1="130" y1="35" x2="130" y2="49"/><circle class="pt" cx="130" cy="42" r="3.2"/>
    <line class="err" x1="214" y1="65" x2="214" y2="79"/><circle class="pt" cx="214" cy="72" r="3.2"/>
    <line class="err" x1="298" y1="85" x2="298" y2="99"/><circle class="pt" cx="298" cy="92" r="3.2"/>
  </g>
  <text x="4" y="18">1.2</text>
  <text x="4" y="106">0</text>
  <text x="42" y="121">CK</text>
  <text x="126" y="121">LS</text>
  <text x="210" y="121">MS</text>
  <text x="294" y="121">HS</text>
</svg>
"""

THUMB = """
<svg viewBox="0 0 300 102" role="img" aria-label="通量对比缩略图">
  <rect x="18" y="20" width="46" height="64" rx="2" fill="var(--accent)" opacity=".55"/>
  <rect x="82" y="32" width="46" height="52" rx="2" fill="var(--accent)" opacity=".7"/>
  <rect x="146" y="44" width="46" height="40" rx="2" fill="var(--accent)" opacity=".85"/>
  <rect x="210" y="58" width="46" height="26" rx="2" fill="var(--accent)"/>
  <line x1="12" y1="84" x2="288" y2="84" stroke="var(--line)"/>
  <text x="34" y="97" style="font:7px var(--font-mono)" fill="var(--muted)">CK</text>
  <text x="98" y="97" style="font:7px var(--font-mono)" fill="var(--muted)">LS</text>
  <text x="162" y="97" style="font:7px var(--font-mono)" fill="var(--muted)">MS</text>
  <text x="226" y="97" style="font:7px var(--font-mono)" fill="var(--muted)">HS</text>
</svg>
"""

BODY = """
<div class="shell">
  <aside class="sidebar">
    <div class="rail">
      <div class="ri on">{{IC_CHAT}}</div>
      <div class="ri">{{IC_FOLDER}}</div>
      <div class="ri">{{IC_BOOK}}</div>
      <div class="sep"></div>
      <div class="ri">{{IC_CLOCK}}</div>
      <div class="ri">{{IC_SLIDERS}}</div>
      <div class="sep"></div>
      <div class="ri">{{IC_ACTIVITY}}</div>
    </div>
    <div class="side-main">
      <div class="brand">
        <span class="logo">π</span>
        <span class="brand-txt">
          <b>oh my coding pi</b>
          <span class="ver">v0.7.3 · 本地科研工作台</span>
        </span>
      </div>

      <button class="new-btn"><span class="plus">＋</span> 新建任务</button>

      <div class="ws">
        <div class="ws-row"><span class="ws-dot"></span><span>coding</span><span class="ws-kbd">⌘1</span></div>
        <div class="ws-path">D:\\desktop\\coding</div>
      </div>

      <div class="search"><span class="ico">{{IC_SEARCH}}</span><span class="ph">搜索工作区 / 会话…</span></div>

      <div class="side-scroll">
        <div class="sec-head">项目 <span class="sec-count">3</span></div>
        <div class="proj on"><span class="mark"></span>oh-my-coding-pi <span class="n">12</span></div>
        <div class="proj"><span class="mark"></span>论文-盐胁迫 <span class="n">8</span></div>
        <div class="proj"><span class="mark"></span>literature <span class="n">4</span></div>

        <div class="sec-head">会话 <span class="sec-count">今天 3</span></div>
        <a class="sess active">
          <span class="t">CH4 通量剂量-效应</span>
          <span class="m"><span class="dot-live"></span>运行中 · 02:14<span class="grow"></span></span>
        </a>
        <a class="sess">
          <span class="t">EEM PARAFAC 组分对比</span>
          <span class="m">12:40 · 完成</span>
        </a>
        <a class="sess">
          <span class="t">盐度梯度光合参数汇总</span>
          <span class="m">昨天 · 完成</span>
        </a>
        <a class="sess">
          <span class="t">mcrA 定量与通量偏相关</span>
          <span class="m">昨天 · 完成</span>
        </a>
        <a class="sess">
          <span class="t">论文图 3 重绘（双语图注）</span>
          <span class="m">周三 · <span class="unread"></span>未读 1</span>
        </a>
        <a class="sess">
          <span class="t">权限策略回归测试</span>
          <span class="m">周三 · 已归档</span>
        </a>
      </div>

      <div class="side-foot">
        <button>权限</button><button>技能</button><button>设置</button>
      </div>
    </div>
  </aside>

  <header class="topbar">
    <div class="tabs">
      <button class="tab active"><span class="dot-live"></span><span class="tt">CH4 通量剂量-效应</span><span class="x">×</span></button>
      <button class="tab"><span class="tt">EEM PARAFAC 组分对比</span><span class="x">×</span></button>
      <button class="tab-add">＋</button>
    </div>
    <div class="topbar-right">
      <span class="pill"><i class="dot"></i>拦下危险操作</span>
      <span class="meter">
        <svg width="17" height="17" viewBox="0 0 20 20">
          <circle cx="10" cy="10" r="7" fill="none" stroke="var(--line)" stroke-width="2.4"/>
          <circle cx="10" cy="10" r="7" fill="none" stroke="var(--accent)" stroke-width="2.4"
                  stroke-dasharray="18.5 44" stroke-linecap="round" transform="rotate(-90 10 10)"/>
        </svg>
        42%
      </span>
      <span class="chip">deepseek-v4.1-flash<span class="caret">▾</span></span>
      <button class="icon-btn">{{IC_PANEL}}</button>
    </div>
  </header>

  <main class="chat">
    <div class="thread">
      <div class="thread-in">
        <div class="msg user">
          <div class="bubble">把 CK/LS/MS/HS 的 CH4 通量做剂量-效应模型，检查 FDR 校正后还显著的项。</div>
          <div class="meta">14:02</div>
        </div>

        <div class="msg ai">
          <div class="who"><span class="pii">π</span>pi<span class="when">14:02 · 4.8s</span></div>
          <p>跑完了。以 <code>log(EC)</code> 作连续剂量、盐度分组作固定效应，四组共 24 个采样日；Holm 校正后仍有 3 项显著。</p>
          <ul class="facts">
            <li>剂量斜率 −0.41 ± 0.08（p = 0.002），HS 相对 CK 降幅 63%（95% CI −71% … −52%）</li>
            <li>混合模型 R² = 0.68；随机截距（样方）贡献 ICC = 0.21</li>
            <li>控盐后 mcrA 拷贝数与通量的偏相关降至 r = 0.12（p = 0.31）</li>
          </ul>

          <div class="tool">
            <div class="tool-head">
              <span class="ic">{{IC_CODE}}</span><b>run_code</b><span class="lang">python</span>
              <span>statsmodels · 混合模型 + FDR</span>
              <span class="dur">1.2s</span><span class="chev">▾</span>
            </div>
            <div class="tool-body">
              <div class="tool-code"><span class="c"># 剂量-效应 + 多重检验</span>
m = smf.<span class="k">mixedlm</span>(<span class="s">"flux ~ log_ec + doy"</span>,
    df, groups=df[<span class="s">"plot"</span>])
res = m.<span class="k">fit</span>(reml=<span class="k">True</span>)
p = res.<span class="k">pvalues</span>[<span class="n">1</span>:<span class="n">4</span>]
fdr = multipletests(p, method=<span class="s">"fdr_bh"</span>)
res.<span class="k">summary</span>()</div>
              <div class="tool-out">
                <div class="out-head"><span class="ok">●</span> 输出 · 1 图 1 表</div>
                CHART
              </div>
            </div>
          </div>

          <p>结论：盐度直接压低排放，产甲烷潜力并未同步下降；产物写入 <code>results/tables/ch4_dose.csv</code> 与 <code>figures/fig-ch4-dose.png</code>。</p>
        </div>
      </div>
    </div>

    <div class="composer-wrap">
      <div class="queue">
        <span class="qd"></span>队列 1 · 已排队
        <span class="grow"></span>
        <span class="hint">⌘↵ 发送 · ⇧↵ 换行</span>
      </div>
      <div class="composer">
        <div class="ta">继续：把 mcrA 拷贝数作为协变量放进同一个模型，看斜率是否还稳。</div>
        <div class="comp-bar">
          <span class="ico">{{IC_PLUS}}</span>
          <span class="ico on">py</span>
          <span class="ico on">R</span>
          <span class="ico">{{IC_PANEL}}</span>
          <span class="grow"></span>
          <span class="hint">$0.38 / $5.00</span>
          <span class="send">↑</span>
        </div>
      </div>
    </div>
  </main>

  <aside class="dock">
    <div class="dock-head">
      <button class="dock-tab on">文件</button>
      <button class="dock-tab">笔记本</button>
      <button class="dock-tab">产物</button>
      <button class="dock-tab">运行</button>
    </div>
    <div class="dock-body">
      <div class="tree">
        <div class="tr"><span class="g">▾</span><span class="ic">□</span><span class="nm">oh-my-coding-pi</span></div>
        <div class="tr sub"><span class="g">▾</span><span class="ic">▭</span><span class="nm">analysis</span></div>
        <div class="tr sub2"><span class="g">▸</span><span class="ic">▭</span><span class="nm">scripts</span><span class="sz">14</span></div>
        <div class="tr sub2"><span class="g">▸</span><span class="ic">▭</span><span class="nm">notebooks</span><span class="sz">6</span></div>
        <div class="tr sub"><span class="g">▾</span><span class="ic">▭</span><span class="nm">data</span></div>
        <div class="tr sub2"><span class="g">▸</span><span class="ic">▭</span><span class="nm">raw</span><span class="sz">只读</span></div>
        <div class="tr sub2"><span class="g">▸</span><span class="ic">▭</span><span class="nm">processed</span><span class="sz">9</span></div>
        <div class="tr sub"><span class="g">▾</span><span class="ic">▭</span><span class="nm">figures</span></div>
        <div class="tr sub2 sel"><span class="g"></span><span class="ic">▣</span><span class="nm">fig-ch4-dose.png</span><span class="sz">108 KB</span></div>
        <div class="tr sub"><span class="g">▾</span><span class="ic">▭</span><span class="nm">results</span></div>
        <div class="tr sub2"><span class="g">▸</span><span class="ic">▭</span><span class="nm">tables</span><span class="sz">3</span></div>
      </div>

      <div class="card">
        <div class="card-h">最新产物</div>
        <div class="thumb">THUMB</div>
        <div class="card-f"><span class="nm">figures/fig-ch4-dose.png</span><span>108 KB</span></div>
      </div>

      <div class="kernel">
        <div class="k-head">内核</div>
        <div class="k-row"><span class="led ok"></span>Python 3.11.9<span class="km">空闲 · 218 MB</span></div>
        <div class="k-row"><span class="led idle"></span>R 4.5.2<span class="km">未启动</span></div>
      </div>
    </div>
  </aside>

  <footer class="statusbar">
    <span class="sb"><i></i>pi ready</span>
    <span class="sb"><i></i>py 3.11.9</span>
    <span class="sb off"><i></i>R 未启动</span>
    <span class="sb">模型 deepseek-v4.1-flash</span>
    <span class="sb">权限 拦下危险操作</span>
    <span class="sb grow"></span>
    <span class="sb">会话 $0.38 / $5.00 · 上下文 42%</span>
  </footer>
</div>
"""



def _ic(paths, size=14, sw=1.4):
    return ('<svg class="gi" width="%d" height="%d" viewBox="0 0 16 16" fill="none" '
            'stroke="currentColor" stroke-width="%s" stroke-linecap="round" '
            'stroke-linejoin="round" aria-hidden="true">%s</svg>') % (size, size, sw, paths)


ICONS = {
    "search": _ic('<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2 14 14"/>', 13, 1.5),
    "panel": _ic('<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M7 2.5v11"/>', 13),
    "attach": _ic('<path d="M12.4 6.8 7.6 11.6a2.8 2.8 0 0 1-4-4l5-5a1.9 1.9 0 0 1 2.7 2.7l-5 5a1 1 0 0 1-1.4-1.4l4.5-4.5"/>', 12),
    "code": _ic('<path d="M6 4.5 2.5 8 6 11.5"/><path d="M10 4.5 13.5 8 10 11.5"/>', 11, 1.6),
    "chat": _ic('<path d="M2.5 3.5h11v7.2H8l-3.2 2.6v-2.6H2.5z"/>', 15),
    "folder": _ic('<path d="M2 4.2h4l1.2 1.4h6.8v7.2H2z"/>', 15),
    "book": _ic('<path d="M3.5 2.5h5.8a1.6 1.6 0 0 1 1.6 1.6V13H5.1a1.6 1.6 0 0 1-1.6-1.6z"/><path d="M6 6h3.4"/>', 15),
    "clock": _ic('<circle cx="8" cy="8" r="5.4"/><path d="M8 5v3.2l2 1.2"/>', 15),
    "sliders": _ic('<path d="M2.5 5.2h11M2.5 10.8h11"/><circle cx="6" cy="5.2" r="1.5"/><circle cx="10.5" cy="10.8" r="1.5"/>', 15),
    "activity": _ic('<path d="M1.5 8.4h3l2-4.4 2.4 8.8 2-4.4h3.6"/>', 15),
    "plus": _ic('<path d="M8 3.2v9.6M3.2 8h9.6"/>', 11, 1.5),
}

SHEMES = [
    ("a-aurora", "s-a", "Aurora Glass"),
    ("b-paper", "s-b", "Paper Lab"),
    ("c-cockpit", "s-c", "Cockpit"),
    ("d-quiet", "s-d", "Quiet"),
]


def page(cls: str, title: str) -> str:
    body = BODY.replace("CHART", CHART).replace("THUMB", THUMB)
    for key, svg in ICONS.items():
        body = body.replace("{{IC_%s}}" % key.upper(), svg)
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>OMCP · {title}</title>
<link rel="stylesheet" href="ui.css">
</head>
<body class="{cls}">
{body}
</body>
</html>
"""


if __name__ == "__main__":
    for slug, cls, title in SHEMES:
        path = HERE / f"{slug}.html"
        path.write_text(page(cls, title), encoding="utf-8")
        print("wrote", path.name)
