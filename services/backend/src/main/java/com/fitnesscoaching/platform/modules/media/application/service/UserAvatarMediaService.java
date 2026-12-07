package com.fitnesscoaching.platform.modules.media.application.service;

import com.fitnesscoaching.platform.common.exception.AccountUnavailableException;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.FieldErrorDto;
import com.fitnesscoaching.platform.common.exception.ScannerUnavailableException;
import com.fitnesscoaching.platform.common.exception.StorageUnavailableException;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.media.application.port.in.UserAvatarMediaPort;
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
public class UserAvatarMediaService implements UserAvatarMediaPort {

    private static final Logger log = LoggerFactory.getLogger(UserAvatarMediaService.class);
    public static final String PURPOSE_USER_AVATAR = "USER_AVATAR";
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

    @Autowired
    public UserAvatarMediaService(
            @Value("${chat.attachments.s3.endpoint:}") String endpoint,
            @Value("${chat.attachments.s3.bucket:}") String bucket,
            @Value("${chat.attachments.s3.access-key:}") String accessKey,
            @Value("${chat.attachments.s3.secret-key:}") String secretKey,
            @Value("${chat.attachments.clamd.host:}") String clamdHost,
            @Value("${chat.attachments.clamd.port:3310}") int clamdPort,
            NamedParameterJdbcTemplate jdbc,
            UserAccountStatusQuery accounts
    ) {
        this(endpoint, bucket, accessKey, secretKey, clamdHost, clamdPort, null, null, jdbc, accounts);
    }

    public UserAvatarMediaService(
            String endpoint,
            String bucket,
            String accessKey,
            String secretKey,
            String clamdHost,
            int clamdPort,
            Supplier<S3Client> s3ClientSupplier,
            Function<byte[], String> malwareScanner,
            NamedParameterJdbcTemplate jdbc,
            UserAccountStatusQuery accounts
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
    }

