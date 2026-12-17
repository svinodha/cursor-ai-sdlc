package com.epam.leaveapproval.web.dto;

import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.domain.EmployeeRole;

public record UserSummaryDto(
        String id,
        String displayName,
        String email,
        EmployeeRole role,
        String managerId
) {
    public static UserSummaryDto from(Employee employee) {
        return new UserSummaryDto(
                employee.id(),
                employee.displayName(),
                employee.email(),
                employee.role(),
                employee.managerId()
        );
    }
}
