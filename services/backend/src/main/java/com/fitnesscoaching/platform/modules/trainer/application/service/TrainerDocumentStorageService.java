package com.fitnesscoaching.platform.modules.trainer.application.service;

import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.services.s3.S3Client;
import java.util.function.Supplier;

/** Compatibility facade; all binary storage and scanning use the shared implementation. */
@Service
public class TrainerDocumentStorageService extends BinaryMediaStorage {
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
}
