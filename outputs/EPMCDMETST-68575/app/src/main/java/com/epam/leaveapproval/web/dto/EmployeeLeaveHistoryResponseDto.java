package com.epam.leaveapproval.web.dto;

import java.util.List;

public record EmployeeLeaveHistoryResponseDto(
        String employeeId,
        String employeeName,
        List<LeaveBalanceDto> balances,
        List<LeaveHistoryItemDto> history
) {
}
