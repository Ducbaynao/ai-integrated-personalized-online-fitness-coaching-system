package com.fitnesscoaching.platform.modules.user.adapter.in.web;

import com.fitnesscoaching.platform.common.exception.ErrorResponse;
import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import com.fitnesscoaching.platform.modules.media.application.service.UserAvatarMediaService;
import com.fitnesscoaching.platform.modules.user.application.service.UserSocialLinksService;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.Clock;
import java.time.Instant;
import java.util.Collections;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = {UserAvatarController.class, UserSocialLinksController.class})
public class UserProfileExtensionErrorAdvice {

    private final Clock clock;

    public UserProfileExtensionErrorAdvice(Clock clock) {
        this.clock = clock;
    }

    @ExceptionHandler(UserAvatarMediaService.AvatarNotFoundException.class)
    public ResponseEntity<ErrorResponse> handleAvatarNotFound(UserAvatarMediaService.AvatarNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ErrorResponse.of(
                "AVATAR_NOT_FOUND",
                ex.getMessage(),
                Instant.now(clock),
                RequestIdHolder.get(),
                Collections.emptyList()
        ));
    }

    @ExceptionHandler(UserSocialLinksService.SocialLinkConflictException.class)
    public ResponseEntity<ErrorResponse> handleSocialLinkConflict(UserSocialLinksService.SocialLinkConflictException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(ErrorResponse.of(
                ex.errorCode,
                ex.getMessage(),
                Instant.now(clock),
                RequestIdHolder.get(),
                Collections.emptyList()
        ));
    }
}
