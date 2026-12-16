package com.epam.leaveapproval.exception;

import java.util.Collections;
import java.util.Map;

public class LeaveApprovalException extends RuntimeException {

    private final ErrorCode errorCode;
    private final Map<String, Object> details;

    public LeaveApprovalException(ErrorCode errorCode, String message) {
        this(errorCode, message, Collections.emptyMap());
    }

    public LeaveApprovalException(ErrorCode errorCode, String message, Map<String, Object> details) {
        super(message);
        this.errorCode = errorCode;
        this.details = details == null ? Collections.emptyMap() : Collections.unmodifiableMap(details);
    }

    public ErrorCode getErrorCode() {
        return errorCode;
    }

    public Map<String, Object> getDetails() {
        return details;
    }
}
