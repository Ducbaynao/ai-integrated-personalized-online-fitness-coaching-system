import { Text, TextInput, View } from '@/design-system/surfaces';
import React, { useState } from 'react';

import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { Choice, ChoiceFooter, OtherChoice, styles } from './ChoiceControls';

const KNEE_OPTION = 'Đau gối nhẹ';

export function LimitationsChoices({ initial, busy, onSubmit }: {
  initial: Record<string, unknown>; busy: boolean;
  onSubmit: (selection: Record<string, unknown>) => void;
}) {
  const initialItems = Array.isArray(initial.limitations) ? initial.limitations.map(String) : [];
  const [knee, setKnee] = useState(initialItems.includes(KNEE_OPTION));
  const [custom, setCustom] = useState(initialItems.filter(item => item !== KNEE_OPTION).join('\n'));
  const [none, setNone] = useState(initial.noLimitations === true && initialItems.length === 0);
  const [error, setError] = useState('');
  const items = custom.split(/[;\n]/u).map(item => item.trim()).filter(Boolean);
  const [expanded, setExpanded] = useState(Boolean(custom));
  const limitations = [...new Map((knee ? [KNEE_OPTION, ...items] : items)
    .map(item => [item.toLocaleLowerCase('vi'), item])).values()];

  return (
    <View style={styles.root} testID="range-limitations-choices">
      <View style={styles.options}>
        <Choice id="inline-chip-lim-none" disabled={busy} selected={none} label="Không có hạn chế"
          onPress={() => { setNone(value => !value); setKnee(false); setCustom(''); setError(''); }} />
        <Choice id="inline-chip-lim-knee" disabled={busy} selected={knee} label={KNEE_OPTION}
          onPress={() => { setKnee(value => !value); setNone(false); setError(''); }} />
        {!expanded && <OtherChoice id="range-limitations-other" disabled={busy} onPress={() => setExpanded(true)} />}
      </View>
      {expanded && (
        <TextInput testID="range-limitations-custom" accessibilityLabel="Hạn chế vận động khác"
          placeholder="Mô tả hạn chế khác, mỗi hạn chế một dòng" placeholderTextColor={palette.textSecondary}
          value={custom} multiline maxLength={1000} editable={!busy} style={styles.input}
          onChangeText={value => { setCustom(value); if (value.trim()) setNone(false); setError(''); }} />
      )}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <ChoiceFooter id="range-limitations-continue" count={none ? 1 : limitations.length} disabled={busy}
        onPress={() => {
          if (items.some(item => item.length > 64)) {
            setError('Mỗi hạn chế tối đa 64 ký tự. Bạn có thể tách thành nhiều dòng.');
            return;
          }
          onSubmit({ limitations: none ? [] : limitations, noLimitations: none, requireGeneration: true });
        }} />
    </View>
  );
}
