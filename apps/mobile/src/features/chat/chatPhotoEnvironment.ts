import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { isRunningInExpoGo } from 'expo';

/** Native ExpoGo detection also covers clients with incomplete Constants metadata. */
export function usesChatSystemPhotoPicker(): boolean {
  return Platform.OS === 'web' || isRunningInExpoGo()
    || Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    || Constants.appOwnership === 'expo';
}
