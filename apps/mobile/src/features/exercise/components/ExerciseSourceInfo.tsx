import React, { useState } from 'react';
import { Linking, Pressable, Text } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';

/** Provenance stays accessible without repeating legal copy in the training content. */
export function ExerciseSourceInfo({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  if (!code.startsWith('curated-')) return null;
  const cc0 = ['curated-tamadu-1185', 'curated-gymstar-incline-treadmill-walking'].includes(code);
  const adapted = code === 'curated-tamadu-1689';
  const sourceId = code.replace('curated-tamadu-', '');
  const link = (label: string, url: string) => <Pressable accessibilityRole="link" accessibilityLabel={label}
    onPress={() => void Linking.openURL(url)} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: '#7055DB' }}>{label}</Text></Pressable>;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Thông tin bài tập" onPress={() => setOpen(true)}
      style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-end' }}><AppIcon name="info" color="#7055DB" /></Pressable>
    {open ? <GymStarSheet title="Nguồn và giấy phép" onClose={() => setOpen(false)}>
      <Text>Mô tả và hướng dẫn: bản dịch tiếng Việt của GymStar. Bản nguồn và lịch sử biên tập được lưu cùng bộ dữ liệu.</Text>
      {code.startsWith('curated-tamadu-') ? <>{link(`Dữ liệu Tamadu / wger · bài ${sourceId}`, `https://tamadu.app/exercise/${sourceId}/`)}
        {link('Giấy phép dữ liệu CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/')}</> : null}
      <Text>{cc0 ? 'Ảnh Open Exercise Illustrations, MarvinNazari / hitmanrepo · CC0. Ảnh được tạo với hỗ trợ AI, đã đổi kích thước và định dạng.'
        : adapted ? 'Ảnh phái sinh từ Nitin Raturi · CC BY 4.0. Đã dùng AI điều chỉnh vị trí ròng rọc về ngang ngực, đổi kích thước và định dạng.'
        : 'Ảnh Tamadu, dựa trên wger · CC BY-SA 4.0. Ảnh minh họa có hỗ trợ AI; đã chọn lọc, đổi kích thước và định dạng.'}</Text>
      {link('Nguồn ảnh', cc0 ? 'https://github.com/MarvinNazari/exercise-images' : adapted ? 'https://fitness.raturi.in/exercises/cable-fly/' : 'https://tamadu.app/en/use-the-exercise-data/')}
      {link('Giấy phép ảnh', cc0 ? 'https://creativecommons.org/publicdomain/zero/1.0/' : adapted ? 'https://creativecommons.org/licenses/by/4.0/' : 'https://creativecommons.org/licenses/by-sa/4.0/')}
    </GymStarSheet> : null}
  </>;
}
