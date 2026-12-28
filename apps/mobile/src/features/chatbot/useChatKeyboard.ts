import {useEffect,useState} from 'react';
import {Keyboard, Platform} from 'react-native';

export function useChatKeyboard(){
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    if(Platform.OS==='web' && typeof window!=='undefined' && window.visualViewport){
      const viewport=window.visualViewport;
      const adjust=()=>setVisible(viewport.scale===1 && window.innerHeight-viewport.height>120);
      adjust();
      viewport.addEventListener('resize',adjust);
      return ()=>viewport.removeEventListener('resize',adjust);
    }
    if(!Keyboard?.addListener)return;
    const show=Keyboard.addListener(Platform.OS==='ios'?'keyboardWillShow':'keyboardDidShow',()=>setVisible(true));
    const hide=Keyboard.addListener(Platform.OS==='ios'?'keyboardWillHide':'keyboardDidHide',()=>setVisible(false));
    return ()=>{show?.remove?.();hide?.remove?.();};
  },[]);
  return visible;
}
