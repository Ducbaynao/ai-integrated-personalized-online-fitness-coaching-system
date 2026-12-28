import { Text, TextInput, View } from '@/design-system/surfaces';
import React, { useState } from 'react';

import { lightSemanticColors as palette } from '@/design-system/tokens/colors';

import { Choice, ChoiceFooter, OtherChoice, styles } from './ChoiceControls';

const OPTIONS = [['DUMBBELL', 'Tạ đơn'], ['BARBELL', 'Tạ đòn'], ['BENCH', 'Ghế tập'],
  ['CABLE_MACHINE', 'Máy cáp'], ['RESISTANCE_BAND', 'Dây kháng lực']] as const;

export function EquipmentChoices({ initial, busy, onSubmit }: {
  initial: Record<string, unknown>; busy: boolean;
  onSubmit: (selection: Record<string, unknown>) => void;
}) {
  const items = Array.isArray(initial.equipment) ? initial.equipment.map(String).filter(e => e !== 'BODYWEIGHT') : [];
  const isPreset = (item: string) => OPTIONS.some(([key]) => item === key);
  const [selected, setSelected] = useState(() => items.filter(isPreset));
  const [bodyweight, setBodyweight] = useState(initial.bodyweightOnly === true && !items.length);
  const [custom, setCustom] = useState(() => items.filter(item => !isPreset(item)).join(', '));
  const [expanded, setExpanded] = useState(Boolean(custom));
  const [error, setError] = useState('');
  const customItems = custom.split(/[,;\n]/u).map(s => s.trim()).filter(Boolean);
  const equipment = [...new Set([...selected, ...customItems.map(item => item.toUpperCase().replace(/[ -]/gu, '_'))])];
  const toggle = (value: string) => {
    setBodyweight(false);
    setSelected(prev => prev.includes(value) ? prev.filter(item => item !== value) : [...prev, value]);
  };

  return (
    <View style={styles.root} testID="range-equipment-choices">
      <View style={styles.options}>
        {OPTIONS.map(([value, label]) => (
          <Choice key={value} id={'inline-chip-eq-' + (value === 'DUMBBELL' ? 'db' : value === 'RESISTANCE_BAND' ? 'band' : value)}
            label={label} selected={selected.includes(value)} disabled={busy} onPress={() => toggle(value)} />
        ))}
        <Choice id="inline-chip-eq-bw" disabled={busy} label="Không dùng dụng cụ" selected={bodyweight}
          onPress={() => { setBodyweight(prev => !prev); setSelected([]); setCustom(''); setError(''); }} />
        {!expanded && <OtherChoice id="range-equipment-other" disabled={busy} onPress={() => setExpanded(true)} />}
      </View>
      {expanded && (
        <TextInput testID="range-equipment-custom" accessibilityLabel="Dụng cụ khác"
          placeholder="Dụng cụ khác, cách nhau bằng dấu phẩy" placeholderTextColor={palette.textSecondary}
          value={custom} editable={!busy} multiline maxLength={500}
          onChangeText={text => { setCustom(text); if (text.trim()) setBodyweight(false); setError(''); }}
          style={styles.input} />
      )}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <ChoiceFooter count={bodyweight ? 1 : equipment.length} id="range-equipment-continue" disabled={busy}
        onPress={() => {
          if (customItems.some(item => item.length > 64)) {
            setError('Mỗi tên dụng cụ tối đa 64 ký tự.');
            return;
          }
          onSubmit({ equipment: bodyweight ? [] : equipment, bodyweightOnly: bodyweight, allowBodyweight: true });
        }} />
    </View>
  );
}
