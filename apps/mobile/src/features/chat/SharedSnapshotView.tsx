import { Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import { templateSubtitle } from '@/features/daily-diary/templatePeriod';
import { SharedMeasurements } from './SharedMeasurements';
import React, { useState } from "react";
import { StyleSheet } from 'react-native';
import { colors } from "@/design-system/tokens/colors";
import { typography } from "@/design-system/tokens/typography";
import type { Snapshot } from "@/services/chatContentApi";
import { SharedTemplateCalendar } from './SharedTemplateCalendar';

type Day = NonNullable<Snapshot["days"]>[number];
const clock = (time: string | null) =>
  time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : null;
export function snapshotDays(snapshot: Snapshot): Day[] {
  if (snapshot.days) return snapshot.days;
  // Version 1 only has canonical display lines. Infer only explicit dates/times.
  const days = new Map<string, Day>();
  for (const section of snapshot.sections) {
    const match = /^(\d{4}-\d{2}-\d{2}) · (Lịch tập|Bữa ăn)$/.exec(
      section.heading,
    );
    if (!match) continue;
    const day = days.get(match[1]) ?? { date: match[1], items: [] };
    days.set(match[1], day);
    let current: Day["items"][number] | undefined;
    for (const line of section.items) {
      const parts = line.split(" · ");
      const time = clock(parts[0]);
      if (time || match[2] === "Bữa ăn") {
        current = {
          kind: match[2] === "Lịch tập" ? "WORKOUT" : "MEAL",
          time,
          title: match[2] === "Lịch tập" && time ? parts.slice(1).join(" · ") : time ? parts[1] : parts[0],
          lines: match[2] === "Lịch tập" ? [] : parts.slice(time ? 2 : 1),
        };
        day.items.push(current);
      } else if (current) current.lines.push(line);
      else {
        current = { kind: "WORKOUT", time: null, title: line, lines: [] };
        day.items.push(current);
      }
    }
  }
  return [...days.values()];
}
function dateLabel(date: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : date;
}
export function snapshotSummary(snapshot: Snapshot) {
  if (snapshot.template) {
    const t = snapshot.template;
    return [t.name, templateSubtitle(t)].filter(Boolean).join(' · ');
  }
  const days = snapshotDays(snapshot);
  if (!days.length) return "";
  const items = days.flatMap((d) => d.items);
  return `${dateLabel(days[0].date)}${days.length > 1 ? " – " + dateLabel(days[days.length - 1].date) : ""} · ${days.length} ngày · ${items.filter((i) => i.kind === "WORKOUT").length} buổi · ${items.filter((i) => i.kind === "MEAL").length} bữa`;
}
function exerciseParts(line: string) {
  const parts = line.split(" · ");
  // Remove exact repeated canonical name only; keep distinct variants.
  if (parts.length > 1 && parts[0] === parts[1]) parts.splice(1, 1);
  const detail = parts.findIndex((p) => /hiệp| lần| giây| kg/.test(p));
  return {
    name: (detail < 0 ? parts : parts.slice(0, detail)).join(" · "),
    detail: detail < 0 ? "Chưa có chỉ định" : parts.slice(detail).join(" · "),
  };
}
export function SharedSnapshotView({ snapshot }: { snapshot: Snapshot }) {
  const days = snapshotDays(snapshot);
  const [selected, setSelected] = useState(days[0]?.date);
  const day = days.find((d) => d.date === selected) ?? days[0];
  if (snapshot.kind === 'METRICS') return <SharedMeasurements snapshot={snapshot} />;
  if (snapshot.template) return <SharedTemplateCalendar key={`${snapshot.template.id}:${snapshot.template.version}`} template={snapshot.template} />;
  if (snapshot.kind !== "PLAN" || !day)
    return (
      <View style={s.stack}>
        {snapshot.sections.map((section, i) => (
          <View key={i} style={s.card}>
            <Text style={s.title}>{section.heading}</Text>
            {section.items.map((line, n) => (
              <Text key={n} style={s.meta}>
                {line}
              </Text>
            ))}
            {!section.items.length ? (
              <Text style={s.meta}>Chưa có mục đã lên lịch</Text>
            ) : null}
          </View>
        ))}
      </View>
    );
  const items = day.items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        (clock(a.item.time) ?? "99:99").localeCompare(
          clock(b.item.time) ?? "99:99",
        ) || a.index - b.index,
    );
  return (
    <View style={s.stack}>
      <Text style={s.summary}>{snapshotSummary(snapshot)}</Text>
      {days.length > 1 ? (
        <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
          {days.map((d) => (
            <Pressable
              key={d.date}
              accessibilityRole="button"
              accessibilityState={{ selected: d.date === day.date }}
              onPress={() => setSelected(d.date)}
              style={[s.day, d.date === day.date && s.selected]}
            >
              <Text style={s.title}>{dateLabel(d.date)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <Text accessibilityRole="header" style={s.title}>
        Lịch ăn & tập · {dateLabel(day.date)}
      </Text>
      {!items.length ? (
        <Text style={s.meta}>Ngày này chưa có mục được chia sẻ.</Text>
      ) : null}
      {items.map(({ item, index }) => (
        <View key={index} style={s.row}>
          <View style={s.timeColumn}>
            <Text style={s.time}>{clock(item.time) ?? "—"}</Text>
          </View>
          <View style={s.card}>
            <Text style={s.eyebrow}>
              {item.kind === "WORKOUT" ? "TẬP LUYỆN" : "BỮA ĂN"}
              {!clock(item.time) ? " · Chưa rõ giờ" : ""}
            </Text>
            <Text style={[s.title, item.kind === "MEAL" && { fontWeight: "700" }]}>
              {item.title || (item.kind === "WORKOUT" ? "Buổi tập" : "Bữa ăn")}
            </Text>
            {item.lines.map((line, n) => {
              const p = exerciseParts(line);
              return item.kind === "WORKOUT" ? (
                <View key={n} style={s.exercise}>
                  <Text style={s.number}>{n + 1}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.name}>{p.name}</Text>
                    <Text style={s.meta}>{p.detail}</Text>
                  </View>
                </View>
              ) : (
                <Text key={n} style={s.meta}>
                  {line}
                </Text>
              );
            })}
            {!item.lines.length ? (
              <Text style={s.meta}>Chưa có chi tiết được chia sẻ.</Text>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}
const s = StyleSheet.create({
  stack: { gap: 14 },
  summary: { ...typography.bodySmall, color: colors.neutral[500] },
  title: { ...typography.label, color: colors.neutral[900] },
  row: { flexDirection: "row", gap: 10 },
  timeColumn: { width: 46, paddingTop: 15 },
  time: { ...typography.label, color: colors.brand[600] },
  card: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderRadius: 18,
    padding: 14,
    gap: 8,
    backgroundColor: colors.neutral[0],
  },
  eyebrow: { ...typography.caption, fontSize: 10, color: colors.brand[600] },
  meta: { ...typography.bodySmall, color: colors.neutral[500] },
  exercise: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: colors.neutral[200],
  },
  number: { ...typography.label, color: colors.brand[600], width: 24 },
  name: { ...typography.label, color: colors.neutral[900] },
  day: {
    padding: 12,
    minHeight: 44,
    borderRadius: 16,
    backgroundColor: colors.neutral[50],
  },
  selected: { backgroundColor: colors.brand[100] },
});
