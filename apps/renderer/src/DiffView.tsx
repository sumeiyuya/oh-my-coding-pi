import { diffTitle, type DiffFile } from "./unified-diff";

/**
 * diff 渲染（M2-03）。
 *
 * 三列：旧行号 / 新行号 / 内容。增绿删红，上下文灰。
 * 不做语法高亮、不做折叠——先把行号与增删看对，其他都是后话。
 */
export default function DiffView({ files }: { files: DiffFile[] }) {
  return (
    <div className="diff">
      {files.map((file, i) => (
        <section className="diff-file" key={`${file.newPath}-${i}`}>
          <div className="diff-file-head">
            <span className="diff-file-name" title={diffTitle(file)}>
              {diffTitle(file)}
            </span>
            {file.binary && <span className="diff-badge">二进制</span>}
            <span className="diff-stat">
              {file.added > 0 && <span className="add">+{file.added}</span>}
              {file.removed > 0 && <span className="del">−{file.removed}</span>}
            </span>
          </div>

          {file.binary ? (
            <div className="diff-note">二进制文件，不显示内容。</div>
          ) : file.hunks.length === 0 ? (
            <div className="diff-note">没有文本差异。</div>
          ) : (
            file.hunks.map((hunk, j) => (
              <div className="diff-hunk" key={`${hunk.header}-${j}`}>
                <div className="diff-hunk-head" title={hunk.header}>
                  {hunk.header}
                </div>
                {hunk.lines.map((line, k) => (
                  <div className={`diff-line ${line.kind}`} key={k}>
                    <span className="diff-no">{line.oldLine ?? ""}</span>
                    <span className="diff-no">{line.newLine ?? ""}</span>
                    <span className="diff-text">{line.text === "" ? " " : line.text}</span>
                  </div>
                ))}
              </div>
            ))
          )}
        </section>
      ))}
    </div>
  );
}
