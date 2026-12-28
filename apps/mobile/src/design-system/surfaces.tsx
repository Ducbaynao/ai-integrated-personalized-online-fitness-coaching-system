import React from 'react';
import * as RN from 'react-native';
import { SafeAreaView as SafeArea } from 'react-native-safe-area-context';
import { useAppearance } from './appearance';
import { nightColor, nightStyle } from './nightPalette';

// Native Text defaults to black. Nested spans must inherit their parent's
// colour (for example a white label inside a primary action).
const InsideText = React.createContext(false);
const readableText = { color: '#F5F4FF' };
const inputDefaults = { color: '#F5F4FF' };

// Preserve the native component's props, instance ref and list generics.
// Pressable resolves its style only after it receives the interaction state.
function themed<T extends React.ElementType>(Native:T):T {
  const text = Object.is(Native,RN.Text) || Object.is(Native,RN.Animated.Text);
  const input = Object.is(Native,RN.TextInput);
  const Surface=React.forwardRef<unknown,Record<string,unknown>>((props,ref)=>{
    const {dark}=useAppearance();
    const nested = React.useContext(InsideText);
    const resolved: Record<string,unknown> = {...props,ref};
    if(dark){
      for(const key of ['style','contentContainerStyle','columnWrapperStyle','ListHeaderComponentStyle','ListFooterComponentStyle'] as const){
        const style=props[key];
        if(style) Object.assign(resolved,{[key]:typeof style==='function'
          ? (state:unknown)=>nightStyle(style(state)):nightStyle(style)});
      }
      for(const key of ['placeholderTextColor','selectionColor','cursorColor','color','tintColor']){
        const color=props[key];
        if(typeof color==='string') Object.assign(resolved,{[key]:nightColor(color)});
      }
      if(text && !nested) resolved.style=[readableText,resolved.style];
      if(input) {
        resolved.style=[inputDefaults,resolved.style];
        resolved.placeholderTextColor ??= '#ACADC7';
        resolved.selectionColor ??= '#9E82FF70';
        resolved.cursorColor ??= '#BCA8FF';
        resolved.keyboardAppearance ??= 'dark';
      }
    }
    const element = React.createElement(Native as React.ElementType,resolved);
    return text && !nested ? <InsideText.Provider value={true}>{element}</InsideText.Provider> : element;
  });
  Surface.displayName='GymStarSurface';
  return Surface as unknown as T;
}
export const View=themed(RN.View);
// eslint-disable-next-line @typescript-eslint/no-redeclare -- preserve native instance type alongside value
export type View=RN.View;
export const Text=themed(RN.Text);
// eslint-disable-next-line @typescript-eslint/no-redeclare -- preserve native instance type alongside value
export type Text=RN.Text;
export const TextInput=themed(RN.TextInput);
// eslint-disable-next-line @typescript-eslint/no-redeclare -- preserve native instance type alongside value
export type TextInput=RN.TextInput;
export const Pressable=themed(RN.Pressable);
export const ScrollView=themed(RN.ScrollView);
// eslint-disable-next-line @typescript-eslint/no-redeclare -- preserve native instance type alongside value
export type ScrollView=RN.ScrollView;
export const FlatList=themed(RN.FlatList);
// eslint-disable-next-line @typescript-eslint/no-redeclare -- preserve native instance type alongside value
export type FlatList<ItemT>=RN.FlatList<ItemT>;
export const TouchableOpacity=themed(RN.TouchableOpacity);
// eslint-disable-next-line @typescript-eslint/no-redeclare -- preserve native instance type alongside value
export type TouchableOpacity=RN.TouchableOpacity;
export const KeyboardAvoidingView=themed(RN.KeyboardAvoidingView);
export const ActivityIndicator=themed(RN.ActivityIndicator);
export const SafeAreaView=themed(SafeArea);
export const AnimatedView=themed(RN.Animated.View);
export const AnimatedText=themed(RN.Animated.Text);
export const AnimatedScrollView=themed(RN.Animated.ScrollView);
