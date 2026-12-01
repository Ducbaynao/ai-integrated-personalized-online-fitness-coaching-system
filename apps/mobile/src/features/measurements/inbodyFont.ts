import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { BeVietnamPro_400Regular, BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro';

export async function loadInbodyFonts(isCurrent: () => boolean) {
  const fonts: Uint8Array[] = [];
  for (const module of [BeVietnamPro_400Regular, BeVietnamPro_700Bold]) {
    if (!isCurrent()) return null;
    const asset = Asset.fromModule(module);
    await asset.downloadAsync();
    if (!isCurrent()) return null;
    const uri = asset.localUri ?? asset.uri;
    if (Platform.OS === 'web') {
      const response = await fetch(uri);
      if (!response.ok) throw new Error('Không tải được font PDF.');
      fonts.push(new Uint8Array(await response.arrayBuffer()));
    } else fonts.push(await new File(uri).bytes());
  }
  return isCurrent() ? fonts : null;
}
