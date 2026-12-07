package com.fitnesscoaching.platform.modules.media.application.service;

import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.ScannerUnavailableException;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.media.application.port.in.UserAvatarMediaPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.AbortableInputStream;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class UserAvatarMediaServiceTest {

    private static final UUID USER_ID = UUID.fromString("11111111-1111-1111-1111-111111111111");

    private static byte[] validPngBytes() throws Exception {
        BufferedImage img = new BufferedImage(12, 12, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, "png", out);
        return out.toByteArray();
    }

    private static byte[] validJpegBytes() throws Exception {
        BufferedImage img = new BufferedImage(12, 12, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, "jpg", out);
        return out.toByteArray();
    }

    private static byte[] validVp8xWebpBytes(int width, int height) {
        ByteBuffer buf = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN);
        buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(22);
        buf.put("WEBP".getBytes(StandardCharsets.US_ASCII));
        buf.put("VP8X".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(10);
        buf.putInt(0); // flags
        int wMinus1 = width - 1;
        int hMinus1 = height - 1;
        buf.put((byte) (wMinus1 & 0xFF));
        buf.put((byte) ((wMinus1 >> 8) & 0xFF));
        buf.put((byte) ((wMinus1 >> 16) & 0xFF));
        buf.put((byte) (hMinus1 & 0xFF));
        buf.put((byte) ((hMinus1 >> 8) & 0xFF));
        buf.put((byte) ((hMinus1 >> 16) & 0xFF));
        return buf.array();
    }

    private UserAvatarMediaService service(S3Client s3, NamedParameterJdbcTemplate jdbc, String clamdHost, String scanVerdict) {
        UserAccountStatusQuery accounts = mock(UserAccountStatusQuery.class);
        when(accounts.getAccountStatus(USER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        return new UserAvatarMediaService(
                "http://localhost:9000",
                "fitness-private",
                "key",
                "secret",
                clamdHost,
                3310,
                () -> s3,
                clamdHost == null ? bytes -> scanVerdict : null,
                jdbc,
                accounts
        );
    }

    @Test
    void acceptsValidPngJpegAndWebpWithinTwoMegabytes() throws Exception {
        S3Client s3 = mock(S3Client.class);
        NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);
        UserAvatarMediaService svc = service(s3, jdbc, null, "CLEAN");

        byte[] png = validPngBytes();
        var uploadedPng = svc.uploadAvatar(USER_ID, png, "avatar.png");
        assertThat(uploadedPng.contentType()).isEqualTo("image/png");
        assertThat(uploadedPng.sizeBytes()).isEqualTo(png.length);

        byte[] jpg = validJpegBytes();
        var uploadedJpg = svc.uploadAvatar(USER_ID, jpg, "avatar.jpg");
        assertThat(uploadedJpg.contentType()).isEqualTo("image/jpeg");

        byte[] webp = validVp8xWebpBytes(128, 128);
        var uploadedWebp = svc.uploadAvatar(USER_ID, webp, "avatar.webp");
        assertThat(uploadedWebp.contentType()).isEqualTo("image/webp");
    }

    @Test
    void rejectsUnsupportedOversizePixelBombAndPathTraversal() throws Exception {
        UserAvatarMediaService svc = service(mock(S3Client.class), mock(NamedParameterJdbcTemplate.class), null, "CLEAN");

        assertThatThrownBy(() -> svc.uploadAvatar(USER_ID, "not-image".getBytes(StandardCharsets.UTF_8), "fake.jpg"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("Unsupported avatar type");

        assertThatThrownBy(() -> svc.uploadAvatar(USER_ID, new byte[UserAvatarMediaPort.MAX_AVATAR_BYTES + 1], "big.png"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("2MB");

        assertThatThrownBy(() -> svc.uploadAvatar(USER_ID, validVp8xWebpBytes(5000, 5000), "bomb.webp"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("dimensions");

        assertThatThrownBy(() -> svc.uploadAvatar(USER_ID, validPngBytes(), "../evil.png"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("Invalid file name");
    }

    @Test
    void failsClosedWhenScannerRejectsOrIsUnavailableAndRollsBackS3OnDbError() throws Exception {
        S3Client s3 = mock(S3Client.class);
        NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);

        UserAvatarMediaService rejectedSvc = service(s3, jdbc, null, "REJECTED");
        assertThatThrownBy(() -> rejectedSvc.uploadAvatar(USER_ID, validPngBytes(), "avatar.png"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("Malware scan");

        UserAvatarMediaService unconfiguredClamd = service(s3, jdbc, "", "CLEAN");
        assertThatThrownBy(() -> unconfiguredClamd.uploadAvatar(USER_ID, validPngBytes(), "avatar.png"))
                .isInstanceOf(ScannerUnavailableException.class);

        when(jdbc.update(anyString(), any(MapSqlParameterSource.class))).thenThrow(new RuntimeException("DB fail"));
        UserAvatarMediaService failingDbSvc = service(s3, jdbc, null, "CLEAN");
        assertThatThrownBy(() -> failingDbSvc.uploadAvatar(USER_ID, validPngBytes(), "avatar.png"))
                .isInstanceOf(RuntimeException.class);
        verify(s3).putObject(any(PutObjectRequest.class), any(RequestBody.class));
        verify(s3).deleteObject(any(DeleteObjectRequest.class));
    }

    @Test
    void loadsAndSoftDeletesOwnedAvatar() throws Exception {
        byte[] png = validPngBytes();
        UUID mediaId = UUID.randomUUID();
        S3Client s3 = mock(S3Client.class);
        when(s3.getObject(any(GetObjectRequest.class))).thenReturn(
                new ResponseInputStream<>(GetObjectResponse.builder().build(),
                        AbortableInputStream.create(new ByteArrayInputStream(png)))
        );
        NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);
        when(jdbc.queryForList(anyString(), any(MapSqlParameterSource.class))).thenReturn(
                List.of(Map.of("object_key", "avatars/" + USER_ID + "/" + mediaId + ".png", "content_type", "image/png"))
        );
        when(jdbc.queryForList(anyString(), any(MapSqlParameterSource.class), org.mockito.ArgumentMatchers.eq(String.class)))
                .thenReturn(List.of("avatars/" + USER_ID + "/" + mediaId + ".png"));

        UserAvatarMediaService svc = service(s3, jdbc, null, "CLEAN");
        var loaded = svc.loadAvatar(mediaId, USER_ID);
        assertThat(loaded.contentType()).isEqualTo("image/png");
        assertThat(loaded.bytes()).isEqualTo(png);

        svc.softDeleteAvatar(mediaId, USER_ID);
        verify(s3).deleteObject(any(DeleteObjectRequest.class));
    }
}
