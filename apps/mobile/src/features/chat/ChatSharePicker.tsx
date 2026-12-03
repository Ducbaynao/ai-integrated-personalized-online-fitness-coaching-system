import React, { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { AppButton } from "@/design-system/components/AppButton";
import {
  contentApi,
  type Preview,
  type Selection,
  type Target,
} from "@/services/chatContentApi";
import { getAuthSessionBinding, ApiError } from "@/services/apiClient";
import { measurementApi } from "@/services/measurementApi";
import { createCommandKey } from "@/services/coachingApi";
import type { Measurement } from "@/types/measurement";
import { SnapshotSections } from "./ChatContentCard";

export function ChatSharePicker({
  target,
  recipient,
  kind,
  timezone,
  done,
  onSending,
}: {
  target: Target;
  recipient: string;
  kind: "PLAN" | "METRICS";
  timezone: string;
  done: () => void;
  onSending: (value: boolean) => void;
}) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(
    new Date(),
  );
  const [from, setFrom] = useState(today),
    [until, setUntil] = useState(today),
    [workouts, setWorkouts] = useState(false),
    [meals, setMeals] = useState(false);
  const [rows, setRows] = useState<Measurement[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [next, setNext] = useState<number | null>(0);
  const [preview, setPreview] = useState<{
    view: Preview;
    selection: Selection;
    key: string;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false);
  const lock = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const live = () => alive.current && target.live();
  const perform = async (fn: () => Promise<void>) => {
    if (lock.current || !live()) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (live())
        setError(e instanceof Error ? e.message : "Thao tác chưa thành công.");
    } finally {
      lock.current = false;
      if (live()) setBusy(false);
    }
  };
  const list = () =>
    perform(async () => {
      const response = await measurementApi.getMeasurements(
        { fromDate: from, toDate: from, timezone, page: next ?? 0, size: 25 },
        { ...getAuthSessionBinding(), shouldContinue: live },
      );
      if (live()) {
        setRows((old) => [
          ...old,
          ...response.content.filter(
            (m) => m.validationStatus === "VALID" && !m.supersededById,
          ),
        ]);
        setNext(response.hasMore ? (next ?? 0) + 1 : null);
      }
    });
  const build = () =>
    perform(async () => {
      const selection: Selection =
        kind === "PLAN"
          ? { kind, from, until, timezone, workouts, meals }
          : { kind, timezone, measurements: selected };
      const view = await contentApi.preview({ ...target, live }, selection);
      if (live()) setPreview({ view, selection, key: createCommandKey() });
    });
  const confirm = () =>
    perform(async () => {
      if (!preview) return;
      onSending(true);
      try {
        await contentApi.share(
          { ...target, live },
          preview.selection,
          preview.view.version,
          preview.key,
        );
        if (live()) done();
      } catch (e) {
        if (live()) {
          if (e instanceof ApiError && e.status === 409) {
            setPreview(null);
            setUncertain(false);
            throw new Error("Nguồn đã thay đổi. Hãy xem trước lại.");
          }
          setUncertain(
            !(e instanceof ApiError && e.status >= 400 && e.status < 500),
          );
        }
        throw e;
      } finally {
        onSending(false);
      }
    });
  const toggle = (id: string) =>
    setSelected((old) =>
      old.includes(id) ? old.filter((s) => s !== id) : [...old, id],
    );
  return (
    <View style={{ gap: 8 }}>
      <Text>Người nhận · {recipient}</Text>
      {preview ? (
        <>
          <SnapshotSections snapshot={preview.view.snapshot} />
          <AppButton
            label={uncertain ? "Thử gửi lại" : kind === "PLAN" ? "Gửi lịch" : "Xác nhận chia sẻ"}
            disabled={busy}
            onPress={() => void confirm()}
          />
          {!uncertain ? (
            <AppButton
              label="Quay lại"
              variant="secondary"
              disabled={busy}
              onPress={() => setPreview(null)}
            />
          ) : null}
        </>
      ) : (
        <>
          <Text>{kind === "PLAN" ? "Từ ngày" : "Ngày đo"} (YYYY-MM-DD)</Text>
          <TextInput
            accessibilityLabel="Ngày bắt đầu hoặc ngày đo"
            value={from}
            editable={!busy}
            onChangeText={(v) => {
              setFrom(v);
              setRows([]);
              setNext(0);
              setSelected([]);
            }}
            style={{ padding: 10, borderWidth: 1 }}
          />
          {kind === "PLAN" ? (
            <>
              <Text>Đến ngày · tối đa 7 ngày</Text>
              <TextInput
                accessibilityLabel="Đến ngày"
                value={until}
                editable={!busy}
                onChangeText={setUntil}
                style={{ padding: 10, borderWidth: 1 }}
              />
              <AppButton
                label={(workouts ? "✓ " : "") + "Lịch tập"}
                disabled={busy}
                onPress={() => setWorkouts(!workouts)}
              />
              <AppButton
                label={(meals ? "✓ " : "") + "Bữa ăn"}
                disabled={busy}
                onPress={() => setMeals(!meals)}
              />
            </>
          ) : (
            <>
              {next !== null ? (
                <AppButton
                  label={next ? "Tải thêm lần đo" : "Tải lần đo trong ngày"}
                  disabled={busy}
                  onPress={() => void list()}
                />
              ) : !rows.length ? (
                <Text>Chưa có số đo hợp lệ trong ngày.</Text>
              ) : null}
              {rows.map((m) => (
                <AppButton
                  key={m.id}
                  variant="secondary"
                  disabled={
                    busy || (!selected.includes(m.id) && selected.length >= 16)
                  }
                  label={`${selected.includes(m.id) ? "✓ " : ""}${m.metricDisplayName} · ${m.numericValue ?? "—"} ${m.unitSymbol ?? ""} · ${new Date(m.measuredAt).toLocaleTimeString("vi-VN", { timeZone: timezone })}`}
                  onPress={() => toggle(m.id)}
                />
              ))}
            </>
          )}
          <AppButton
            label="Xem trước"
            disabled={
              busy ||
              (kind === "PLAN" ? !(workouts || meals) : !selected.length)
            }
            onPress={() => void build()}
          />
        </>
      )}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}
