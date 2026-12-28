import { LoginTransitionProvider } from '@/features/auth/LoginTransition';
import { agentQa } from '@/services/agentQa';
import { AgentQaRoot } from '@/features/chatbot/AgentQaRoot';
import { useEffect, useRef } from 'react';
import { Linking, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack } from 'expo-router';
import { AppearanceProvider } from '@/design-system/AppearanceProvider';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { SessionGateScreen } from '@/features/auth/SessionGateScreen';
import { queryClient } from '@/services/queryClient';
import { PushReceiptListener } from '@/features/chat/PushReceiptListener';
import { appFontAssets } from '@/design-system/fonts';
import { parseCoachingQrUri } from '@/features/coaching/coachingQrCodec';
import { setPendingCoachingQrIntent, socialQrIntent } from '@/features/coaching/pendingQrIntent';

if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { status, user, isLoading, restoreError, retrySessionRestore } = useAuth();

  const initialLinkHandled = useRef(false);
  useEffect(() => {
    if (status === 'AUTHENTICATED') {
      initialLinkHandled.current = true;
      return;
    }
    let disposed = false;
    const captureUrl = (url: string | null | undefined) => {
      if (disposed || !url) return;
      const social = /^gymstar:\/\/social\?v=1&code=([a-f0-9]{48})$/.exec(url);
      const intent = socialQrIntent('1', social?.[1]);
      if (intent) {
        setPendingCoachingQrIntent(intent);
        return;
      }
      const parsed = parseCoachingQrUri(url);
      if (parsed.ok) {
        setPendingCoachingQrIntent({
          publicCode: parsed.publicCode,
          payloadVersion: parsed.payloadVersion,
        });
      }
    };
    // A newer link takes precedence over a slow initial URL, including across login.
    if (!initialLinkHandled.current) {
      Linking.getInitialURL().then(url => {
        if (disposed || initialLinkHandled.current) return;
        initialLinkHandled.current = true;
        captureUrl(url);
      }).catch(() => {});
    }
    const sub = Linking.addEventListener('url', ({ url }) => {
      initialLinkHandled.current = true;
      captureUrl(url);
    });
    return () => { disposed = true; sub.remove(); };
  }, [status]);

  useEffect(() => {
    if (fontsReady && !isLoading && Platform.OS !== 'web') {
      SplashScreen.hideAsync().catch(() => {
        // Ignored in environments where splash is not available
      });
    }
  }, [fontsReady, isLoading]);

  if (!fontsReady || isLoading) {
    return <SessionGateScreen mode="loading" />;
  }

  if (status === 'RESTORE_FAILED') {
    return (
      <SessionGateScreen
        mode="error"
        message={restoreError}
        onRetry={() => {
          retrySessionRestore().catch(() => {});
        }}
      />
    );
  }

  return (
    <>
    {status === 'AUTHENTICATED' && user ? <PushReceiptListener actor={user.id} /> : null}
    <Stack
      screenOptions={{
        headerShown: false,
      }}
    />
    </>
  );
}

export default function RootLayout() {
  // A load error must not block the app: text then falls back to the system font.
  const [fontsLoaded, fontError] = useFonts(appFontAssets);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppearanceProvider>
        <QueryClientProvider client={queryClient}>
          {agentQa ? <AgentQaRoot ready={fontsLoaded || Boolean(fontError)} /> : (
          <AuthProvider>
            <LoginTransitionProvider>
              <RootNavigator fontsReady={fontsLoaded || Boolean(fontError)} />
            </LoginTransitionProvider>
          </AuthProvider>)}
        </QueryClientProvider>
      </AppearanceProvider>
    </GestureHandlerRootView>
  );
}
