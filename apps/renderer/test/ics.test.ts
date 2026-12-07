import test from "node:test";
import assert from "node:assert/strict";

import { formatEventTime, parseIcs, parseIcsTime, unfoldIcs } from "../src/ics.ts";

/** ICS 只读解析（M3-06）：只认 VEVENT，不展开重复。 */

const sample = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:1
DTSTART:20261207T090000Z
DTEND:20261207T100000Z
SUMMARY:组会
LOCATION:会议室 A
END:VEVENT
BEGIN:VEVENT
UID:2
DTSTART;VALUE=DATE:20261210
SUMMARY:交周报
END:VEVENT
END:VCALENDAR`;

test("解析两个事件：定时与全天", () => {
  const r = parseIcs(sample);
  assert.equal(r.error, undefined);
  assert.equal(r.events.length, 2);
  const [first, second] = r.events;
  assert.equal(first!.summary, "组会");
  assert.equal(first!.location, "会议室 A");
  assert.equal(first!.allDay, false);
  assert.equal(first!.start, "2026-12-07T09:00:00Z");
  assert.equal(second!.summary, "交周报");
  assert.equal(second!.allDay, true);
  assert.equal(second!.start, "2026-12-10T00:00:00");
});

test("按开始时间排序", () => {
  const r = parseIcs(sample);
  assert.deepEqual(r.events.map((e) => e.summary), ["组会", "交周报"]);
});

test("非 ICS 内容被拒绝", () => {
  assert.match(parseIcs("随便一段文字").error ?? "", /不是有效的 ICS/);
  assert.match(parseIcs("BEGIN:VCALENDAR\nEND:VCALENDAR").error ?? "", /没有可解析的事件/);
});

test("带 RRULE 的事件标记为重复，但不展开", () => {
  const r = parseIcs(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20261207T090000Z
RRULE:FREQ=WEEKLY;COUNT=10
SUMMARY:每周组会
END:VEVENT
END:VCALENDAR`);
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0]!.recurring, true);
});

test("折叠行会先展开", () => {
  const lines = unfoldIcs("SUMMARY:很长\n 的标题\nDESCRIPTION:x");
  assert.deepEqual(lines, ["SUMMARY:很长的标题", "DESCRIPTION:x"]);
});

test("文本转义还原", () => {
  const r = parseIcs(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20261207T090000Z
SUMMARY:讨论\, 然后\; 收尾
END:VEVENT
END:VCALENDAR`);
  assert.equal(r.events[0]!.summary, "讨论, 然后; 收尾");
});

test("时间解析：三种写法与非法输入", () => {
  assert.deepEqual(parseIcsTime("20261207T090000Z"), { iso: "2026-12-07T09:00:00Z", allDay: false });
  assert.deepEqual(parseIcsTime("20261207T090000"), { iso: "2026-12-07T09:00:00", allDay: false });
  assert.deepEqual(parseIcsTime("20261207"), { iso: "2026-12-07T00:00:00", allDay: true });
  assert.equal(parseIcsTime("2026-12-07"), null);
});

test("展示时间：全天只给日期", () => {
  const r = parseIcs(sample);
  assert.equal(formatEventTime(r.events[1]!), "12-10");
  assert.match(formatEventTime(r.events[0]!), /^12-0[67] \d{2}:\d{2}$/);
});
