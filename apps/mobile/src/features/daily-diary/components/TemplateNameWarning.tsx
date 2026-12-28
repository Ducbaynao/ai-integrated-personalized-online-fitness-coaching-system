import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import {AppIcon} from '@/design-system/components/AppIcon';
import {GymStarSheet} from './GymStarSheet';
import {plannerColors as c} from './plannerColors';

type Entry = {id: string; name: string};
export type NameConflict = {name: string; suggestion: string};
export const checkFailed = 'Chưa kiểm tra được tên trong kho. Hãy thử lưu lại.';

function key(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function duplicateName(library: Entry[], value: string, currentId?: string): NameConflict | null {
  const name = value.trim();
  const used = new Set(library.filter(item => item.id !== currentId).map(item => key(item.name)));
  if (!used.has(key(name))) return null;
  const base = name.replace(/\s+\(\d+\)$/, '');
  for (let n = 2; ; n++) {
    const suffix = ' (' + n + ')';
    // Match the service's 160 UTF-16 unit limit without splitting a surrogate pair.
    const prefix = base.slice(0, 160 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
    const suggestion = prefix + suffix;
    if (!used.has(key(suggestion))) return {name, suggestion};
  }
}

export function TemplateNameWarning({conflict, editing, rename, keep, cancel}: {
  conflict: NameConflict; editing: boolean; rename: (name: string) => void; keep: () => void; cancel: () => void;
}) {
  return <GymStarSheet bottom swipeDown title="Trùng tên giáo án" onClose={cancel}
    footer={<View style={styles.actions}>
      <Pressable accessibilityRole="button" testID="duplicate-keep" onPress={keep}
        accessibilityHint={editing?'Cập nhật giáo án đang sửa với tên trùng':'Tạo thêm một giáo án cùng tên'}
        style={({pressed})=>[styles.action,styles.secondary,pressed && styles.pressed]}>
        <Text style={styles.keep}>Vẫn lưu</Text>
      </Pressable>
      <Pressable accessibilityRole="button" testID="duplicate-rename" onPress={()=>rename(conflict.suggestion)}
        accessibilityHint="Điền tên gợi ý để bạn chỉnh sửa trước khi lưu"
        style={({pressed})=>[styles.action,styles.primary,pressed && styles.pressed]}>
        <AppIcon name="edit" color="#fff" size={16}/>
        <Text style={styles.rename}>Đổi tên</Text>
      </Pressable>
    </View>}>
    <View style={styles.body}>
      <Text style={styles.note}>{editing?'Chỉ giáo án đang sửa được cập nhật.':'Lưu cùng tên sẽ tạo một bản riêng.'}</Text>
      <View style={styles.suggestion}>
        <View style={styles.icon}><AppIcon name="knowledge" color={c.violet} size={20}/></View>
        <View style={styles.name}>
          <Text style={styles.label}>Tên gợi ý</Text>
          <Text selectable style={styles.value}>{conflict.suggestion}</Text>
        </View>
      </View>
    </View>
  </GymStarSheet>;
}

const styles=StyleSheet.create({
  body:{paddingHorizontal:4,gap:12},
  note:{color:c.dim,fontSize:14,lineHeight:20},
  suggestion:{backgroundColor:c.soft,borderRadius:16,padding:12,flexDirection:'row',alignItems:'center',gap:11},
  icon:{width:38,height:38,borderRadius:12,backgroundColor:'#fff',alignItems:'center',justifyContent:'center'},
  name:{flex:1,minWidth:0,gap:2},
  label:{color:c.violet,fontSize:12,fontWeight:'600'},
  value:{color:c.ink,fontSize:16,fontWeight:'700',lineHeight:22},
  actions:{flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:16,paddingTop:2,paddingBottom:16},
  action:{flex:1,minHeight:44,borderRadius:14,flexDirection:'row',justifyContent:'center',alignItems:'center',paddingHorizontal:8,paddingVertical:9,gap:6},
  secondary:{backgroundColor:c.canvas},
  primary:{backgroundColor:c.accent,flex:1.2},
  pressed:{opacity:0.8},
  keep:{color:c.ink,fontWeight:'600',fontSize:14,flexShrink:1,textAlign:'center'},
  rename:{color:'#fff',fontWeight:'700',fontSize:14,flexShrink:1,textAlign:'center'},
});
