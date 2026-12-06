package com.fitnesscoaching.platform.modules.chat;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Semaphore;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class ChatMediaInspector {
    private static final long MAX_IMAGE_PIXELS = 32_000_000L;
    record Media(String kind, String mime, String filename, Integer durationMs) {}
    private final ObjectMapper json;
    private final Semaphore slots = new Semaphore(2);
    ChatMediaInspector(ObjectMapper json) { this.json = json; }

    Media inspect(byte[] bytes, String declared) {
        if (bytes == null || bytes.length == 0 || bytes.length > ChatAttachmentPolicy.MAX_BYTES)
            throw new ChatFailure("CHAT_ATTACHMENT_SIZE_INVALID",400);
        String type = Objects.toString(declared,"").split(";")[0].strip().toLowerCase(Locale.ROOT);
        if ("image/jpg".equals(type)) type = "image/jpeg";
        String codec = switch (type) {
            case "image/jpeg" -> "mjpeg";
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            case "audio/webm" -> "opus";
            case "audio/mp4","audio/m4a","audio/x-m4a" -> "aac";
            default -> throw invalid();
        };
        boolean voice = type.startsWith("audio/");
        if (!voice) {
            return inspectImage(bytes, type, codec);
        }
        String demux = "opus".equals(codec) ? "matroska,webm" : "mov,mp4,m4a,3gp,3g2,mj2";
        if (!slots.tryAcquire()) throw new ChatFailure("CHAT_MEDIA_BUSY",503);
        Path dir = null;
        try {
            dir = Files.createTempDirectory("gymstar-media-");
            Path input = dir.resolve("input");
            Path output = dir.resolve("result");
            Files.write(input,bytes);
            List<String> limits = List.of("-v","error","-protocol_whitelist","file,pipe","-format_whitelist",demux,"-max_alloc","67108864");
            var probe = new ArrayList<>(List.of("ffprobe"));
            probe.addAll(limits);
            probe.addAll(List.of("-show_entries","stream=codec_name,width,height:format=format_name","-of","json",input.toString()));
            var info = json.readTree(run(probe,output));
            var streams = info.path("streams");
            if (streams.size()!=1 || !codec.equals(streams.get(0).path("codec_name").asText()) ||
                    !demux.equals(info.path("format").path("format_name").asText())) throw invalid();
            var decode = new ArrayList<>(List.of("ffmpeg","-nostdin","-xerror","-threads","1"));
            decode.addAll(limits);
            decode.addAll(List.of("-i",input.toString(),"-map","0:0","-t","121","-af","asetpts=N/SR/TB","-progress","pipe:1","-f","null","-"));
            String progress = run(decode,output);
            long micros = progress.lines().filter(s->s.startsWith("out_time_us="))
                    .map(s->s.substring(12)).filter(s->s.matches("[0-9]+")).mapToLong(Long::parseLong).max().orElse(0);
            if (micros<1000 || micros>120_000_000L) throw new ChatFailure("CHAT_AUDIO_DURATION_INVALID",400);
            boolean web = "opus".equals(codec);
            return new Media("VOICE",web?"audio/webm":"audio/mp4",web?"voice.webm":"voice.m4a",(int)((micros+999)/1000));
        } catch (IOException e) {
            throw new ChatFailure("CHAT_MEDIA_INSPECTOR_UNAVAILABLE",503);
        } finally {
            if (dir!=null) {
                for (Path path:List.of(dir.resolve("result"),dir.resolve("input"),dir)) {
                    try { Files.deleteIfExists(path); } catch (IOException ignored) { path.toFile().deleteOnExit(); }
                }
            }
            slots.release();
        }
    }

    private Media inspectImage(byte[] bytes, String type, String codec) {
        if ("image/webp".equals(type)) {
            if (!validWebp(bytes)) throw invalid();
            return new Media("PHOTO", "image/webp", "photo.webp", null);
        }
        if ("image/jpeg".equals(type) && !startsWith(bytes, (byte) 0xff, (byte) 0xd8, (byte) 0xff)) throw invalid();
        if ("image/png".equals(type) && !startsWith(bytes, (byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) throw invalid();
        if (!slots.tryAcquire()) throw new ChatFailure("CHAT_MEDIA_BUSY", 503);
        try {
            ImageIO.setUseCache(false);
            try (ImageInputStream stream = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
                if (stream == null) throw invalid();
                Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
                if (!readers.hasNext()) throw invalid();
                ImageReader reader = readers.next();
                try {
                    reader.setInput(stream, true, true);
                    String format = Objects.toString(reader.getFormatName(), "").toLowerCase(Locale.ROOT);
                    if ("image/jpeg".equals(type) && !"jpeg".equals(format) && !"jpg".equals(format)) throw invalid();
                    if ("image/png".equals(type) && !"png".equals(format)) throw invalid();
                    int width = reader.getWidth(0);
                    int height = reader.getHeight(0);
                    long pixels = (long) width * height;
                    if (width <= 0 || height <= 0 || pixels <= 0 || pixels > MAX_IMAGE_PIXELS) throw invalid();
                    if (reader.read(0) == null) throw invalid();
                    return new Media("PHOTO", type, "photo." + ("mjpeg".equals(codec) ? "jpg" : codec), null);
                } finally {
                    reader.dispose();
                }
            }
        } catch (ChatFailure failure) {
            throw failure;
        } catch (Exception malformed) {
            throw invalid();
        } finally {
            slots.release();
        }
    }

    private static boolean validWebp(byte[] bytes) {
        if (bytes.length < 21) return false;
        if (bytes[0] != 'R' || bytes[1] != 'I' || bytes[2] != 'F' || bytes[3] != 'F') return false;
        if (bytes[8] != 'W' || bytes[9] != 'E' || bytes[10] != 'B' || bytes[11] != 'P') return false;
        long riffSize = Integer.toUnsignedLong(le32(bytes, 4));
        if (riffSize + 8 > bytes.length || riffSize < 12) return false;
        String chunk = new String(bytes, 12, 4, StandardCharsets.US_ASCII);
        long chunkSize = Integer.toUnsignedLong(le32(bytes, 16));
        if (20 + chunkSize > bytes.length) return false;
        int width;
        int height;
        switch (chunk) {
            case "VP8 " -> {
                if (bytes.length < 30 || chunkSize < 10) return false;
                if ((bytes[23] & 0xff) != 0x9d || (bytes[24] & 0xff) != 0x01 || (bytes[25] & 0xff) != 0x2a) return false;
                width = le16(bytes, 26) & 0x3fff;
                height = le16(bytes, 28) & 0x3fff;
            }
            case "VP8L" -> {
                if (bytes.length < 25 || chunkSize < 5 || (bytes[20] & 0xff) != 0x2f) return false;
                int bits = le32(bytes, 21);
                width = (bits & 0x3fff) + 1;
                height = ((bits >> 14) & 0x3fff) + 1;
            }
            case "VP8X" -> {
                if (bytes.length < 30 || chunkSize < 10) return false;
                width = 1 + le24(bytes, 24);
                height = 1 + le24(bytes, 27);
            }
            default -> {
                return false;
            }
        }
        long pixels = (long) width * height;
        return width > 0 && height > 0 && pixels > 0 && pixels <= MAX_IMAGE_PIXELS;
    }

    private static boolean startsWith(byte[] bytes, int... prefix) {
        if (bytes.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) {
            if ((bytes[i] & 0xff) != (prefix[i] & 0xff)) return false;
        }
        return true;
    }

    private static int le16(byte[] b, int off) {
        return (b[off] & 0xff) | ((b[off + 1] & 0xff) << 8);
    }

    private static int le24(byte[] b, int off) {
        return (b[off] & 0xff) | ((b[off + 1] & 0xff) << 8) | ((b[off + 2] & 0xff) << 16);
    }

    private static int le32(byte[] b, int off) {
        return (b[off] & 0xff) | ((b[off + 1] & 0xff) << 8) | ((b[off + 2] & 0xff) << 16) | ((b[off + 3] & 0xff) << 24);
    }
    byte[] playbackMp4(byte[] webm) {
        if (!slots.tryAcquire()) throw new ChatFailure("CHAT_MEDIA_BUSY",503);
        Path dir=null;
        try {
            dir=Files.createTempDirectory("gymstar-playback-");
            Path input=dir.resolve("input.webm");
            Path output=dir.resolve("voice.m4a");
            Files.write(input,webm);
            run(List.of("ffmpeg","-nostdin","-v","error","-xerror","-threads","1",
                    "-protocol_whitelist","file,pipe","-format_whitelist","matroska,webm",
                    "-max_alloc","67108864","-i",input.toString(),"-map","0:a:0",
                    "-c:a","aac","-b:a","128k","-ar","44100","-ac","1",
                    "-movflags","+faststart","-f","mp4",output.toString()),dir.resolve("progress"));
            if (Files.size(output)==0 || Files.size(output)>ChatAttachmentPolicy.MAX_BYTES) throw invalid();
            return Files.readAllBytes(output);
        } catch (IOException e) {
            throw new ChatFailure("CHAT_MEDIA_INSPECTOR_UNAVAILABLE",503);
        } finally {
            if(dir!=null) for(String name:List.of("voice.m4a","input.webm","progress","")) {
                Path path=dir.resolve(name);
                try { Files.deleteIfExists(path); } catch(IOException ignored) { path.toFile().deleteOnExit(); }
            }
            slots.release();
        }
    }
    private static String run(List<String> command,Path output) throws IOException {
        Process process = new ProcessBuilder(command).redirectOutput(output.toFile()).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        try {
            if (!process.waitFor(15,TimeUnit.SECONDS) || process.exitValue()!=0 || Files.size(output)>65536) throw invalid();
            return Files.readString(output,StandardCharsets.UTF_8);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ChatFailure("CHAT_MEDIA_INSPECTOR_UNAVAILABLE",503);
        } finally { process.destroyForcibly(); }
    }
    private static ChatFailure invalid() { return new ChatFailure("CHAT_MEDIA_INVALID",400); }
}
