package com.epam.leaveapproval.domain;

import java.math.BigDecimal;
import java.time.Instant;

public record LeaveBalance(
        long id,
        String employeeId,
        LeaveType leaveType,
        BigDecimal remainingBalance,
        DurationUnit unit,
        Instant updatedAt
) {
}
