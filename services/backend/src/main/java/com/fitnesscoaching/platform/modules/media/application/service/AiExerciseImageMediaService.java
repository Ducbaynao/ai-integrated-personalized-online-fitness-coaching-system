package com.fitnesscoaching.platform.modules.media.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.FieldErrorDto;
import com.fitnesscoaching.platform.common.exception.ScannerUnavailableException;
import com.fitnesscoaching.platform.common.exception.StorageUnavailableException;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;

@Service
public class AiExerciseImageMediaService implements ExerciseImageMediaPort {

    private static final Logger log = LoggerFactory.getLogger(AiExerciseImageMediaService.class);
    public static final int MAX_FILE_SIZE = 10 * 1024 * 1024;
    public static final int MAX_DIMENSION_PX = 4096;
    public static final long MAX_PIXELS = 16_777_216L;

    private final String endpoint;
    private final String bucket;
    private final String accessKey;
    private final String secretKey;
    private final String clamdHost;
    private final int clamdPort;
    private final Supplier<S3Client> s3ClientSupplier;
    private final Function<byte[], String> malwareScanner;
    private final NamedParameterJdbcTemplate jdbc;
    private final UserAccountStatusQuery accounts;
    private final StudentCapabilityQuery students;

    @Autowired
    public AiExerciseImageMediaService(
            @Value("${chat.attachments.s3.endpoint:}") String endpoint,
            @Value("${chat.attachments.s3.bucket:}") String bucket,
            @Value("${chat.attachments.s3.access-key:}") String accessKey,
            @Value("${chat.attachments.s3.secret-key:}") String secretKey,
            @Value("${chat.attachments.clamd.host:}") String clamdHost,
            @Value("${chat.attachments.clamd.port:3310}") int clamdPort,
            NamedParameterJdbcTemplate jdbc,
            UserAccountStatusQuery accounts,
            StudentCapabilityQuery students
    ) {
        this(endpoint, bucket, accessKey, secretKey, clamdHost, clamdPort,
                null, null, jdbc, accounts, students);
    }

    public AiExerciseImageMediaService(
            String endpoint,
            String bucket,
            String accessKey,
            String secretKey,
            String clamdHost,
            int clamdPort,
            Supplier<S3Client> s3ClientSupplier,
            Function<byte[], String> malwareScanner,
            NamedParameterJdbcTemplate jdbc,
            UserAccountStatusQuery accounts,
            StudentCapabilityQuery students
    ) {
        this.endpoint = endpoint;
        this.bucket = bucket;
        this.accessKey = accessKey;
        this.secretKey = secretKey;
        this.clamdHost = clamdHost;
        this.clamdPort = clamdPort;
        this.s3ClientSupplier = s3ClientSupplier;
        this.malwareScanner = malwareScanner;
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.students = students;
    }

    @Override
    @Transactional
    public UploadedExerciseImage uploadExerciseImage(UUID actorId, byte[] fileBytes, String filename) {
        return uploadAiImage(actorId, fileBytes, filename, PURPOSE_AI_EXERCISE_IMAGE, "ai-exercise-images/");
    }

    @Override
    @Transactional
    public UploadedExerciseImage uploadInbodyImage(UUID actorId, byte[] fileBytes, String filename) {
        return uploadAiImage(actorId, fileBytes, filename, PURPOSE_AI_INBODY_IMAGE, "ai-inbody-images/");
    }

