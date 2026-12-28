import { ActivityIndicator, Text, View } from '@/design-system/surfaces';
import {Reveal} from './MotionSurface';
import {PhotoViewer,photoSize,type PhotoOrigin} from './PhotoViewer';
import { templateSubtitle } from '@/features/daily-diary/templatePeriod';
import { SharedMeasurements } from './SharedMeasurements';
import React, { useCallback, useEffect, useRef, useState } from "react";
import { MessageSelectionContext, MessageContentAction } from './MessageBubble';
import { AppState, Dimensions, useWindowDimensions, Image, Platform, StyleSheet } from 'react-native';
import { useFocusEffect } from "expo-router";
import { AppButton } from "@/design-system/components/AppButton";
import { AppIcon } from "@/design-system/components/AppIcon";
import { colors } from "@/design-system/tokens/colors";
import { typography } from "@/design-system/tokens/typography";
import { GymStarSheet } from "@/features/daily-diary/components/GymStarSheet";
import {
  contentApi,
  type Detail,
  type Kind,
  type Target,
} from "@/services/chatContentApi";
import { ApiError } from "@/services/apiClient";
import {
  localCopy,
  releaseLocal,
  saveMedia,
} from "./chatMediaFiles";
import { ChatVoicePlayer } from "./ChatVoicePlayer";
import { SharedSnapshotView, snapshotSummary } from "./SharedSnapshotView";
export { SharedSnapshotView as SnapshotSections } from "./SharedSnapshotView";

