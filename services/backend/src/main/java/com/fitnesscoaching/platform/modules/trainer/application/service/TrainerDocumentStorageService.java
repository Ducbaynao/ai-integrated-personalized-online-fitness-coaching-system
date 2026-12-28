package com.fitnesscoaching.platform.modules.trainer.application.service;

import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.services.s3.S3Client;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.FieldErrorDto;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.util.List;
import java.util.function.Supplier;

/** Compatibility facade; all binary storage and scanning use the shared implementation. */
@Service
public class TrainerDocumentStorageService extends BinaryMediaStorage {
    static boolean isCertificateType(String type) {
        return "application/pdf".equals(type) || "image/jpeg".equals(type) || "image/png".equals(type);
    }

    public static final int MIN_IDENTITY_IMAGE_DIM = 200;
    public record ImageDimensions(int width, int height) {}
    @Autowired
    public TrainerDocumentStorageService(
            @Value("${chat.attachments.s3.endpoint:}") String endpoint,
            @Value("${chat.attachments.s3.bucket:}") String bucket,
            @Value("${chat.attachments.s3.access-key:}") String accessKey,
            @Value("${chat.attachments.s3.secret-key:}") String secretKey,
            @Value("${chat.attachments.clamd.host:}") String host,
            @Value("${chat.attachments.clamd.port:3310}") int port) {
        super(endpoint, bucket, accessKey, secretKey, host, port);
    }
    public TrainerDocumentStorageService(String endpoint, String bucket, String accessKey,
            String secretKey, String host, int port, Supplier<S3Client> supplier) {
        super(endpoint, bucket, accessKey, secretKey, host, port, supplier);
    }

    public ImageDimensions validateAndReadIdentityImageDimensions(byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            throw new ApplicationValidationException("Uploaded identity image cannot be empty",
                    List.of(new FieldErrorDto("file", "NotEmpty", "Uploaded identity image cannot be empty")));
        }
        BufferedImage image;
        try {
            image = ImageIO.read(new ByteArrayInputStream(bytes));
        } catch (Exception ex) {
            throw new ApplicationValidationException("Uploaded identity image cannot be decoded",
                    List.of(new FieldErrorDto("file", "INVALID_IDENTITY_IMAGE", "Uploaded identity image cannot be decoded")));
        }
        if (image == null || image.getWidth() <= 0 || image.getHeight() <= 0) {
            throw new ApplicationValidationException("Uploaded identity image cannot be decoded or is corrupt",
                    List.of(new FieldErrorDto("file", "INVALID_IDENTITY_IMAGE", "Uploaded identity image cannot be decoded or is corrupt")));
        }
        if (image.getWidth() < MIN_IDENTITY_IMAGE_DIM || image.getHeight() < MIN_IDENTITY_IMAGE_DIM) {
            throw new ApplicationValidationException(
                    "Identity image resolution must be at least " + MIN_IDENTITY_IMAGE_DIM + "x" + MIN_IDENTITY_IMAGE_DIM + " pixels",
                    List.of(new FieldErrorDto("file", "IMAGE_TOO_SMALL",
                            "Identity image resolution must be at least " + MIN_IDENTITY_IMAGE_DIM + "x" + MIN_IDENTITY_IMAGE_DIM + " pixels"))
            );
        }
        return new ImageDimensions(image.getWidth(), image.getHeight());
    }

}
