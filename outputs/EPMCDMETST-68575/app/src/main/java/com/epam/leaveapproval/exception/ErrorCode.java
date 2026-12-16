package com.epam.leaveapproval.exception;

import org.springframework.http.HttpStatus;

public enum ErrorCode {
    COMMENT_TOO_LONG(HttpStatus.BAD_REQUEST),
    COMMENT_NOT_PLAIN_TEXT(HttpStatus.BAD_REQUEST),
    VALIDATION_ERROR(HttpStatus.BAD_REQUEST),
    UNAUTHORIZED(HttpStatus.UNAUTHORIZED),
    SELF_APPROVAL_FORBIDDEN(HttpStatus.FORBIDDEN),
    FORBIDDEN_NOT_DIRECT_MANAGER(HttpStatus.FORBIDDEN),
    CSRF_TOKEN_INVALID(HttpStatus.FORBIDDEN),
    LEAVE_REQUEST_NOT_FOUND(HttpStatus.NOT_FOUND),
    USER_NOT_FOUND(HttpStatus.NOT_FOUND),
    REQUEST_NOT_PENDING(HttpStatus.CONFLICT),
    CONCURRENT_MODIFICATION(HttpStatus.CONFLICT),
    INSUFFICIENT_BALANCE(HttpStatus.UNPROCESSABLE_ENTITY),
    INVALID_LEAVE_DATA(HttpStatus.UNPROCESSABLE_ENTITY),
    INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR);

    private final HttpStatus httpStatus;

    ErrorCode(HttpStatus httpStatus) {
        this.httpStatus = httpStatus;
    }

    public HttpStatus getHttpStatus() {
        return httpStatus;
    }
}
