package com.epam.leaveapproval.web.dto;

import com.epam.leaveapproval.domain.DurationUnit;
import com.epam.leaveapproval.domain.LeaveStatus;
import com.epam.leaveapproval.domain.LeaveType;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

public record LeaveHistoryItemDto(
        long id,
        LeaveType leaveType,
        LocalDate startDate,
        LocalDate endDate,
        BigDecimal duration,
        DurationUnit durationUnit,
        LeaveStatus status,
        Instant submittedAt,
        String managerComment,
        String approvedBy,
        String approvedByName,
        Instant approvedAt
) {
}
