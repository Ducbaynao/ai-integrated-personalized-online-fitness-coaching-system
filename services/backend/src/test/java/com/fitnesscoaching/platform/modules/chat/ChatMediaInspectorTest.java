package com.fitnesscoaching.platform.modules.chat;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ChatMediaInspectorTest {

    private final ChatMediaInspector inspector = new ChatMediaInspector(new ObjectMapper());

    private static byte[] sampleImage(String format) throws Exception {
        BufferedImage img = new BufferedImage(12, 8, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(new Color(112, 85, 219));
        g.fillRect(0, 0, 12, 8);
        g.dispose();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        assertThat(ImageIO.write(img, format, out)).isTrue();
        return out.toByteArray();
    }

    private static byte[] sampleLosslessWebp(int width, int height) {
        int bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
        ByteBuffer buf = ByteBuffer.allocate(26).order(ByteOrder.LITTLE_ENDIAN);
        buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(18);
        buf.put("WEBP".getBytes(StandardCharsets.US_ASCII));
        buf.put("VP8L".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(6);
        buf.put((byte) 0x2f);
        buf.putInt(bits);
        buf.put((byte) 0);
        return buf.array();
    }

    @Test
    void inspectsJpegPngAndWebpWithoutExternalFfmpegBinary() throws Exception {
        byte[] jpeg = sampleImage("jpeg");
        byte[] png = sampleImage("png");
        byte[] webp = sampleLosslessWebp(16, 12);

        ChatMediaInspector.Media jpegMedia = inspector.inspect(jpeg, "image/jpeg");
        assertThat(jpegMedia.kind()).isEqualTo("PHOTO");
        assertThat(jpegMedia.mime()).isEqualTo("image/jpeg");
        assertThat(jpegMedia.filename()).isEqualTo("photo.jpg");

        ChatMediaInspector.Media jpgAlias = inspector.inspect(jpeg, "image/jpg; charset=binary");
        assertThat(jpgAlias.mime()).isEqualTo("image/jpeg");

        ChatMediaInspector.Media pngMedia = inspector.inspect(png, "image/png");
        assertThat(pngMedia.kind()).isEqualTo("PHOTO");
        assertThat(pngMedia.mime()).isEqualTo("image/png");
        assertThat(pngMedia.filename()).isEqualTo("photo.png");

        ChatMediaInspector.Media webpMedia = inspector.inspect(webp, "image/webp");
        assertThat(webpMedia.kind()).isEqualTo("PHOTO");
        assertThat(webpMedia.mime()).isEqualTo("image/webp");
        assertThat(webpMedia.filename()).isEqualTo("photo.webp");
    }

    @Test
    void rejectsSpoofedCorruptAndUnsupportedImages() throws Exception {
        byte[] png = sampleImage("png");
        assertThatThrownBy(() -> inspector.inspect(png, "image/jpeg"))
                .isInstanceOfSatisfying(ChatFailure.class, ex -> {
                    assertThat(ex.code()).isEqualTo("CHAT_MEDIA_INVALID");
                    assertThat(ex.status()).isEqualTo(400);
                });

        assertThatThrownBy(() -> inspector.inspect(new byte[] {(byte) 0xff, (byte) 0xd8, (byte) 0xff, 0x00}, "image/jpeg"))
                .isInstanceOfSatisfying(ChatFailure.class, ex -> assertThat(ex.code()).isEqualTo("CHAT_MEDIA_INVALID"));

        assertThatThrownBy(() -> inspector.inspect(new byte[0], "image/jpeg"))
                .isInstanceOfSatisfying(ChatFailure.class, ex -> assertThat(ex.code()).isEqualTo("CHAT_ATTACHMENT_SIZE_INVALID"));

        assertThatThrownBy(() -> inspector.inspect(new byte[] {1, 2, 3}, "application/pdf"))
                .isInstanceOfSatisfying(ChatFailure.class, ex -> assertThat(ex.code()).isEqualTo("CHAT_MEDIA_INVALID"));
    }
}
