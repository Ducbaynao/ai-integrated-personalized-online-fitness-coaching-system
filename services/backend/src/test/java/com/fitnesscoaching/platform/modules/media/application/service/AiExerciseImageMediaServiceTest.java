package com.fitnesscoaching.platform.modules.media.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.ScannerUnavailableException;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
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
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AiExerciseImageMediaServiceTest {

    @Test
    void rejectsBlankAndRepeatingPlaceholdersBeforeVision() throws Exception {
        var image = new BufferedImage(224, 224, BufferedImage.TYPE_INT_RGB);
        assertThat(AiExerciseImageMediaService.hasVisualDetail(image)).isFalse();
        for (int y = 0; y < 224; y++) {
            for (int x = 0; x < 224; x++) {
                image.setRGB(x, y, ((x / 16 + y / 16) % 2 == 0) ? 0x285188 : 0xdddddd);
            }
        }
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(image, "png", bytes);
        var service = serviceWithMocks(mock(S3Client.class), mock(NamedParameterJdbcTemplate.class), null);
        assertThatThrownBy(() -> service.validateAndInspectImage(bytes.toByteArray(), "pattern.png"))
                .isInstanceOf(ApplicationValidationException.class);
    }

    private static final UUID STUDENT_ID = UUID.fromString("11111111-1111-1111-1111-111111111111");

    private static byte[] validPngBytes() throws Exception {
        BufferedImage img = new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB);
        for (int i = 0; i < img.getHeight(); i++) img.setRGB(i, i, 0xffffff);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, "png", out);
        return out.toByteArray();
    }

    private static byte[] pngPixelBombHeader(int width, int height) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A});
        ByteBuffer ihdr = ByteBuffer.allocate(13);
        ihdr.putInt(width);
        ihdr.putInt(height);
        ihdr.put((byte) 8); // bit depth
        ihdr.put((byte) 2); // color type RGB
        ihdr.put((byte) 0);
        ihdr.put((byte) 0);
        ihdr.put((byte) 0);
        byte[] ihdrBytes = ihdr.array();
        byte[] type = "IHDR".getBytes(StandardCharsets.US_ASCII);
        CRC32 crc = new CRC32();
        crc.update(type);
        crc.update(ihdrBytes);

        ByteBuffer chunk = ByteBuffer.allocate(4 + 4 + 13 + 4);
        chunk.putInt(13);
        chunk.put(type);
        chunk.put(ihdrBytes);
        chunk.putInt((int) crc.getValue());
        out.writeBytes(chunk.array());
        return out.toByteArray();
    }

    private AiExerciseImageMediaService serviceWithMocks(
            S3Client s3Client,
            NamedParameterJdbcTemplate jdbc,
            String clamdHost
    ) {
        UserAccountStatusQuery accounts = mock(UserAccountStatusQuery.class);
        when(accounts.getAccountStatus(STUDENT_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        StudentCapabilityQuery students = mock(StudentCapabilityQuery.class);
        when(students.hasProfile(STUDENT_ID)).thenReturn(true);

        return new AiExerciseImageMediaService(
                "http://localhost:9000",
                "fitness-private",
                "key",
                "secret",
                clamdHost,
                3310,
                () -> s3Client,
                clamdHost == null ? bytes -> "CLEAN" : null,
                jdbc,
                accounts,
                students
        );
    }

    @Test
    void rejectsFakeMimeAndOversizeAndPixelBombAndCorruptImage() throws Exception {
        AiExerciseImageMediaService service = serviceWithMocks(
                mock(S3Client.class), mock(NamedParameterJdbcTemplate.class), null);

        assertThatThrownBy(() -> service.validateAndInspectImage(
                "not-an-image".getBytes(StandardCharsets.UTF_8), "fake.jpg"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("Unsupported image type");

        assertThatThrownBy(() -> service.validateAndInspectImage(
                new byte[AiExerciseImageMediaService.MAX_FILE_SIZE + 1], "big.png"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("exceeds 10MB");

        assertThatThrownBy(() -> service.validateAndInspectImage(
                pngPixelBombHeader(5000, 5000), "bomb.png"))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("dimensions exceed");

        assertThatThrownBy(() -> service.validateAndInspectImage(
                new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x00, 0x01}, "corrupt.jpg"))
                .isInstanceOf(ApplicationValidationException.class);

        assertThat(service.validateAndInspectImage(validPngBytes(), "ok.png")).isEqualTo("image/png");
    }

    @Test
    void scannerFailClosedWhenUnconfigured() throws Exception {
        AiExerciseImageMediaService service = serviceWithMocks(
                mock(S3Client.class), mock(NamedParameterJdbcTemplate.class), "");

        byte[] png = validPngBytes();
        assertThatThrownBy(() -> service.uploadExerciseImage(STUDENT_ID, png, "squat.png"))
                .isInstanceOf(ScannerUnavailableException.class);
    }

    @Test
    void deletesS3ObjectWhenDatabaseInsertFails() throws Exception {
        S3Client s3Client = mock(S3Client.class);
        NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);
        when(jdbc.update(anyString(), any(MapSqlParameterSource.class)))
                .thenThrow(new RuntimeException("db failure"));

        AiExerciseImageMediaService service = serviceWithMocks(s3Client, jdbc, null);
        byte[] png = validPngBytes();

        assertThatThrownBy(() -> service.uploadExerciseImage(STUDENT_ID, png, "squat.png"))
                .isInstanceOf(RuntimeException.class)
                .hasMessageContaining("db failure");

        verify(s3Client).putObject(any(PutObjectRequest.class), any(RequestBody.class));
        verify(s3Client).deleteObject(any(DeleteObjectRequest.class));
    }

    @Test
    void loadCleanOwnedMediaBytesEnforcesStreamingSizeCap() {
        S3Client s3Client = mock(S3Client.class);
        NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);
        UUID mediaId = UUID.randomUUID();
        when(jdbc.queryForList(anyString(), any(MapSqlParameterSource.class)))
                .thenReturn(List.of(Map.of(
                        "object_key", "ai-exercise-images/x.png",
                        "content_type", "image/png"
                )));

        byte[] oversized = new byte[1025];
        ResponseInputStream<GetObjectResponse> responseStream = new ResponseInputStream<>(
                GetObjectResponse.builder().build(),
                AbortableInputStream.create(new ByteArrayInputStream(oversized))
        );
        when(s3Client.getObject(any(GetObjectRequest.class))).thenReturn(responseStream);

        AiExerciseImageMediaService service = serviceWithMocks(s3Client, jdbc, null);

        assertThatThrownBy(() -> service.loadCleanOwnedMediaBytes(
                mediaId, STUDENT_ID, "AI_EXERCISE_IMAGE", 1024))
                .isInstanceOf(AiRunValidationException.class)
                .hasMessageContaining("exceeds maximum allowed size");
    }
}
