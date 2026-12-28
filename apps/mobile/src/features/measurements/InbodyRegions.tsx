import { Text, TextInput, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { Reveal } from '@/features/chat/MotionSurface';
import { InbodyRating } from './InbodyRating';
import { reportFields, validateInbodyDraft } from './inbodySavedData';

interface Props {
  group: 'lean' | 'fat';
  values: Record<string, string>;
  update: (changes: Record<string, string>) => void;
  feedback: (key: string) => React.ReactNode;
}

const regions = reportFields
  .filter(field => (field.group === 'lean' || field.group === 'fat') && field.type === 'number')
  .map(field => {
    const stateKey = field.key.replace('_', 'State_');
    const options = reportFields.find(item => item.key === stateKey)?.options ?? [];
    return { field, stateKey, options };
  });

export function InbodyRegions({ group, values, update, feedback }: Props) {
  return (
    <View>
      {regions.filter(item => item.field.group === group).map(({ field, stateKey, options }) => {
        const raw = values[field.key] ?? '';
        const rating = values[stateKey] ?? '';
        const invalid = raw.trim() && validateInbodyDraft({ [field.key]: raw });
        // Some older reports only contain a rating. Keep it visible and editable.
        const showRating = raw.trim() ? !invalid : !!rating;
        return (
          <View key={field.key} style={styles.region}>
            <View style={styles.row}>
              <Text style={styles.label}>{field.label.split(' · ')[0]}</Text>
              <View style={styles.weight}>
                <TextInput
                  testID={'inbody-' + field.key}
                  accessibilityLabel={field.label}
                  keyboardType="decimal-pad"
                  value={raw.replace('.', ',')}
                  maxLength={field.maxLength ?? 100}
                  placeholder="—"
                  placeholderTextColor={palette.textSecondary}
                  onChangeText={text => update(text.trim()
                    ? { [field.key]: text }
                    : { [field.key]: '', [stateKey]: '' })}
                  style={styles.input}
                />
                <Text style={styles.caption}>{field.unit}</Text>
              </View>
            </View>
            {feedback(field.key) ?? (invalid ? <Text style={styles.error}>Nhập số kg hợp lệ.</Text> : null)}
            {showRating && (
              <Reveal y={-5} duration={200} style={styles.detail}>
                <Text style={styles.caption}>Đánh giá theo phiếu InBody</Text>
                <InbodyRating options={options} stateKey={stateKey} label={field.label} value={rating}
                  onChange={next => update({ [stateKey]: next })} />
              </Reveal>
            )}
            {feedback(stateKey)}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  region: { borderTopWidth: 1, borderTopColor: palette.border, paddingVertical: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { ...typography.label, fontSize: 15, fontWeight: '600', flex: 1, color: palette.textPrimary },
  weight: { width: '42%', flexDirection: 'row', gap: 8, alignItems: 'center', borderRadius: 14,
    borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12, backgroundColor: palette.canvas },
  input: { ...typography.body, flex: 1, minWidth: 0, minHeight: 45, padding: 0, textAlign: 'right',
    fontSize: 17, fontWeight: '600', color: palette.textPrimary },
  caption: { ...typography.caption, fontSize: 12, color: palette.textSecondary },
  error: { ...typography.caption, textAlign: 'right', color: palette.dangerText },
  detail: { marginTop: 11, gap: 7, marginBottom: 4 },
});
