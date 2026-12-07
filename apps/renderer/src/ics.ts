/**
 * ICS 只读解析（M3-06）。
 *
 * 只做三件事：展开折叠行、取 VEVENT 的五个字段、把时间转成 ISO。
 *
 * 刻意不做：
 * - 不展开 RRULE / EXDATE（重复事件只显示第一次出现的时间，并在界面标注「重复」）；
 * - 不解析 VTODO / VJOURNAL / VALARM；
 * - 不处理时区库，`Z` 结尾按 UTC，其余按本地时间。
 */

export interface IcsEvent {
  uid?: string;
  summary: string;
  /** ISO 字符串 */
  start: string;
  end?: string;
  allDay: boolean;
  location?: string;
  description?: string;
  /** 带 RRULE 的事件：只显示首次出现，不展开 */
  recurring?: boolean;
}

export interface IcsParseResult {
  events: IcsEvent[];
  error?: string;
}

/** ICS 的续行规则：以空格或 tab 开头的行属于上一行。 */
export function unfoldIcs(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

function unescapeText(raw: string): string {
  return raw
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

/** `20261207T090000Z` / `20261207T090000` / `20261207` → ISO；解析不了返回 null。 */
export function parseIcsTime(raw: string): { iso: string; allDay: boolean } | null {
  const value = raw.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const iso = `${y}-${m}-${d}T00:00:00`;
    return { iso, allDay: true };
  }
  const withTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
  if (withTime) {
    const [, y, m, d, hh, mm, ss, z] = withTime;
    const iso = `${y}-${m}-${d}T${hh}:${mm}:${ss}${z === "Z" ? "Z" : ""}`;
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return null;
    return { iso, allDay: false };
  }
  return null;
}

export function parseIcs(text: string): IcsParseResult {
  if (!text || !/BEGIN:VCALENDAR/i.test(text)) {
    return { events: [], error: "不是有效的 ICS 文件（缺少 BEGIN:VCALENDAR）" };
  }

  const lines = unfoldIcs(text);
  const events: IcsEvent[] = [];
  let current: Record<string, string> | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^BEGIN:VEVENT$/i.test(line)) {
      current = {};
      continue;
    }
    if (/^END:VEVENT$/i.test(line)) {
      if (current) {
        const event = toEvent(current);
        if (event) events.push(event);
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    // 属性可能带参数：DTSTART;VALUE=DATE:20261207
    const keyRaw = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const key = keyRaw.split(";")[0]!.toUpperCase();
    if (!(key in current)) current[key] = value;
  }

  if (events.length === 0) {
    return { events: [], error: "这个 ICS 里没有可解析的事件" };
  }
  events.sort((a, b) => a.start.localeCompare(b.start));
  return { events };
}

function toEvent(props: Record<string, string>): IcsEvent | null {
  const startRaw = props.DTSTART;
  if (!startRaw) return null;
  const start = parseIcsTime(startRaw);
  if (!start) return null;

  const endRaw = props.DTEND;
  const end = endRaw ? parseIcsTime(endRaw) : null;

  const summary = props.SUMMARY ? unescapeText(props.SUMMARY) : "（无标题）";
  const event: IcsEvent = {
    summary: summary || "（无标题）",
    start: start.iso,
    allDay: start.allDay,
    ...(end ? { end: end.iso } : {}),
  };
  if (props.UID) event.uid = props.UID.trim();
  if (props.LOCATION) event.location = unescapeText(props.LOCATION);
  if (props.DESCRIPTION) event.description = unescapeText(props.DESCRIPTION);
  if (props.RRULE || props.RDATE) event.recurring = true;
  return event;
}

/** 面板显示用：本地时间 `MM-DD HH:mm`，全天只给日期。 */
export function formatEventTime(event: IcsEvent): string {
  const d = new Date(event.start);
  if (Number.isNaN(d.getTime())) return event.start;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (event.allDay) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
