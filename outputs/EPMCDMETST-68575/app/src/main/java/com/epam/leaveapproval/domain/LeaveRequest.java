package com.epam.leaveapproval.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

public record LeaveRequest(
        long id,
        String employeeId,
        LeaveType leaveType,
        LocalDate startDate,
        LocalDate endDate,
        BigDecimal duration,
        DurationUnit durationUnit,
        LeaveStatus status,
        Instant submittedAt,
        String managerComment,
        String approvedBy,
        Instant approvedAt
) {
}
