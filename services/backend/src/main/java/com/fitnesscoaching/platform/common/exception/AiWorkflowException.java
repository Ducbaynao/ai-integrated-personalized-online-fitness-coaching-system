package com.fitnesscoaching.platform.common.exception;

import org.springframework.http.HttpStatus;

import java.util.Collections;
import java.util.List;

/**
 * Structured workflow exception for WF-08 command endpoints (PATCH/clarify/decision)
 * producing canonical WF_* error codes without altering legacy endpoint error codes.
 */
public class AiWorkflowException extends RuntimeException {

    private final HttpStatus status;
    private final String errorCode;
    private final List<FieldErrorDto> fieldErrors;

    public AiWorkflowException(HttpStatus status, String errorCode, String message) {
        this(status, errorCode, message, Collections.emptyList());
    }

    public AiWorkflowException(HttpStatus status, String errorCode, String message, List<FieldErrorDto> fieldErrors) {
        super(message);
        this.status = status;
        this.errorCode = errorCode;
        this.fieldErrors = fieldErrors != null ? fieldErrors : Collections.emptyList();
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getErrorCode() {
        return errorCode;
    }

    public List<FieldErrorDto> getFieldErrors() {
        return fieldErrors;
    }
}
