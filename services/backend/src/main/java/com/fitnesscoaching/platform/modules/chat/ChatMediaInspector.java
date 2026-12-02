package com.fitnesscoaching.platform.modules.chat;

import java.io.IOException;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Semaphore;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class ChatMediaInspector {
    record Media(String kind, String mime, String filename, Integer durationMs) {}
    private final ObjectMapper json;
    private final Semaphore slots = new Semaphore(2);
    ChatMediaInspector(ObjectMapper json) { this.json = json; }

    Media inspect(byte[] bytes, String declared) {
        if (bytes.length == 0 || bytes.length > ChatAttachmentPolicy.MAX_BYTES)
            throw new ChatFailure("CHAT_ATTACHMENT_SIZE_INVALID",400);
        String type = Objects.toString(declared,"").split(";")[0].strip().toLowerCase(Locale.ROOT);
        String codec = switch (type) {
            case "image/jpeg" -> "mjpeg";
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            case "audio/webm" -> "opus";
            case "audio/mp4","audio/m4a","audio/x-m4a" -> "aac";
            default -> throw invalid();
        };
        boolean voice = type.startsWith("audio/");
        String demux = switch (codec) {
            case "mjpeg" -> "jpeg_pipe";
            case "png" -> "png_pipe";
            case "webp" -> "webp_pipe";
            case "opus" -> "matroska,webm";
            default -> "mov,mp4,m4a,3gp,3g2,mj2";
        };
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
            if (!voice) {
                long pixels = streams.get(0).path("width").asInt() * (long)streams.get(0).path("height").asInt();
                if (pixels<=0 || pixels>32_000_000) throw invalid();
            }
            var decode = new ArrayList<>(List.of("ffmpeg","-nostdin","-xerror","-threads","1"));
            decode.addAll(limits);
            decode.addAll(List.of("-i",input.toString(),"-map","0:0"));
            if (voice) decode.addAll(List.of("-t","121","-af","asetpts=N/SR/TB"));
            else decode.addAll(List.of("-frames:v","1"));
            decode.addAll(List.of("-progress","pipe:1","-f","null","-"));
            String progress = run(decode,output);
            if (!voice) return new Media("PHOTO",type,"photo."+("mjpeg".equals(codec)?"jpg":codec),null);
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
