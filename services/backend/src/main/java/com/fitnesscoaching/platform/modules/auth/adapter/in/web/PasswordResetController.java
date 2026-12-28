package com.fitnesscoaching.platform.modules.auth.adapter.in.web;

import com.fitnesscoaching.platform.modules.auth.application.port.in.PasswordResetUseCase;
import jakarta.annotation.PreDestroy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping("/api/v1/auth/password-resets")
public class PasswordResetController {
    private final PasswordResetUseCase resets;
    // Return before account lookup and SMTP, with a bounded backlog for public requests.
    private final ThreadPoolExecutor requests = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(32), Thread.ofPlatform().name("reset-mail-", 0).factory());

    public PasswordResetController(PasswordResetUseCase resets) {
        this.resets = resets;
    }

    @PreDestroy
    void stop() {
        requests.shutdownNow();
    }

    public record Request(@NotBlank @Email @Size(max = 320) String email) {
        @Override public String toString() { return "Request[REDACTED]"; }
    }

    public record Verification(
            @NotBlank @Email @Size(max = 320) String email,
            @NotBlank @Pattern(regexp = "[0-9]{6}") String otp) {
        @Override public String toString() { return "Verification[REDACTED]"; }
    }

    public record Grant(String resetToken) {
        @Override public String toString() { return "Grant[REDACTED]"; }
    }

    public record Confirmation(
            @NotBlank @Email @Size(max = 320) String email,
            @NotBlank @Pattern(regexp = "[A-Za-z0-9_-]{43}") String resetToken,
            @NotBlank @Size(min = 8, max = 128) String newPassword) {
        @Override public String toString() { return "Confirmation[REDACTED]"; }
    }

    @PostMapping
    public ResponseEntity<Void> request(@Valid @RequestBody Request body) {
        try {
            requests.execute(() -> resets.requestPasswordReset(body.email()));
            return ResponseEntity.accepted().build();
        } catch (RejectedExecutionException overloaded) {
            return ResponseEntity.status(429).build();
        }
    }

    @PostMapping("/verifications")
    public ResponseEntity<Grant> verify(@Valid @RequestBody Verification body) {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(new Grant(resets.verifyResetCode(body.email(), body.otp())));
    }

    @PostMapping("/confirmations")
    public ResponseEntity<Void> confirm(@Valid @RequestBody Confirmation body) {
        resets.resetPassword(body.email(), body.resetToken(), body.newPassword());
        return ResponseEntity.noContent().build();
    }
}
