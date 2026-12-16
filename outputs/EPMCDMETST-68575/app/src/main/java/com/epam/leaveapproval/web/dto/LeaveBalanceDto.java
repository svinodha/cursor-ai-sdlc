package com.epam.leaveapproval.web.dto;

import com.epam.leaveapproval.domain.DurationUnit;
import com.epam.leaveapproval.domain.LeaveType;
import java.math.BigDecimal;

public record LeaveBalanceDto(
        LeaveType leaveType,
        BigDecimal remainingBalance,
        DurationUnit unit
) {
}
