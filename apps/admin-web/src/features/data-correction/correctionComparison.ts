type ObjectData = Record<string, unknown>
export type CorrectionRow = { key: string; label: string; before: unknown; after: unknown; state: 'changed' | 'unchanged' | 'cleared' | 'unknown' }
export function readCorrectionJson(raw: string | null | undefined): ObjectData | undefined {
  if (!raw) return undefined
  try { const value: unknown = JSON.parse(raw); return value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectData : undefined } catch { return undefined }
}
function unwrap(value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const typed = value as ObjectData
    if (typeof typed.type === 'string' && Object.hasOwn(typed, 'value') && Object.keys(typed).every(k => ['type', 'value', 'null'].includes(k))) return typed.null === true ? null : typed.value
  }
  return value
}
const profile = [ ['displayName', 'display_name', 'Tên hiển thị', 'text'], ['phoneNumber', 'phone_number', 'Số điện thoại', 'text'] ] as const
const measurement = [ ['value', 'numeric_value', 'Giá trị số đo', 'number'], ['unitId', 'unit_id', 'Đơn vị đo', 'number'], ['measuredAt', 'measured_at', 'Thời điểm đo', 'date'] ] as const
export function compareCorrection(kind: string, beforeRaw: string | null | undefined, patchRaw: string | null | undefined, appliedRaw: string | null | undefined): CorrectionRow[] {
  const before = readCorrectionJson(beforeRaw), patch = readCorrectionJson(patchRaw), applied = readCorrectionJson(appliedRaw)
  const fields = kind === 'USER_PROFILE' ? profile : kind === 'MEASUREMENT' ? measurement : []
  return fields.map(([key, dbKey, label, type]) => {
    const hasBefore = !!before && (Object.hasOwn(before, dbKey) || Object.hasOwn(before, key))
    const oldValue = unwrap(before?.[dbKey] ?? (Object.hasOwn(before ?? {}, dbKey) ? null : before?.[key]))
    const hasApplied = !!applied && Object.hasOwn(applied, key)
    let nextValue = hasApplied ? unwrap(applied[key]) : oldValue
    // The current API treats null profile phone PATCH as keep; an explicit empty string clears it.
    if (!hasApplied && patch && Object.hasOwn(patch, key)) {
      const candidate = unwrap(patch[key])
      if (!(key === 'phoneNumber' && candidate == null)) nextValue = candidate
    }
    let known = hasBefore && (!!applied || !!patch) && (!appliedRaw || !!applied)
    if (key === 'unitId' && !hasApplied && patch?.unit != null) known = false // a code cannot be compared to a DB unit ID
    const normalize = (v: unknown) => {
      if (v == null || v === '') return v
      if (type === 'number' && (typeof v === 'number' || typeof v === 'string')) { const n = Number(v); return Number.isFinite(n) ? n : v }
      if (type === 'date' && typeof v === 'string') { const t = Date.parse(v); return Number.isFinite(t) ? t : v }
      return v
    }
    const same = JSON.stringify(normalize(oldValue)) === JSON.stringify(normalize(nextValue))
    return { key, label, before: oldValue, after: nextValue, state: !known ? 'unknown' : same ? 'unchanged' : nextValue == null || nextValue === '' ? 'cleared' : 'changed' }
  })
}
export function correctionIdentity(kind: string, raw: string | null | undefined): string {
  if (kind === 'USER_PROFILE') {
    const data = readCorrectionJson(raw)
    const name = unwrap(data?.display_name ?? data?.displayName)
    return typeof name === 'string' && name.trim() ? name : 'Hồ sơ chưa có tên trong dữ liệu lịch sử'
  }
  return kind === 'MEASUREMENT' ? 'Bản ghi số đo' : 'Loại dữ liệu chưa có nhãn'
}
