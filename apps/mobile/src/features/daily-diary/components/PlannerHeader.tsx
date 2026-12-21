import React from 'react';
import {Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {AppIcon} from '@/design-system/components/AppIcon';
import {typography} from '@/design-system/tokens/typography';

export function PlannerHeader({trainer,blocked,libraryRef,openLibrary,openExercises}:{
  trainer:boolean;blocked:boolean;libraryRef:React.RefObject<React.ComponentRef<typeof View>|null>;
  openLibrary:()=>void;openExercises:()=>void;
}){
  const {width,fontScale}=useWindowDimensions();
  const narrow=width<=375;
  return <View style={styles.header}>
          <View style={{flexGrow:1, minWidth:130*fontScale}}>
            <Text style={styles.role}>{trainer?'HUẤN LUYỆN VIÊN':'HỌC VIÊN'}</Text>
            <Text accessibilityRole="header" style={[styles.title,narrow && {fontSize:20}]}>Cá nhân hóa</Text>
          </View>
          <View style={styles.links}>
            <Pressable accessibilityRole="button" accessibilityLabel="Bài tập" testID="personalization-exercises" disabled={blocked} style={[styles.link,narrow && {paddingHorizontal:6}]}
              onPress={openExercises}>
              <AppIcon name="workout" size={16} color="white"/><Text style={styles.linkText}>Bài tập</Text>
            </Pressable>
            <View style={styles.divider}/>
            <Pressable accessibilityLabel="Kho giáo án" testID="personalization-library"
              accessibilityRole="button" style={[styles.link,narrow && {paddingHorizontal:6}]} disabled={blocked} onPress={openLibrary}>
              <View ref={libraryRef} collapsable={false}><AppIcon name="knowledge" size={17} color="white"/></View><Text style={styles.linkText}>Kho giáo án</Text>
            </Pressable>
          </View>
        </View>;
}
const styles=StyleSheet.create({
  header:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:4,minHeight:58,paddingHorizontal:2},
  role:{...typography.caption,color:'#F4EDFF',fontSize:10.5,fontWeight:'700',letterSpacing:1.1},
  title:{...typography.h2,fontSize:22,color:'white'},
  links:{flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#FFFFFF40',backgroundColor:'#FFFFFF22',borderRadius:15},
  link:{flexDirection:'row',gap:4,minWidth:60,minHeight:44,paddingHorizontal:9,alignItems:'center',justifyContent:'center'},
  linkText:{...typography.caption,fontSize:12,color:'white',fontWeight:'700'},
  divider:{width:1,height:22,backgroundColor:'#FFFFFF55'},
});