    @Override
    @Transactional
    public UploadedAvatar uploadAvatar(UUID actorId, byte[] fileBytes, String filename) {
        if (actorId == null) {
            throw new AccountUnavailableException("Actor ID is required.");
        }
        AccountStatus status = accounts.getAccountStatus(actorId).orElse(null);
        if (status != AccountStatus.ACTIVE) {
            throw new AccountUnavailableException("Actor account is not active.");
        }

        String safeName = sanitizeFilename(filename);
        String contentType = validateAndInspectImage(fileBytes, safeName);

        String scanVerdict = malwareScanner != null
                ? malwareScanner.apply(fileBytes)
                : scanViaClamd(fileBytes);
        if (!"CLEAN".equals(scanVerdict)) {
            throw new ApplicationValidationException(
                    "Malware scan did not return CLEAN status",
                    List.of(new FieldErrorDto("file", "SCAN_REJECTED", "Uploaded avatar failed malware scan"))
            );
        }

        UUID mediaId = UUID.randomUUID();
        String ext = switch (contentType) {
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            default -> "jpg";
        };
        String objectKey = "avatars/" + actorId + "/" + mediaId + "." + ext;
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
                    .addValue("filename", safeName)
                    .addValue("contentType", contentType)
                    .addValue("sizeBytes", (long) fileBytes.length)
                    .addValue("checksum", sha256)
                    .addValue("purpose", PURPOSE_USER_AVATAR));
        } catch (Exception ex) {
            log.error("Failed to persist user avatar metadata; deleting S3 object {}", objectKey);
            deleteObjectQuietly(objectKey);
            throw ex;
        }

        return new UploadedAvatar(mediaId, contentType, fileBytes.length);
    }

    @Override
    @Transactional(readOnly = true)
    public LoadedAvatar loadAvatar(UUID mediaId, UUID ownerUserId) {
        if (mediaId == null || ownerUserId == null) {
            throw new AvatarNotFoundException("Avatar media not found.");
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
                .addValue("ownerId", ownerUserId)
                .addValue("purpose", PURPOSE_USER_AVATAR));

        if (rows.isEmpty()) {
            throw new AvatarNotFoundException("Avatar media not found.");
        }
        String objectKey = String.valueOf(rows.get(0).get("object_key"));
        String contentType = String.valueOf(rows.get(0).get("content_type"));
        byte[] bytes = streamObjectBounded(objectKey, MAX_AVATAR_BYTES);
        return new LoadedAvatar(bytes, contentType);
    }

    @Override
    @Transactional
    public void softDeleteAvatar(UUID mediaId, UUID ownerUserId) {
        if (mediaId == null || ownerUserId == null) {
            return;
        }
        List<String> keys = jdbc.queryForList("""
                SELECT object_key
                FROM fitness.media_files
                WHERE id = :mediaId
                  AND owner_user_id = :ownerId
                  AND media_purpose = :purpose
                  AND deleted_at IS NULL
                """, new MapSqlParameterSource()
                .addValue("mediaId", mediaId)
                .addValue("ownerId", ownerUserId)
                .addValue("purpose", PURPOSE_USER_AVATAR), String.class);

        jdbc.update("""
                UPDATE fitness.media_files
                SET deleted_at = now()
                WHERE id = :mediaId
                  AND owner_user_id = :ownerId
                  AND media_purpose = :purpose
                  AND deleted_at IS NULL
                """, new MapSqlParameterSource()
                .addValue("mediaId", mediaId)
                .addValue("ownerId", ownerUserId)
                .addValue("purpose", PURPOSE_USER_AVATAR));

        for (String key : keys) {
            deleteObjectQuietly(key);
        }
    }

    private String sanitizeFilename(String filename) {
        if (filename == null || filename.isBlank()) {
            return "avatar";
        }
        if (filename.contains("..") || filename.contains("/") || filename.contains("\\")) {
            throw new ApplicationValidationException(
                    "Invalid file name format",
                    List.of(new FieldErrorDto("file", "Pattern", "Invalid file name format"))
            );
        }
        return filename.length() > 255 ? filename.substring(0, 255) : filename;
    }

    public String validateAndInspectImage(byte[] bytes, String filename) {
        if (bytes == null || bytes.length == 0) {
            throw new ApplicationValidationException(
                    "Uploaded avatar cannot be empty",
                    List.of(new FieldErrorDto("file", "NotEmpty", "Uploaded avatar cannot be empty"))
            );
        }
        if (bytes.length > MAX_AVATAR_BYTES) {
            throw new ApplicationValidationException(
                    "Avatar file size exceeds 2MB limit",
                    List.of(new FieldErrorDto("file", "Size", "Avatar file size exceeds 2MB limit"))
            );
        }

        if (startsWith(bytes, new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF})) {
            inspectImageIo(bytes, "jpeg");
            return "image/jpeg";
        }
        if (startsWith(bytes, new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A})) {
            inspectImageIo(bytes, "png");
            return "image/png";
        }
        if (isWebp(bytes)) {
            inspectWebpDimensions(bytes);
            return "image/webp";
        }

        throw new ApplicationValidationException(
                "Unsupported avatar type. Only JPG, PNG, and WebP images are allowed",
                List.of(new FieldErrorDto("file", "InvalidType", "Only JPG, PNG, and WebP images are allowed"))
        );
    }

    private static void inspectImageIo(byte[] bytes, String expectedFormat) {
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
                validateDimensions(width, height);
                if (reader.read(0) == null) {
                    throw invalidImage("Decoded image is empty");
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

    private static boolean isWebp(byte[] bytes) {
        return bytes.length >= 16
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P';
    }

    private static void inspectWebpDimensions(byte[] bytes) {
        if (bytes.length < 30) {
            throw invalidImage("Truncated WebP image");
        }
        String chunk = new String(bytes, 12, 4, StandardCharsets.US_ASCII);
        int width;
        int height;
        if ("VP8 ".equals(chunk)) {
            if (bytes[23] != (byte) 0x9D || bytes[24] != 0x01 || bytes[25] != 0x2A) {
                throw invalidImage("Invalid WebP VP8 frame header");
            }
            width = ((bytes[26] & 0xFF) | ((bytes[27] & 0x3F) << 8));
            height = ((bytes[28] & 0xFF) | ((bytes[29] & 0x3F) << 8));
        } else if ("VP8L".equals(chunk)) {
            if (bytes[20] != 0x2F) {
                throw invalidImage("Invalid WebP VP8L header");
            }
            int bits = (bytes[21] & 0xFF)
                    | ((bytes[22] & 0xFF) << 8)
                    | ((bytes[23] & 0xFF) << 16)
                    | ((bytes[24] & 0xFF) << 24);
            width = (bits & 0x3FFF) + 1;
            height = ((bits >> 14) & 0x3FFF) + 1;
        } else if ("VP8X".equals(chunk)) {
            width = 1 + ((bytes[24] & 0xFF) | ((bytes[25] & 0xFF) << 8) | ((bytes[26] & 0xFF) << 16));
            height = 1 + ((bytes[27] & 0xFF) | ((bytes[28] & 0xFF) << 8) | ((bytes[29] & 0xFF) << 16));
        } else {
            throw invalidImage("Unsupported WebP chunk");
        }
        validateDimensions(width, height);
    }

    private static void validateDimensions(int width, int height) {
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
    }

    private static ApplicationValidationException invalidImage(String message) {
        return new ApplicationValidationException(
                message,
                List.of(new FieldErrorDto("file", "INVALID_IMAGE", message))
        );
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
            throw new StorageUnavailableException("Failed to store avatar image in object storage", ex);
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
                    throw new ApplicationValidationException("Stored avatar exceeds maximum allowed size.",
                            List.of(new FieldErrorDto("file", "Size", "Stored avatar exceeds maximum allowed size.")));
                }
                buffer.write(chunk, 0, read);
            }
            return buffer.toByteArray();
        } catch (ApplicationValidationException | StorageUnavailableException ex) {
            throw ex;
        } catch (NoSuchKeyException ex) {
            throw new AvatarNotFoundException("Avatar object not found in storage.");
        } catch (S3Exception ex) {
            if (ex.statusCode() == 404) {
                throw new AvatarNotFoundException("Avatar object not found in storage.");
            }
            throw new StorageUnavailableException("Failed to retrieve avatar from object storage", ex);
        } catch (Exception ex) {
            throw new StorageUnavailableException("Failed to retrieve avatar from object storage", ex);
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

    public static final class AvatarNotFoundException extends RuntimeException {
        public AvatarNotFoundException(String message) {
            super(message);
        }
    }
}
