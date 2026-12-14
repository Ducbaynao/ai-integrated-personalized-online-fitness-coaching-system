import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ApiError } from '@/types/auth';
import { downloadAuthenticated } from '@/services/apiClient';
import { measurementApi } from '@/services/measurementApi';
import { localCopy, releaseLocal } from '../chat/chatMediaFiles';
import { UploadProgressPhotoModal } from './components/UploadProgressPhotoModal';

export function ProgressThumbnail({ id, large: gallery }: { id: string; large?: boolean }) {
  const [uri, setUri] = useState('');
  const [large, enlarge] = useState(false);
  const [failure, fail] = useState<number | 'decode'>();
  const [attempt, retry] = useState(0);
  useFocusEffect(useCallback(() => {
    let resource = '';
    const controller = new AbortController();
    const live = () => !controller.signal.aborted;
    fail(undefined);
    void downloadAuthenticated('/measurements/progress-photos/' + encodeURIComponent(id) + '/file', false, live, controller.signal)
      .then(bytes => {
        if (!live()) return;
        const mime = bytes[0] === 137 ? 'image/png' : bytes[0] === 255 ? 'image/jpeg' : 'image/webp';
        resource = localCopy(bytes, mime, id);
        setUri(resource);
      }).catch(error => { if (live()) fail(error instanceof ApiError ? error.status : 500); });
    return () => {
      controller.abort();
      if (resource) releaseLocal(resource);
      enlarge(false);
      setUri('');
    };
  }, [id, attempt]));
  if (failure !== undefined) {
    const denied = failure === 403 || failure === 401;
    const message = denied ? 'Bạn không có quyền xem ảnh này.'
      : failure === 404 ? 'Ảnh hiện không khả dụng.'
      : failure === 0 ? 'Không thể kết nối để tải ảnh.'
      : failure === 'decode' ? 'Không đọc được ảnh.' : 'Chưa tải được ảnh.';
    return <View style={{ maxWidth: gallery ? '100%' : 150, padding: 8 }}>
      <Text accessibilityRole="alert">{message}</Text>
      {!denied && <Pressable accessibilityRole="button" accessibilityLabel="Thử lại tải ảnh"
        onPress={() => retry(v => v + 1)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ color: '#5439b4' }}>Thử lại</Text>
      </Pressable>}
    </View>;
  }
  const onImageError = () => { enlarge(false); fail('decode'); };
  if (!uri) return <ActivityIndicator />;
  return <>
    <Pressable accessibilityRole="button" style={gallery ? {width:'100%'} : undefined} accessibilityLabel="Phóng to ảnh tiến độ"  onPress={() => enlarge(true)}>
      <Image source={{uri}} onError={onImageError} style={gallery ? {width:'100%',aspectRatio:1,borderRadius:12} : {width:76,height:76,borderRadius:12}} />
    </Pressable>
    {large && <Modal visible onRequestClose={() => enlarge(false)}>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng ảnh" onPress={() => enlarge(false)} style={{flex:1,backgroundColor:'#111'}}>
        <Image source={{uri}} onError={onImageError} resizeMode="contain" style={{flex:1}} />
        <Text style={{color:'white',alignSelf:'center',padding:28}}>Đóng</Text>
      </Pressable>
    </Modal>}
  </>;
}

export function ProgressPreview({ actor }: { actor: string }) {
  const router = useRouter();
  const [ids, setIds] = useState<string[]>();
  const [open, show] = useState(false);
  const [busy, uploading] = useState(false);
  const [error, fail] = useState(false);
  const [version, refresh] = useState(0);
  const active = React.useRef(false);
  useFocusEffect(useCallback(() => {
    active.current = true;
    let live = true;
    fail(false);
    void measurementApi.listProgressPhotos({size:2}).then(page => {
      if (live) setIds(page.content.filter(photo => photo.studentId === actor).map(photo => photo.id));
    }).catch(() => { if (live) fail(true); });
    return () => { live = false; active.current = false; setIds(undefined); show(false); };
  }, [actor, version]));
  return <View style={{padding:16,gap:12,backgroundColor:'white',borderRadius:18}}>
    <Pressable accessibilityRole="button" onPress={() => router.push('/progress?section=photos' as never)} style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',minHeight:44}}>
      <Text style={{fontWeight:'700',fontSize:17}}>Ảnh tiến độ</Text><Text>Xem tất cả ›</Text>
    </Pressable>
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:10}}>
      <Pressable accessibilityRole="button" onPress={() => show(true)} style={{padding:12,backgroundColor:'#f2efff',borderRadius:12}}>
        <Text style={{color:'#5439b4'}}>＋ Thêm ảnh</Text>
      </Pressable>
      {error ? <Text accessibilityRole="button" onPress={() => refresh(v => v+1)}>Chưa tải được danh sách ảnh. Thử lại</Text> : !ids ? <ActivityIndicator /> : ids.length ? ids.map(id => <ProgressThumbnail key={id} id={id}/>) : <Text>Chưa có ảnh</Text>}
    </View>
    {open && <UploadProgressPhotoModal visible isDark={false} isSubmitting={busy} onClose={() => show(false)} onSubmit={async params => {
      uploading(true);
      try {
        await measurementApi.uploadProgressPhoto(params, () => active.current);
        if (active.current) { show(false); refresh(v => v+1); }
      } finally { if (active.current) uploading(false); }
    }}/>}
  </View>;
}
