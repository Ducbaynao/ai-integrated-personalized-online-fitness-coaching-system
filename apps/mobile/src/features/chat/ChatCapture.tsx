import React, { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import { AppButton } from "@/design-system/components/AppButton";

export function ChatCapture({
  picked,
  album,
}: {
  picked: (uri: string) => void;
  album: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [available, setAvailable] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      stream: MediaStream | undefined;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error();
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (!active) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = media;
        if (video.current) {
          video.current.srcObject = media;
          await video.current.play();
        }
      } catch {
        if (active)
          setError(
            "Camera không khả dụng. Kiểm tra quyền camera hoặc chọn ảnh từ album.",
          );
      }
    })();
    return () => {
      active = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  function capture() {
    const source = video.current;
    if (!source?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = source.videoWidth;
    canvas.height = source.videoHeight;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
    picked(canvas.toDataURL("image/jpeg", 0.88));
  }
  return (
    <>
      {!error ? (
        <video
          ref={video}
          muted
          playsInline
          onLoadedData={() => setAvailable(true)}
          style={{ width: "100%", maxHeight: 320 }}
        />
      ) : (
        <Text accessibilityRole="alert">{error}</Text>
      )}
      <AppButton label="Chụp ảnh" disabled={!available} onPress={capture} />
      <AppButton
        label="Chọn ảnh từ album"
        variant="secondary"
        onPress={album}
      />
    </>
  );
}
