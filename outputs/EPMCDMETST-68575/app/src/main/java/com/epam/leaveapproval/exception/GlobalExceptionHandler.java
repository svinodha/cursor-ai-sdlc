package com.epam.leaveapproval.exception;

import com.epam.leaveapproval.web.dto.ApiErrorDto;
import java.time.Clock;
import java.util.Collections;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    private final Clock clock;

    public GlobalExceptionHandler(Clock clock) {
        this.clock = clock;
    }

    @ExceptionHandler(LeaveApprovalException.class)
    public ResponseEntity<ApiErrorDto> handleLeaveApprovalException(LeaveApprovalException ex) {
        ErrorCode code = ex.getErrorCode();
        ApiErrorDto dto = new ApiErrorDto(
                code.name(),
                ex.getMessage(),
                clock.instant(),
                ex.getDetails());
        return ResponseEntity.status(code.getHttpStatus()).body(dto);
    }

    @ExceptionHandler(PessimisticLockingFailureException.class)
    public ResponseEntity<ApiErrorDto> handleLockingFailure(PessimisticLockingFailureException ex) {
        log.warn("Concurrent lock contention detected while processing leave approval.", ex);
        ErrorCode code = ErrorCode.CONCURRENT_MODIFICATION;
        ApiErrorDto dto = new ApiErrorDto(
                code.name(),
                "The leave request is currently being processed by another request. Please refresh and try again.",
                clock.instant(),
                Collections.emptyMap());
        return ResponseEntity.status(code.getHttpStatus()).body(dto);
    }

    @ExceptionHandler({
            HttpMessageNotReadableException.class,
            MethodArgumentTypeMismatchException.class,
            MissingServletRequestParameterException.class
    })
    public ResponseEntity<ApiErrorDto> handleBadRequest(Exception ex) {
        ErrorCode code = ErrorCode.VALIDATION_ERROR;
        ApiErrorDto dto = new ApiErrorDto(
                code.name(),
                "Invalid request payload or parameter format.",
                clock.instant(),
                Collections.emptyMap());
        return ResponseEntity.status(code.getHttpStatus()).body(dto);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiErrorDto> handleUnexpected(Exception ex) {
        log.error("Unhandled exception in Leave Approval API.", ex);
        ErrorCode code = ErrorCode.INTERNAL_ERROR;
        ApiErrorDto dto = new ApiErrorDto(
                code.name(),
                "An unexpected error occurred while processing your request.",
                clock.instant(),
                Collections.emptyMap());
        return ResponseEntity.status(code.getHttpStatus()).body(dto);
    }
}
