package com.epam.leaveapproval.domain;

public record Employee(
        String id,
        String displayName,
        String email,
        EmployeeRole role,
        String managerId
) {
}
