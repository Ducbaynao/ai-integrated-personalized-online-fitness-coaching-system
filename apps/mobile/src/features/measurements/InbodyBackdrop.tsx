import React, { createContext, useRef } from 'react';
import { Platform, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';

type Target = React.RefObject<React.ComponentRef<typeof View> | null>;
export const InbodyBlurTarget = createContext<Target | undefined>(undefined);

// Android needs an explicit target outside the modal to sample the underlying screen.
export function InbodyBackdrop({ children }: React.PropsWithChildren) {
  const target = useRef<React.ComponentRef<typeof View>>(null);
  if (Platform.OS !== 'android') return <>{children}</>;
  return (
    <InbodyBlurTarget.Provider value={target}>
      <BlurTargetView ref={target} style={{ flex: 1 }}>{children}</BlurTargetView>
    </InbodyBlurTarget.Provider>
  );
}
