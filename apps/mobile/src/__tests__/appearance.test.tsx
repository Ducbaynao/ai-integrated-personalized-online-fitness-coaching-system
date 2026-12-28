import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, StyleSheet, Text as NativeText, TextInput as NativeInput, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { AppearanceProvider } from '@/design-system/AppearanceProvider';
import { AppearanceChoices } from '@/features/settings/SettingsScreen';
import { AppearanceControls } from '@/design-system/AppearanceControls';
import { Text, TextInput, View } from '@/design-system/surfaces';
import { nightColor, nightStyle } from '@/design-system/nightPalette';
import { AppearanceContext, useAppearance } from '@/design-system/appearance';

jest.mock('expo-router',()=>({
  ThemeProvider:({children}: React.PropsWithChildren)=>children,
  DarkTheme:{colors:{}},DefaultTheme:{colors:{}},
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme',()=>({__esModule:true,default:jest.fn(()=> 'light')}));
const tap={nativeEvent:{pageX:40,pageY:35}};
function Probe() {
  const {dark}=useAppearance();
  return <View style={{backgroundColor:'#fff'}}><Text testID="probe">{dark?'dark':'light'}</Text></View>;
}
it('toggles, persists, restores and follows live system changes only when requested',async()=>{
  expect(Platform.OS).not.toBe('web');
  await SecureStore.deleteItemAsync('gymstar.appearance.v1');
  const content=<AppearanceProvider><AppearanceControls onOpenSettings={jest.fn()}/><AppearanceChoices/><Probe/></AppearanceProvider>;
  let tree!:renderer.ReactTestRenderer;
  const mount=async()=>act(async()=>{tree=renderer.create(content)});
  const mode=()=>tree.root.findByProps({testID:'probe'}).props.children;
  const press=async(label:string)=>act(async()=>{tree.root.findByProps({accessibilityLabel:label}).props.onPress(tap)});
  await mount();
  expect(mode()).toBe('light');
  await press('Giao diện tối');
  expect(mode()).toBe('dark');
  await act(async()=>{tree.unmount()});
  await mount();
  expect(mode()).toBe('dark');
  expect(tree.root.findByProps({ testID: 'settings-mode-dark' }).props.accessibilityState.checked).toBe(true);
  await press('Theo hệ thống');
  expect(mode()).toBe('light');
  (useColorScheme as jest.Mock).mockReturnValue('dark');
  await act(async()=>{tree.update(<AppearanceProvider><AppearanceControls onOpenSettings={jest.fn()}/><AppearanceChoices/><Probe/></AppearanceProvider>)});
  expect(mode()).toBe('dark');
  await act(async()=>{tree.unmount()});
});
it('preserves layout and on-primary text without mutating shared light styles',()=>{
  const source=Object.freeze({backgroundColor:'#fff',color:'#25223A',padding:8});
  expect(nightStyle([source,false,{color:'white'}])).toEqual([
    {backgroundColor:'#191B2A',color:'#F5F4FF',padding:8},false,{color:'#FFFFFF'}]);
  expect(source.backgroundColor).toBe('#fff');
});

it('supplies readable defaults for unstyled text and fields and preserves nested text inheritance',()=>{
  let tree!:renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<AppearanceContext.Provider value={{mode:'dark',dark:true,error:false,choose:jest.fn()}}>
    <Text>Tiêu đề<Text> đơn vị</Text></Text>
    <TextInput placeholder="Tìm kiếm" />
  </AppearanceContext.Provider>)});
  const [label,span]=tree.root.findAllByType(NativeText);
  expect(StyleSheet.flatten(label.props.style).color).toBe('#F5F4FF');
  expect(StyleSheet.flatten(span.props.style)?.color).toBeUndefined();
  const field=tree.root.findByType(NativeInput);
  expect(StyleSheet.flatten(field.props.style).color).toBe('#F5F4FF');
  expect(field.props.placeholderTextColor).toBe('#ACADC7');
  act(()=>tree.unmount());
});

it('preserves semantic ink, functional alpha and calendar markers',()=>{
  expect(nightColor('rgba(0, 0, 0, 0.9)')).toBe('#F5F4FFE6');
  expect(nightColor('#000f')).toBe('#F5F4FFFF');
  expect(nightColor('#159C91')).toBe('#62E3CA');
  expect(nightStyle({width:5,height:5,backgroundColor:'white'})).toMatchObject({backgroundColor:'white'});
});

function luminance(hex:string){
  return [1,3,5].reduce((sum,start,i)=>{
    const channel=parseInt(hex.slice(start,start+2),16)/255;
    return sum+[0.2126,0.7152,0.0722][i]*(channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4);
  },0);
}
it.each([
  ['#564C6C','#171925'], ['#615B73','#171925'], ['#897B95','#363550'],
  ['#7055DB','#F4F1FF'], ['#706B86','#FFFFFF'], ['#CE3345','#FFF0F1'],
  ['#159C91','#EFFAF6'], ['#FFFFFF','#7050D9'], ['#000000','#FAF9FD'],
])('keeps %s legible on %s in dark mode',(ink,base)=>{
  const fg=luminance(nightColor(ink)), bg=luminance(nightColor(base,'surface'));
  expect((fg+0.05)/(bg+0.05)).toBeGreaterThanOrEqual(4.5);
});
