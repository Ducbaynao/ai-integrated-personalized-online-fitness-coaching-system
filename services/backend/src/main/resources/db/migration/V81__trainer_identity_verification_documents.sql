CREATE UNIQUE INDEX IF NOT EXISTS uq_trainer_verification_docs_app_media
    ON fitness.trainer_verification_documents (trainer_application_id, media_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_trainer_verification_docs_app_identity_type
    ON fitness.trainer_verification_documents (trainer_application_id, document_type)
    WHERE document_type IN ('ID_CARD_FRONT', 'ID_CARD_BACK', 'FACE_CAPTURE');
