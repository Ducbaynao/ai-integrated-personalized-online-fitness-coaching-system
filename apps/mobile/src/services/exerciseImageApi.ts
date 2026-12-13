import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { downloadAuthenticated } from './apiClient';
import { normalizeExerciseId } from './exerciseApi';

export async function loadExerciseImage(
  exerciseId: string, mediaId: string | undefined, live: () => boolean, signal: AbortSignal,
): Promise<string> {
  if (!normalizeExerciseId(exerciseId) || (mediaId && !normalizeExerciseId(mediaId))) {
    throw new RangeError('Invalid exercise image identifier');
  }
  const path = mediaId
    ? `/exercises/${exerciseId}/media/${mediaId}/content`
    : `/exercises/${exerciseId}/image`;
  const bytes = await downloadAuthenticated(path, false, live, signal);
  const png = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if ((!png && !jpeg) || bytes.length > 10 * 1024 * 1024) throw new Error('Invalid exercise image');
  if (!live() || signal.aborted) throw new Error('Image request cancelled');
  if (Platform.OS === 'web') {
    return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: png ? 'image/png' : 'image/jpeg' }));
  }
  const file = new File(Paths.cache, `exercise-${exerciseId}-${mediaId ?? 'thumbnail'}-${Date.now()}-${Math.random().toString(36).slice(2)}.${png ? 'png' : 'jpg'}`);
  try {
    file.create();
    file.write(bytes);
    return file.uri;
  } catch (error) {
    releaseExerciseImage(file.uri);
    throw error;
  }
}

export function releaseExerciseImage(uri: string): void {
  if (Platform.OS === 'web') {
    if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
  } else if (uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/') && !uri.includes('/../')) {
    try { const file = new File(uri); if (file.exists) file.delete(); } catch { /* OS cache may be gone. */ }
  }
}
