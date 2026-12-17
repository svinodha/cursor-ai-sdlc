package com.epam.leaveapproval.web.dto;

import java.time.Instant;
import java.util.Map;

public record ApiErrorDto(
        String code,
        String message,
        Instant timestamp,
        Map<String, Object> details
) {
}