    private UploadedExerciseImage uploadAiImage(
            UUID actorId,
            byte[] fileBytes,
            String filename,
            String purpose,
            String keyPrefix
    ) {
        if (actorId == null) {
            throw new AiRunAccessDeniedException("Actor ID is required.");
        }
        AccountStatus accountStatus = accounts.getAccountStatus(actorId).orElse(null);
        if (accountStatus != AccountStatus.ACTIVE) {
            throw new AiRunAccessDeniedException("Actor account is not active.");
        }
        if (!students.hasProfile(actorId)) {
            throw new AiRunAccessDeniedException("Only active Student profiles may upload AI images.");
        }

        String contentType = validateAndInspectImage(fileBytes, filename);
        String scanVerdict = malwareScanner != null
                ? malwareScanner.apply(fileBytes)
                : scanViaClamd(fileBytes);
        if (!"CLEAN".equals(scanVerdict)) {
            throw new ApplicationValidationException(
                    "Malware scan did not return CLEAN status",
                    List.of(new FieldErrorDto("file", "SCAN_REJECTED", "Uploaded image failed malware scan"))
            );
        }

        UUID mediaId = UUID.randomUUID();
        String ext = "image/png".equals(contentType) ? "png" : "jpg";
        String objectKey = keyPrefix + actorId + "/" + mediaId + "." + ext;
        String sha256 = sha256Hex(fileBytes);

        storeObject(objectKey, fileBytes, contentType);
        try {
            jdbc.update("""
                    INSERT INTO fitness.media_files(
                        id, owner_user_id, storage_provider, bucket_name, object_key,
                        original_filename, content_type, size_bytes, checksum_sha256,
                        media_purpose, visibility, scan_status
                    ) VALUES (
                        :id, :ownerId, 'S3', :bucket, :objectKey,
                        :filename, :contentType, :sizeBytes, :checksum,
                        :purpose, 'PRIVATE', 'CLEAN'
                    )
                    """, new MapSqlParameterSource()
                    .addValue("id", mediaId)
                    .addValue("ownerId", actorId)
                    .addValue("bucket", bucket != null ? bucket : "")
                    .addValue("objectKey", objectKey)
                    .addValue("filename", filename)
                    .addValue("contentType", contentType)
                    .addValue("sizeBytes", (long) fileBytes.length)
                    .addValue("checksum", sha256)
                    .addValue("purpose", purpose));
        } catch (Exception ex) {
            log.error("Failed to persist AI exercise image metadata; deleting S3 object {}", objectKey);
            deleteObjectQuietly(objectKey);
            throw ex;
        }

        return new UploadedExerciseImage(mediaId, sha256, contentType, fileBytes.length);
    }

    @Override
    public boolean isOwnedCleanMedia(UUID mediaId, UUID ownerUserId) {
        if (mediaId == null || ownerUserId == null) {
            return false;
        }
        Integer count = jdbc.queryForObject("""
                SELECT count(*)
                FROM fitness.media_files
                WHERE id = :mediaId
                  AND owner_user_id = :ownerUserId
                  AND deleted_at IS NULL
                  AND scan_status = 'CLEAN'
                """, new MapSqlParameterSource()
                .addValue("mediaId", mediaId)
                .addValue("ownerUserId", ownerUserId), Integer.class);
        return count != null && count == 1;
    }

    @Override
    public boolean isOwnedCleanMediaWithPurpose(UUID mediaId, UUID ownerUserId, String expectedPurpose) {
        if (mediaId == null || ownerUserId == null || expectedPurpose == null || expectedPurpose.isBlank()) {
            return false;
        }
        Integer count = jdbc.queryForObject("""
                SELECT count(*)
                FROM fitness.media_files
                WHERE id = :mediaId
                  AND owner_user_id = :ownerUserId
                  AND media_purpose = :purpose
                  AND deleted_at IS NULL
                  AND scan_status = 'CLEAN'
                """, new MapSqlParameterSource()
                .addValue("mediaId", mediaId)
                .addValue("ownerUserId", ownerUserId)
                .addValue("purpose", expectedPurpose), Integer.class);
        return count != null && count == 1;
    }

    @Override
    public java.util.Optional<UploadedExerciseImage> findOwnedCleanMediaMetadata(
            UUID mediaId,
            UUID expectedOwnerId,
            String expectedPurpose
    ) {
        if (mediaId == null || expectedOwnerId == null || expectedPurpose == null || expectedPurpose.isBlank()) {
            return java.util.Optional.empty();
        }
        List<UploadedExerciseImage> rows = jdbc.query("""
                SELECT id, checksum_sha256, content_type, size_bytes
                FROM fitness.media_files
                WHERE id = :mediaId
                  AND owner_user_id = :ownerId
                  AND media_purpose = :purpose
                  AND deleted_at IS NULL
                  AND scan_status = 'CLEAN'
                """, new MapSqlParameterSource()
                .addValue("mediaId", mediaId)
                .addValue("ownerId", expectedOwnerId)
                .addValue("purpose", expectedPurpose), (rs, rowNum) -> new UploadedExerciseImage(
                (UUID) rs.getObject("id"),
                rs.getString("checksum_sha256"),
                rs.getString("content_type"),
                rs.getLong("size_bytes")
        ));
        return rows.stream().findFirst();
    }