export function ChatContentCard(props: React.ComponentProps<typeof ContentCard>) {
  if (props.revoked) return <Text style={s.meta}>Nội dung đã được thu hồi</Text>;
  if (props.kind === "VOICE") return <ChatVoicePlayer quoted={props.quoted} preview={props.preview} target={props.target} id={props.id} mine={props.mine} />;
  return <ContentCard key={props.id} {...props} />;
}
function ContentCard({
  target,
  id,
  kind,
  mine,
  revoked,
  onChange,
  senderName,
  compact,
  initialOpen,
  quoted,preview,onCoverChange,
}: {
  target: Target;
  id: string;
  kind: Kind;
  mine: boolean;
  revoked?: boolean;
  onChange: () => void;
  senderName?: string;
  compact?: boolean;
  initialOpen?: boolean;
  quoted?:boolean;
  preview?:(id:string,uri?:string,label?:string)=>void;
  onCoverChange?: (active: boolean) => void;
}) {
  const {width}=useWindowDimensions();
  const [origin,setOrigin]=useState<PhotoOrigin>();
  const [size,setSize]=useState({width:200,height:150});
  const { channel, thread, live } = target;
  const selected = React.useContext(MessageSelectionContext);
  const [open, setOpen] = useState(!!initialOpen),
    [removed, setRemoved] = useState(false),
    [error, setError] = useState(""),
    [detail, setDetail] = useState<Detail | null>(null),
    [uri, setUri] = useState(""),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!open || !onCoverChange) return;
    onCoverChange(true);
    return () => onCoverChange(false);
  }, [open, onCoverChange]);
  const [visible, setVisible] = useState(false);
  const node = useRef<React.ElementRef<typeof View>>(null),
    lock = useRef(false),
    active = useRef(false),
    epoch = useRef(0);
  const media = kind === "PHOTO" || kind === "VOICE",
    gone = removed || revoked;
  useEffect(() => {
    if (gone || visible || quoted) return;
    if (Platform.OS !== "web") {
      let watching = true;
      const timer = setInterval(() => {
        if (!active.current || !live()) return;
        node.current?.measureInWindow((x, y, width, height) => {
          if (watching && active.current && live() && x + width > 0 && x < Dimensions.get("window").width && width > 0 && height > 0 && y + height > 0 && y < Dimensions.get("window").height) {
            setVisible(true);
            clearInterval(timer);
          }
        });
      }, 750);
      return () => { watching = false; clearInterval(timer); };
    }
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    if (node.current) observer.observe(node.current as unknown as Element);
    return () => observer.disconnect();
  }, [live, visible, gone,quoted]);
  const loadContent=!!(visible||quoted);
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      epoch.current++;
      let current = true,
        resource = "";
      const allowed = () => current && live();
      const clear = () => {
        if (resource) releaseLocal(resource);
        resource = "";
      };
      // Revalidate just the open resource when a socket hint is missed.
      let checking = false;
      let timer: ReturnType<typeof setInterval> | undefined;
      const verifyAccess = async () => {
        if (!allowed() || checking || AppState.currentState === "background" ||
            (typeof document !== "undefined" && document.hidden)) return;
        checking = true;
        try {
          await contentApi.detail({ channel, thread, live: allowed }, id);
        } catch (e) {
          if (allowed() && e instanceof ApiError && [403, 404, 410].includes(e.status)) {
            clear();
            setUri("");
            setDetail(null);
            setConfirm(false);
            setOpen(false);
            setRemoved(true);
          }
        } finally {
          checking = false;
        }
      };
      if (!gone && (open || loadContent))
        void (async () => {
          setError("");
          setUri("");
          setDetail(null);
          try {
            const t = { channel, thread, live: allowed };
            const d = await contentApi.detail(t, id);
            if (!allowed()) return;
            if (media && (kind === "PHOTO" || open)) {
              const bytes = await contentApi.bytes(t, id);
              if (!allowed()) return;
              resource = localCopy(bytes, d.mime!, `${id}-${retry}`);
            }
            if (allowed()) {
              if (open) timer = setInterval(verifyAccess, 3500);
              setDetail(d);
              setUri(resource);
            }
          } catch (e) {
            if (allowed()) {
              clear();
              setUri("");
              if (e instanceof ApiError && e.status === 410) setRemoved(true);
              else
                setError(
                  e instanceof ApiError && [403, 404].includes(e.status)
                    ? "Bạn không còn quyền xem nội dung này."
                    : e instanceof ApiError && e.status === 503
                      ? "Dịch vụ media tạm thời chưa sẵn sàng."
                      : "Chưa tải được nội dung. Hãy kiểm tra mạng và thử tải lại.",
                );
            }
          }
        })();
      return () => {
        if (timer) clearInterval(timer);
        active.current = false;
        epoch.current++;
        lock.current = false;
        setBusy(false);
        current = false;
        clear();
        setUri("");
        setDetail(null);
      };
    }, [channel, thread, live, id, gone, kind, media, open, loadContent, retry]),
  );
  const allowed = () => active.current && live();
  const download = async () => {
    if (lock.current || !allowed()) return;
    const started = epoch.current;
    const valid = () => allowed() && started === epoch.current;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const t = { channel, thread, live: valid };
      const d = await contentApi.detail(t, id);
      const bytes = await contentApi.bytes(t, id);
      if (valid()) await saveMedia(bytes, d.mime!, id, valid);
    } catch {
      if (valid())
        setError("Chưa tải xuống được. Kiểm tra quyền và thử lại.");
    } finally {
      if (valid()) { lock.current = false; setBusy(false); }
    }
  };
  const revoke = async () => {
    if (lock.current || !allowed()) return;
    lock.current = true;
    setBusy(true);
    try {
      await contentApi.revoke({ ...target, live: allowed }, id);
      if (allowed()) {
        setRemoved(true);
        setOpen(false);
        onChange();
      }
    } catch {
      if (allowed()) setError("Chưa thu hồi được. Hãy thử lại.");
    } finally {
      lock.current = false;
      if (allowed()) setBusy(false);
    }
  };
  useEffect(()=>{
    if(!uri || compact || Platform.OS!=='web')return;
    let active=true;
    Image.getSize(uri,(w,h)=>{if(active && w && h)setSize({width:w,height:h});},()=>{});
    return ()=>{active=false;};
  },[uri,compact]);
  const titlePreview=detail?.snapshot?.template?.name;
  useEffect(()=>{
    preview?.(id,uri||undefined,titlePreview);
    return ()=>preview?.(id);
  },[preview,id,uri,titlePreview]);
  if (gone) return <Text style={s.meta}>Nội dung đã được thu hồi</Text>;
  const title =
    kind === "PHOTO"
      ? "Ảnh"
      : kind === "VOICE"
        ? "Tin nhắn âm thanh"
        : kind === "PLAN"
          ? "Giáo án được chia sẻ"
          : "Số đo được chia sẻ";
  const openContent = () => {
    // The focus effect revokes the thumbnail URL before loading the viewer copy.
    if(kind==='PHOTO'){
      setOrigin(undefined);
      node.current?.measureInWindow?.((x,y,width,height)=>setOrigin({x,y,width,height}));
      setUri('');
    }
    setOpen(true);
  };
  const time =
    detail && Number.isFinite(Date.parse(detail.sharedAt))
      ? new Date(detail.sharedAt)
      : null;
  return (
    <View ref={node} style={[s.content,kind==='PHOTO'?{minWidth:0,alignSelf:mine?'flex-end':'flex-start'}:{width:Math.min(310,(width-32)*0.77)}]}>
      {kind === "PHOTO" ? (
        <MessageContentAction
          accessibilityRole="button"
          accessibilityLabel="Mở ảnh đã nhận"
          onPress={openContent}
          style={[s.thumbnail,photoSize(size.width,size.height,width),uri && {backgroundColor:"transparent"}, compact && {width:124,height:124,overflow:"hidden"}, selected && { backgroundColor: colors.brand[100] }]}
        >
          {uri ? (
            <Reveal key={uri} duration={180} style={s.image}>
            <Image fadeDuration={0}
              accessibilityLabel="Ảnh thu nhỏ"
              onLoad={({nativeEvent:{source}})=>{if(source?.width && source.height)setSize({width:source.width,height:source.height});}}
              onError={() => {
                setUri("");
                setError("Không giải mã được ảnh. Hãy thử tải lại.");
              }}
              source={{ uri }}
              resizeMode={compact ? "cover" : "contain"}
              style={s.image}
            />
            </Reveal>
          ) : error ? (
            <Text style={s.meta}>Ảnh chưa tải được</Text>
          ) : visible ? (
            <ActivityIndicator color={colors.brand[500]} />
          ) : (
            <AppIcon name="photo" color={colors.brand[500]} />
          )}
        </MessageContentAction>

      ) : (
        <MessageContentAction
          accessibilityRole="button"
          accessibilityLabel={kind === "PLAN" ? "Xem lịch" : "Xem chỉ số"}
          onPress={openContent}
          style={[s.card, kind==="METRICS"?{backgroundColor:"#ECF9F5",borderColor:"#CCEDE5"}:{backgroundColor:"#EEF3FF"}, selected && { backgroundColor: colors.brand[100] }]}
        >
          <View style={{flexDirection:'row',gap:6,alignItems:'center'}}>
            <AppIcon name={kind==='PLAN'?'calendar':'measurement'} size={18} color={colors.brand[600]}/>
            <Text style={s.link}>{kind === 'PLAN' ? 'Giáo án' : 'Số đo cơ thể'}</Text>
          </View>
          {kind==='PLAN' && detail?.snapshot?.template && <>
            <Text style={s.title}>{detail.snapshot.template.name}</Text>
            <Text style={s.meta}>{templateSubtitle(detail.snapshot.template)}</Text>
          </>}
          {detail?.snapshot && kind === "METRICS" ? <SharedMeasurements snapshot={detail.snapshot} compact /> : null}
          {detail?.snapshot && kind === "PLAN" && !detail.snapshot.template ? (
            <Text style={s.meta}>{snapshotSummary(detail.snapshot)}</Text>
          ) : null}
          <Text style={s.link}>
            {kind === "PLAN" ? "Xem giáo án" : "Xem chỉ số"} →
          </Text>
        </MessageContentAction>
      )}
      {error && !open ? (
        <MessageContentAction
          accessibilityRole="button"
          accessibilityLabel="Thử tải lại"
          onPress={() => {
            setVisible(true);
            setRetry((x) => x + 1);
          }}
          style={s.retry}
        >
          <Text style={s.link}>Thử tải lại</Text>
        </MessageContentAction>
      ) : null}
      {open && kind==="PHOTO" && !error ? <PhotoViewer origin={origin} busy={busy} uri={uri} close={()=>{setUri("");setOpen(false);}} fail={()=>setError("Không giải mã được ảnh.")}>
        {detail && <AppButton label="Tải ảnh" variant="secondary" loading={busy} disabled={busy} onPress={()=>void download()}/>}
      </PhotoViewer> : open ? (
        <GymStarSheet
          title={title}
          onClose={() => {
            setOpen(false);
            setConfirm(false);
          }}
        >
          {error ? (
            <Text accessibilityRole="alert" style={s.meta}>
              {error}
            </Text>
          ) : null}
          {!detail && !error ? (
            <ActivityIndicator color={colors.brand[500]} />
          ) : null}
          {error ? (
            <AppButton
              label="Thử tải lại"
              variant="secondary"
              onPress={() => setRetry((x) => x + 1)}
            />
          ) : null}
          {media && detail ? (
            <AppButton
              label="Tải ảnh"
              variant="secondary"
              loading={busy}
              disabled={busy}
              onPress={() => void download()}
            />
          ) : null}
          {detail?.snapshot ? (
            <>
              {kind !== "PLAN" ? <Text style={s.meta}>
                {mine ? "Bạn" : senderName || "Người gửi"}
                {time
                  ? ` · Chia sẻ lúc ${time.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: detail.snapshot.timezone })} · ${time.toLocaleDateString("vi-VN", { timeZone: detail.snapshot.timezone })}`
                  : ""}
              </Text> : null}
              <SharedSnapshotView snapshot={detail.snapshot} />
            </>
          ) : null}
          {!media && mine && detail ? (
            <View style={{ gap: 8 }}>
              <MessageContentAction
                accessibilityRole="button"
                accessibilityLabel="Thu hồi chia sẻ"
                disabled={busy}
                onPress={() => setConfirm(true)}
                style={s.retry}
              >
                <Text style={s.link}>Thu hồi chia sẻ…</Text>
              </MessageContentAction>
              {confirm ? (
                <>
                  <Text style={s.meta}>
                    Thu hồi nội dung trong hội thoại? Bản người nhận đã lưu bên
                    ngoài không bị xóa.
                  </Text>
                  <AppButton
                    label="Xác nhận thu hồi"
                    tone="danger"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void revoke()}
                  />
                  <AppButton
                    label="Giữ chia sẻ"
                    variant="secondary"
                    onPress={() => setConfirm(false)}
                  />
                </>
              ) : null}
            </View>
          ) : null}
        </GymStarSheet>
      ) : null}
    </View>
  );
}
const s = StyleSheet.create({
  content: { gap: 6, minWidth: 160, maxWidth: "100%" },
  thumbnail: {
    width: 200,
    maxWidth: "100%",
    height: 150,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: colors.neutral[100],
    alignItems: "center",
    justifyContent: "center",
  },
  image: { width: "100%", height: "100%" },
  card: {
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderRadius: 16,
    backgroundColor: colors.brand[50],
  },
  audio: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 20,
    backgroundColor: colors.brand[50],
  },
  title: { ...typography.label, color: colors.neutral[900], flexShrink: 1 },
  meta: { ...typography.bodySmall, color: colors.neutral[500] },
  link: { ...typography.label, color: colors.brand[600] },
  retry: { minHeight: 44, justifyContent: "center" },
});
