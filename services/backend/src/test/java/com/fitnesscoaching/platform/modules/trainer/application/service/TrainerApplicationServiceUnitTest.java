package com.fitnesscoaching.platform.modules.trainer.application.service;

import com.fitnesscoaching.platform.common.exception.AccountUnavailableException;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.InvalidLifecycleTransitionException;
import com.fitnesscoaching.platform.common.exception.ScannerUnavailableException;
import com.fitnesscoaching.platform.common.exception.StorageUnavailableException;
import com.fitnesscoaching.platform.common.exception.TrainerApplicationAlreadyActiveException;
import com.fitnesscoaching.platform.common.exception.TrainerApplicationNotFoundException;
import com.fitnesscoaching.platform.common.exception.TrainerCapabilityUnavailableException;
import com.fitnesscoaching.platform.common.exception.TrainerProfileNotFoundException;
import com.fitnesscoaching.platform.common.exception.UserNotFoundException;
import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.media.application.port.in.MediaQueryPort;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.SubmitTrainerApplicationCommand;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerApplicationPort;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerCertificatePort;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerProfilePort;
import com.fitnesscoaching.platform.modules.trainer.domain.CoachingEligibility;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerActivityStatus;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplication;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerProfile;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentInfo;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationStatus;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TrainerApplicationServiceUnitTest {

    @Mock
    private TrainerProfilePort trainerProfilePort;

    @Mock
    private TrainerApplicationPort trainerApplicationPort;

    @Mock
    private TrainerCertificatePort trainerCertificatePort;

    @Mock
    private MediaQueryPort mediaQueryPort;

    @Mock
    private UserAccountStatusQuery userAccountStatusQuery;

    @Mock
    private UserRoleQuery userRoleQuery;

    @Mock
    private AuditService auditService;

    @Mock
    private TrainerDocumentStorageService documentStorageService;

    private final Instant fixedNow = Instant.parse("2026-09-22T08:00:00Z");
    private final Clock clock = Clock.fixed(fixedNow, ZoneOffset.UTC);

    private TrainerApplicationService service;

    private static final UUID TRAINER_ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID CERT_ID_1 = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID MEDIA_ID_1 = UUID.fromString("33333333-3333-3333-3333-333333333333");

    @BeforeEach
    void setUp() {
        service = new TrainerApplicationService(
                trainerProfilePort,
                trainerApplicationPort,
                trainerCertificatePort,
                mediaQueryPort,
                userAccountStatusQuery,
                userRoleQuery,
                auditService,
                documentStorageService,
                clock
        );
    }

    private TrainerProfile createTestProfile(TrainerVerificationStatus status, boolean active) {
        return new TrainerProfile(
                TRAINER_ID,
                "john-trainer",
                "Trainer bio",
                BigDecimal.valueOf(5),
                true,
                status,
                TrainerActivityStatus.ACTIVE,
                null,
                null,
                active,
                fixedNow.minusSeconds(3600),
                fixedNow.minusSeconds(3600)
        );
    }

    @Test
    @DisplayName("Submit: success creates pending application, updates profile verification status, and audits")
    void submitApplication_success() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, true)));
        when(trainerApplicationPort.hasActiveApplication(TRAINER_ID)).thenReturn(false);
        when(trainerCertificatePort.allCertificatesExistAndBelongToTrainer(List.of(CERT_ID_1), TRAINER_ID)).thenReturn(true);
        when(mediaQueryPort.allMediaExistOwnedAndClean(List.of(MEDIA_ID_1), TRAINER_ID)).thenReturn(true);
        when(trainerApplicationPort.save(any(TrainerApplication.class))).thenAnswer(inv -> inv.getArgument(0));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(CERT_ID_1),
                List.of(MEDIA_ID_1),
                "Application note for admin."
        );

        TrainerApplication app = service.submitApplication(command);

        assertThat(app.status()).isEqualTo(TrainerVerificationStatus.PENDING);
        assertThat(app.trainerId()).isEqualTo(TRAINER_ID);
        assertThat(app.submittedAt()).isEqualTo(fixedNow);
        assertThat(app.certificateIds()).containsExactly(CERT_ID_1);
        assertThat(app.documentMediaIds()).containsExactly(MEDIA_ID_1);
        assertThat(app.applicantNote()).isEqualTo("Application note for admin.");

        // Invariant: canCoach remains false
        CoachingEligibility eligibility = CoachingEligibility.evaluate(app.status(), TrainerActivityStatus.ACTIVE);
        assertThat(eligibility.eligible()).isFalse();
        assertThat(eligibility.blockingReasons()).contains("VERIFICATION_PENDING");

        verify(trainerProfilePort).updateVerificationStatus(TRAINER_ID, TrainerVerificationStatus.PENDING, fixedNow);

        ArgumentCaptor<AuditRecord> auditCaptor = ArgumentCaptor.forClass(AuditRecord.class);
        verify(auditService).recordAudit(auditCaptor.capture());
        AuditRecord audit = auditCaptor.getValue();
        assertThat(audit.actorUserId()).isEqualTo(TRAINER_ID);
        assertThat(audit.actorRole()).isEqualTo("TRAINER");
        assertThat(audit.action()).isEqualTo("TRAINER_APPLICATION_SUBMITTED");
        assertThat(audit.targetType()).isEqualTo("TRAINER_APPLICATION");
        assertThat(audit.targetId()).isEqualTo(app.id());
    }

    @Test
    @DisplayName("Submit: throws TrainerProfileNotFoundException when trainer profile does not exist")
    void submitApplication_missingTrainerProfile() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.empty());

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(TrainerProfileNotFoundException.class)
                .hasMessageContaining("Trainer profile not found");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws TrainerApplicationAlreadyActiveException when active application already exists")
    void submitApplication_alreadyActive() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, true)));
        when(trainerApplicationPort.hasActiveApplication(TRAINER_ID)).thenReturn(true);

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(TrainerApplicationAlreadyActiveException.class)
                .hasMessageContaining("already exists");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws TrainerApplicationAlreadyActiveException when profile verification is already PENDING")
    void submitApplication_profilePending() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.PENDING, true)));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(TrainerApplicationAlreadyActiveException.class);

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: resubmission succeeds when profile is REJECTED")
    void submitApplication_rejectedProfile_resubmissionSucceeds() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.REJECTED, true)));
        when(trainerApplicationPort.hasActiveApplication(TRAINER_ID)).thenReturn(false);
        when(trainerApplicationPort.save(any())).thenAnswer(inv -> inv.getArgument(0));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                "Updated qualifications for resubmission"
        );

        TrainerApplication result = service.submitApplication(command);

        assertThat(result).isNotNull();
        assertThat(result.status()).isEqualTo(TrainerVerificationStatus.PENDING);
        assertThat(result.applicantNote()).isEqualTo("Updated qualifications for resubmission");

        verify(trainerApplicationPort).save(any());
        verify(trainerProfilePort).updateVerificationStatus(eq(TRAINER_ID), eq(TrainerVerificationStatus.PENDING), any(Instant.class));
        verify(auditService).recordAudit(any(AuditRecord.class));
    }

    @Test
    @DisplayName("Submit: throws InvalidLifecycleTransitionException when profile is VERIFIED")
    void submitApplication_verifiedProfile_throwsInvalidLifecycleTransition() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.VERIFIED, true)));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(InvalidLifecycleTransitionException.class)
                .hasMessageContaining("Cannot submit application when trainer profile verification status is VERIFIED");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws InvalidLifecycleTransitionException when profile is SUSPENDED")
    void submitApplication_suspendedProfile_throwsInvalidLifecycleTransition() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.SUSPENDED, true)));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(InvalidLifecycleTransitionException.class)
                .hasMessageContaining("Cannot submit application when trainer profile verification status is SUSPENDED");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws ApplicationValidationException when applicantNote exceeds 2000 chars")
    void submitApplication_applicantNoteTooLong() {
        String longNote = "a".repeat(2001);
        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                longNote
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("2000 characters");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws ApplicationValidationException when duplicate certificateIds provided")
    void submitApplication_duplicateCertificateIds() {
        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(CERT_ID_1, CERT_ID_1),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("Duplicate certificate IDs");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws ApplicationValidationException when duplicate documentMediaIds provided")
    void submitApplication_duplicateDocumentMediaIds() {
        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(MEDIA_ID_1, MEDIA_ID_1),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("Duplicate document media IDs");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws ApplicationValidationException when certificate does not exist or belong to trainer")
    void submitApplication_certificateNotFoundOrNotOwned() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, true)));
        when(trainerApplicationPort.hasActiveApplication(TRAINER_ID)).thenReturn(false);
        when(trainerCertificatePort.allCertificatesExistAndBelongToTrainer(List.of(CERT_ID_1), TRAINER_ID)).thenReturn(false);

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(CERT_ID_1),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("certificates do not exist or do not belong");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws ApplicationValidationException when media does not exist or is unauthorized")
    void submitApplication_mediaNotFoundOrUnauthorized() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, true)));
        when(trainerApplicationPort.hasActiveApplication(TRAINER_ID)).thenReturn(false);
        when(mediaQueryPort.allMediaExistOwnedAndClean(List.of(MEDIA_ID_1), TRAINER_ID)).thenReturn(false);

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(MEDIA_ID_1),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("media files do not exist or are not authorized");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws TrainerCapabilityUnavailableException when trainer profile is inactive")
    void submitApplication_inactiveProfile() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, false)));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(TrainerCapabilityUnavailableException.class)
                .hasMessageContaining("inactive");

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws AccountUnavailableException when user account is not active")
    void submitApplication_accountSuspended() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.SUSPENDED));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(AccountUnavailableException.class);

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("Submit: throws UserNotFoundException when user does not exist")
    void submitApplication_userNotFound() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.empty());

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(),
                null
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(UserNotFoundException.class);

        verify(trainerApplicationPort, never()).save(any());
    }

    @Test
    @DisplayName("getCurrentApplication: returns current application when found")
    void getCurrentApplication_found() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, true)));

        TrainerApplication expected = new TrainerApplication(
                UUID.randomUUID(),
                TRAINER_ID,
                TrainerVerificationStatus.PENDING,
                fixedNow,
                null,
                null,
                null,
                "Note",
                List.of(),
                List.of(),
                fixedNow,
                fixedNow
        );
        when(trainerApplicationPort.findCurrentByTrainerId(TRAINER_ID)).thenReturn(Optional.of(expected));

        TrainerApplication result = service.getCurrentApplication(TRAINER_ID);

        assertThat(result).isNotNull();
        assertThat(result.id()).isEqualTo(expected.id());
        assertThat(result.status()).isEqualTo(TrainerVerificationStatus.PENDING);
    }

    @Test
    @DisplayName("getCurrentApplication: throws TrainerApplicationNotFoundException when no application exists")
    void getCurrentApplication_notFound() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, true)));
        when(trainerApplicationPort.findCurrentByTrainerId(TRAINER_ID)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.getCurrentApplication(TRAINER_ID))
                .isInstanceOf(TrainerApplicationNotFoundException.class)
                .hasMessageContaining("No trainer application found");
    }

    @Test
    @DisplayName("getCurrentApplication: throws TrainerProfileNotFoundException when trainer profile does not exist")
    void getCurrentApplication_missingTrainerProfile() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.getCurrentApplication(TRAINER_ID))
                .isInstanceOf(TrainerProfileNotFoundException.class)
                .hasMessageContaining("Trainer profile not found");
    }

    @Test
    @DisplayName("getCurrentApplication: throws TrainerCapabilityUnavailableException when trainer profile is inactive")
    void getCurrentApplication_inactiveTrainerProfile() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID)).thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, false)));

        assertThatThrownBy(() -> service.getCurrentApplication(TRAINER_ID))
                .isInstanceOf(TrainerCapabilityUnavailableException.class)
                .hasMessageContaining("Trainer profile is inactive");
    }

    @Test
    @DisplayName("getCurrentApplication: throws TrainerCapabilityUnavailableException when user has no TRAINER role")
    void getCurrentApplication_missingTrainerRole() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(false);

        assertThatThrownBy(() -> service.getCurrentApplication(TRAINER_ID))
                .isInstanceOf(TrainerCapabilityUnavailableException.class)
                .hasMessageContaining("Trainer capability is not active");
    }

    @Test
    @DisplayName("getCurrentApplication: throws AccountUnavailableException when user account is suspended")
    void getCurrentApplication_accountSuspended() {
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.SUSPENDED));

        assertThatThrownBy(() -> service.getCurrentApplication(TRAINER_ID))
                .isInstanceOf(AccountUnavailableException.class);
    }

    @Test
    @DisplayName("Record immutability: SubmitTrainerApplicationCommand defensively copies and is unmodifiable")
    void submitTrainerApplicationCommand_isImmutable() {
        java.util.List<UUID> mutableCerts = new java.util.ArrayList<>();
        mutableCerts.add(CERT_ID_1);
        java.util.List<UUID> mutableDocs = new java.util.ArrayList<>();
        mutableDocs.add(MEDIA_ID_1);

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                mutableCerts,
                mutableDocs,
                "Note"
        );

        // Mutating caller list does not affect command
        UUID extraCert = UUID.randomUUID();
        mutableCerts.add(extraCert);
        assertThat(command.certificateIds()).hasSize(1).doesNotContain(extraCert);

        // Mutating returned list directly throws UnsupportedOperationException
        assertThatThrownBy(() -> command.certificateIds().add(extraCert))
                .isInstanceOf(UnsupportedOperationException.class);
        assertThatThrownBy(() -> command.documentMediaIds().add(UUID.randomUUID()))
                .isInstanceOf(UnsupportedOperationException.class);
    }

    @Test
    @DisplayName("Record immutability: TrainerApplication defensively copies and is unmodifiable")
    void trainerApplication_isImmutable() {
        java.util.List<UUID> mutableCerts = new java.util.ArrayList<>();
        mutableCerts.add(CERT_ID_1);
        java.util.List<UUID> mutableDocs = new java.util.ArrayList<>();
        mutableDocs.add(MEDIA_ID_1);

        TrainerApplication app = new TrainerApplication(
                UUID.randomUUID(),
                TRAINER_ID,
                TrainerVerificationStatus.PENDING,
                fixedNow,
                null,
                null,
                null,
                "Note",
                mutableCerts,
                mutableDocs,
                fixedNow,
                fixedNow
        );

        // Mutating caller list does not affect application
        UUID extraCert = UUID.randomUUID();
        mutableCerts.add(extraCert);
        assertThat(app.certificateIds()).hasSize(1).doesNotContain(extraCert);

        // Mutating returned list directly throws UnsupportedOperationException
        assertThatThrownBy(() -> app.certificateIds().add(extraCert))
                .isInstanceOf(UnsupportedOperationException.class);
        assertThatThrownBy(() -> app.documentMediaIds().add(UUID.randomUUID()))
                .isInstanceOf(UnsupportedOperationException.class);
    }

    // ==========================================
    // uploadDocument tests
    // ==========================================

    @Test
    @DisplayName("uploadDocument: success flow validates, scans, stores, and saves media metadata")
    void uploadDocument_success() {
        byte[] bytes = "%PDF-1.4 sample".getBytes();
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(documentStorageService.validateAndDetectContentType(bytes, "application/pdf", "cert.pdf"))
                .thenReturn("application/pdf");
        when(documentStorageService.scanAndVerifyClean(bytes)).thenReturn("CLEAN");
        when(documentStorageService.computeSha256(bytes)).thenReturn("hash123");

        TrainerVerificationDocumentInfo doc = service.uploadDocument(TRAINER_ID, "cert.pdf", "application/pdf", bytes);

        assertThat(doc).isNotNull();
        assertThat(doc.originalFilename()).isEqualTo("cert.pdf");
        assertThat(doc.contentType()).isEqualTo("application/pdf");
        assertThat(doc.scanStatus()).isEqualTo("CLEAN");

        verify(documentStorageService).storeFile(any(), eq(bytes), eq("application/pdf"));
        verify(trainerApplicationPort).saveMediaFile(
                eq(doc.id()), eq(TRAINER_ID), eq("verification-docs"), any(), eq("cert.pdf"),
                eq("application/pdf"), eq((long) bytes.length), eq("hash123"), eq("CLEAN"), any());
    }

    @Test
    @DisplayName("uploadDocument: scanner failure aborts flow and does not store file or save metadata")
    void uploadDocument_scannerFailure_aborts() {
        byte[] bytes = "%PDF-1.4 sample".getBytes();
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(documentStorageService.validateAndDetectContentType(bytes, "application/pdf", "cert.pdf"))
                .thenReturn("application/pdf");
        when(documentStorageService.scanAndVerifyClean(bytes))
                .thenThrow(new ScannerUnavailableException("Scanner down"));

        assertThatThrownBy(() -> service.uploadDocument(TRAINER_ID, "cert.pdf", "application/pdf", bytes))
                .isInstanceOf(ScannerUnavailableException.class);

        verify(documentStorageService, never()).storeFile(any(), any(), any());
        verify(trainerApplicationPort, never()).saveMediaFile(any(), any(), any(), any(), any(), any(), anyLong(), any(), any(), any());
    }

    @Test
    @DisplayName("uploadDocument: storage failure aborts flow and does not save metadata")
    void uploadDocument_storageFailure_aborts() {
        byte[] bytes = "%PDF-1.4 sample".getBytes();
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(documentStorageService.validateAndDetectContentType(bytes, "application/pdf", "cert.pdf"))
                .thenReturn("application/pdf");
        when(documentStorageService.scanAndVerifyClean(bytes)).thenReturn("CLEAN");
        doThrow(new StorageUnavailableException("Storage down"))
                .when(documentStorageService).storeFile(any(), eq(bytes), eq("application/pdf"));

        assertThatThrownBy(() -> service.uploadDocument(TRAINER_ID, "cert.pdf", "application/pdf", bytes))
                .isInstanceOf(StorageUnavailableException.class);

        verify(trainerApplicationPort, never()).saveMediaFile(any(), any(), any(), any(), any(), any(), anyLong(), any(), any(), any());
    }

    @Test
    @DisplayName("uploadDocument: DB save failure cleans up orphaned S3 object")
    void uploadDocument_dbFailure_cleansUpS3Object() {
        byte[] bytes = "%PDF-1.4 sample".getBytes();
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(documentStorageService.validateAndDetectContentType(bytes, "application/pdf", "cert.pdf"))
                .thenReturn("application/pdf");
        when(documentStorageService.scanAndVerifyClean(bytes)).thenReturn("CLEAN");
        when(documentStorageService.computeSha256(bytes)).thenReturn("hash123");
        doThrow(new RuntimeException("DB connection error"))
                .when(trainerApplicationPort).saveMediaFile(any(), any(), any(), any(), any(), any(), anyLong(), any(), any(), any());

        assertThatThrownBy(() -> service.uploadDocument(TRAINER_ID, "cert.pdf", "application/pdf", bytes))
                .isInstanceOf(RuntimeException.class)
                .hasMessage("DB connection error");

        ArgumentCaptor<String> keyCaptor = ArgumentCaptor.forClass(String.class);
        verify(documentStorageService).deleteFile(keyCaptor.capture());
        assertThat(keyCaptor.getValue()).startsWith("verification-docs/" + TRAINER_ID + "/");
    }

    @Test
    @DisplayName("uploadDocument: identity image validates pixel dimensions and records collectionSessionId")
    void uploadDocument_identityImage_validatesDimensionsAndSession() {
        byte[] bytes = new byte[]{(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a};
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(documentStorageService.validateAndDetectContentType(bytes, "image/png", "front.png"))
                .thenReturn("image/png");
        when(documentStorageService.validateAndReadIdentityImageDimensions(bytes))
                .thenReturn(new TrainerDocumentStorageService.ImageDimensions(640, 480));
        when(documentStorageService.scanAndVerifyClean(bytes)).thenReturn("CLEAN");
        when(documentStorageService.computeSha256(bytes)).thenReturn("hash-front");

        TrainerVerificationDocumentInfo doc = service.uploadDocument(
                TRAINER_ID, "front.png", "image/png", bytes, "ID_CARD_FRONT", "sess-123");

        assertThat(doc.documentType()).isEqualTo("ID_CARD_FRONT");
        verify(trainerApplicationPort).saveIdentityUploadSession(
                eq(doc.id()), eq(TRAINER_ID), eq("ID_CARD_FRONT"), eq("sess-123"), eq(640), eq(480), any());
    }

    @Test
    @DisplayName("Submit: rejects identity bundle when collectionSessionId does not match uploaded session")
    void submitApplication_collectionSessionMismatch_rejected() {
        UUID frontId = UUID.randomUUID();
        UUID backId = UUID.randomUUID();
        UUID faceId = UUID.randomUUID();
        when(userAccountStatusQuery.getAccountStatus(TRAINER_ID)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(userRoleQuery.hasActiveRole(TRAINER_ID, "TRAINER")).thenReturn(true);
        when(trainerProfilePort.findByUserId(TRAINER_ID))
                .thenReturn(Optional.of(createTestProfile(TrainerVerificationStatus.NOT_SUBMITTED, true)));
        when(trainerApplicationPort.hasActiveApplication(TRAINER_ID)).thenReturn(false);
        when(mediaQueryPort.allMediaExistOwnedAndClean(List.of(frontId, backId, faceId), TRAINER_ID)).thenReturn(true);
        when(trainerApplicationPort.findOwnedVerificationMediaMetadata(TRAINER_ID, List.of(frontId, backId, faceId)))
                .thenReturn(List.of(
                        new TrainerApplicationPort.OwnedVerificationMediaMetadata(frontId, "image/jpeg", "CLEAN", "h1"),
                        new TrainerApplicationPort.OwnedVerificationMediaMetadata(backId, "image/jpeg", "CLEAN", "h2"),
                        new TrainerApplicationPort.OwnedVerificationMediaMetadata(faceId, "image/jpeg", "CLEAN", "h3")
                ));
        when(trainerApplicationPort.findIdentityUploadSessions(TRAINER_ID, List.of(frontId, backId, faceId)))
                .thenReturn(List.of(
                        new TrainerApplicationPort.IdentityUploadSessionRecord(frontId, TRAINER_ID, "ID_CARD_FRONT", "sess-A", 640, 480),
                        new TrainerApplicationPort.IdentityUploadSessionRecord(backId, TRAINER_ID, "ID_CARD_BACK", "sess-A", 640, 480),
                        new TrainerApplicationPort.IdentityUploadSessionRecord(faceId, TRAINER_ID, "FACE_CAPTURE", "sess-B", 640, 480)
                ));

        SubmitTrainerApplicationCommand command = new SubmitTrainerApplicationCommand(
                TRAINER_ID,
                List.of(),
                List.of(frontId, backId, faceId),
                null,
                "Nguyen Ngoc Anh",
                java.time.LocalDate.of(2000, 5, 10),
                "FEMALE",
                "anh@example.com",
                "0901234567",
                BigDecimal.valueOf(3),
                null,
                null,
                null,
                null,
                "sub-1",
                frontId,
                backId,
                faceId,
                "sess-A"
        );

        assertThatThrownBy(() -> service.submitApplication(command))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("collection session");
    }

    @Test
    @DisplayName("TrainerDocumentStorageService: rejects corrupt or undersized identity images and accepts >= 200x200")
    void documentStorageService_validatesIdentityImageDimensions() throws Exception {
        TrainerDocumentStorageService storage = new TrainerDocumentStorageService("", "", "", "", "", 3310, null);

        assertThatThrownBy(() -> storage.validateAndReadIdentityImageDimensions("not-an-image".getBytes()))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("decoded");

        java.awt.image.BufferedImage small = new java.awt.image.BufferedImage(120, 120, java.awt.image.BufferedImage.TYPE_INT_RGB);
        java.io.ByteArrayOutputStream smallOut = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(small, "png", smallOut);
        assertThatThrownBy(() -> storage.validateAndReadIdentityImageDimensions(smallOut.toByteArray()))
                .isInstanceOf(ApplicationValidationException.class)
                .hasMessageContaining("200x200");

        java.awt.image.BufferedImage valid = new java.awt.image.BufferedImage(320, 240, java.awt.image.BufferedImage.TYPE_INT_RGB);
        java.io.ByteArrayOutputStream validOut = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(valid, "png", validOut);
        TrainerDocumentStorageService.ImageDimensions dims = storage.validateAndReadIdentityImageDimensions(validOut.toByteArray());
        assertThat(dims.width()).isEqualTo(320);
        assertThat(dims.height()).isEqualTo(240);
    }
}