    @Override
    public AuthorizedMediaBytes loadCleanOwnedMediaBytes(
            UUID mediaId,
            UUID expectedOwnerId,
            String expectedPurpose,
            int maxBytes
    ) {
        if (mediaId == null || expectedOwnerId == null || expectedPurpose == null || maxBytes <= 0) {
            throw new AiRunAccessDeniedException("Valid mediaId, owner, and purpose are required.");
        }
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT object_key, content_type
                FROM fitness.media_files
                WHERE id = :mediaId
                  AND owner_user_id = :ownerId
                  AND media_purpose = :purpose
                  AND deleted_at IS NULL
                  AND scan_status = 'CLEAN'
                """, new MapSqlParameterSource()
                .addValue("mediaId", mediaId)
                .addValue("ownerId", expectedOwnerId)
                .addValue("purpose", expectedPurpose));

        if (rows.isEmpty()) {
            throw new AiRunAccessDeniedException("Media is missing, deleted, unscanned, wrong purpose, or not owned by actor.");
        }
        String objectKey = String.valueOf(rows.get(0).get("object_key"));
        String contentType = String.valueOf(rows.get(0).get("content_type"));

        byte[] bytes = streamObjectBounded(objectKey, maxBytes);
        String actualSha256 = sha256Hex(bytes);
        return new AuthorizedMediaBytes(mediaId, bytes, contentType, actualSha256);
    }

    public String validateAndInspectImage(byte[] bytes, String filename) {
        if (bytes == null || bytes.length == 0) {
            throw new ApplicationValidationException(
                    "Uploaded image cannot be empty",
                    List.of(new FieldErrorDto("file", "NotEmpty", "Uploaded image cannot be empty"))
            );
        }
        if (bytes.length > MAX_FILE_SIZE) {
            throw new ApplicationValidationException(
                    "File size exceeds 10MB limit",
                    List.of(new FieldErrorDto("file", "Size", "File size exceeds 10MB limit"))
            );
        }
        if (filename == null || filename.isBlank()) {
            throw new ApplicationValidationException(
                    "File name cannot be empty",
                    List.of(new FieldErrorDto("file", "NotBlank", "File name cannot be empty"))
            );
        }
        if (filename.contains("..") || filename.contains("/") || filename.contains("\\")) {
            throw new ApplicationValidationException(
                    "Invalid file name format",
                    List.of(new FieldErrorDto("file", "Pattern", "Invalid file name format"))
            );
        }

        String detected;
        String expectedFormat;
        if (startsWith(bytes, new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF})) {
            detected = "image/jpeg";
            expectedFormat = "jpeg";
        } else if (startsWith(bytes, new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A})) {
            detected = "image/png";
            expectedFormat = "png";
        } else {
            throw new ApplicationValidationException(
                    "Unsupported image type. Only PNG and JPEG images are allowed",
                    List.of(new FieldErrorDto("file", "InvalidType", "Only PNG and JPEG images are allowed"))
            );
        }

        inspectDimensionsAndDecode(bytes, expectedFormat);
        return detected;
    }

    private static void inspectDimensionsAndDecode(byte[] bytes, String expectedFormat) {
        try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (iis == null) {
                throw invalidImage("Unreadable image stream");
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
            if (!readers.hasNext()) {
                throw invalidImage("No image decoder available for payload");
            }
            ImageReader reader = readers.next();
            try {
                String formatName = reader.getFormatName();
                if (formatName == null || !formatName.equalsIgnoreCase(expectedFormat)) {
                    throw invalidImage("Image header format does not match magic bytes");
                }
                reader.setInput(iis, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                long totalPixels = (long) width * (long) height;
                if (width <= 0 || height <= 0
                        || width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX
                        || totalPixels > MAX_PIXELS) {
                    throw new ApplicationValidationException(
                            "Image dimensions exceed allowed safety bounds",
                            List.of(new FieldErrorDto("file", "PIXEL_LIMIT_EXCEEDED",
                                    "Image exceeds max 4096x4096 / 16MP limit"))
                    );
                }
                var decoded = reader.read(0);
                if (decoded == null) {
                    throw invalidImage("Decoded image is empty");
                }
                if (!hasVisualDetail(decoded)) {
                    throw new ApplicationValidationException(
                            "Image lacks visual detail",
                            List.of(new FieldErrorDto("file", "IMAGE_TOO_SIMPLE",
                                    "Upload a clear photo of the exercise or report")));
                }
            } finally {
                reader.dispose();
            }
        } catch (ApplicationValidationException ex) {
            throw ex;
        } catch (Exception ex) {
            throw invalidImage("Corrupt or unreadable image payload");
        }
    }

    private static ApplicationValidationException invalidImage(String message) {
        return new ApplicationValidationException(
                message,
                List.of(new FieldErrorDto("file", "INVALID_IMAGE", message))
        );
    }

    // Count different rows instead of colours so monochrome report scans still work.
    static boolean hasVisualDetail(java.awt.image.BufferedImage image) {
        int[] row = new int[image.getWidth()];
        var patterns = new java.util.HashSet<Integer>();
        for (int y = 0; y < image.getHeight(); y++) {
            image.getRGB(0, y, row.length, 1, row, 0, row.length);
            for (int x = 0; x < row.length; x++) {
                if ((row[x] >>> 24) == 0) row[x] = 0;
            }
            patterns.add(java.util.Arrays.hashCode(row));
            if (patterns.size() > 4) return true;
        }
        return false;
    }

    private String scanViaClamd(byte[] bytes) {
        if (clamdHost == null || clamdHost.isBlank()) {
            throw new ScannerUnavailableException("Antivirus scanner host is not configured");
        }
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(clamdHost, clamdPort), 3000);
            socket.setSoTimeout(15000);
            DataOutputStream out = new DataOutputStream(socket.getOutputStream());
            out.write("zINSTREAM\0".getBytes(StandardCharsets.US_ASCII));
            out.writeInt(bytes.length);
            out.write(bytes);
            out.writeInt(0);
            out.flush();
            byte[] reply = socket.getInputStream().readNBytes(512);
            String verdict = new String(reply, StandardCharsets.US_ASCII);
            if (verdict.startsWith("stream: OK")) {
                return "CLEAN";
            }
            if (verdict.contains("FOUND")) {
                throw new ApplicationValidationException(
                        "Malware detected in uploaded image",
                        List.of(new FieldErrorDto("file", "MALWARE_DETECTED", "Malware detected in uploaded image"))
                );
            }
            throw new ScannerUnavailableException("Unexpected reply from antivirus scanner");
        } catch (ApplicationValidationException | ScannerUnavailableException e) {
            throw e;
        } catch (Exception ex) {
            throw new ScannerUnavailableException("Antivirus scanner is currently unavailable", ex);
        }
    }

    private void storeObject(String objectKey, byte[] bytes, String contentType) {
        try (S3Client client = createS3Client()) {
            client.putObject(PutObjectRequest.builder()
                    .bucket(bucket)
                    .key(objectKey)
                    .contentType(contentType)
                    .build(), RequestBody.fromBytes(bytes));
        } catch (StorageUnavailableException ex) {
            throw ex;
        } catch (Exception ex) {
            log.error("S3 upload failed for key {}", objectKey);
            throw new StorageUnavailableException("Failed to store exercise image in object storage", ex);
        }
    }

    private byte[] streamObjectBounded(String objectKey, int maxBytes) {
        try (S3Client client = createS3Client();
             ResponseInputStream<GetObjectResponse> stream = client.getObject(GetObjectRequest.builder()
                     .bucket(bucket)
                     .key(objectKey)
                     .build())) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int total = 0;
            int read;
            while ((read = stream.read(chunk)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new AiRunValidationException("Stored media object exceeds maximum allowed size.");
                }
                buffer.write(chunk, 0, read);
            }
            return buffer.toByteArray();
        } catch (AiRunValidationException | StorageUnavailableException ex) {
            throw ex;
        } catch (NoSuchKeyException ex) {
            throw new AiRunAccessDeniedException("Media object not found in storage.");
        } catch (S3Exception ex) {
            if (ex.statusCode() == 404) {
                throw new AiRunAccessDeniedException("Media object not found in storage.");
            }
            throw new StorageUnavailableException("Failed to retrieve exercise image from object storage", ex);
        } catch (Exception ex) {
            throw new StorageUnavailableException("Failed to retrieve exercise image from object storage", ex);
        }
    }

    private void deleteObjectQuietly(String objectKey) {
        try (S3Client client = createS3Client()) {
            client.deleteObject(DeleteObjectRequest.builder()
                    .bucket(bucket)
                    .key(objectKey)
                    .build());
        } catch (Exception ex) {
            log.warn("Failed to delete orphaned S3 object {}", objectKey);
        }
    }

    private S3Client createS3Client() {
        if (s3ClientSupplier != null) {
            return s3ClientSupplier.get();
        }
        if (endpoint == null || endpoint.isBlank() || bucket == null || bucket.isBlank()
                || accessKey == null || accessKey.isBlank() || secretKey == null || secretKey.isBlank()) {
            throw new StorageUnavailableException("Object storage is not configured");
        }
        return S3Client.builder()
                .endpointOverride(URI.create(endpoint))
                .region(Region.US_EAST_1)
                .forcePathStyle(true)
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(accessKey, secretKey)))
                .build();
    }

    private static boolean startsWith(byte[] data, byte[] prefix) {
        if (data.length < prefix.length) {
            return false;
        }
        for (int i = 0; i < prefix.length; i++) {
            if (data[i] != prefix[i]) {
                return false;
            }
        }
        return true;
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception ex) {
            return "";
        }
    }
}
