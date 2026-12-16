package com.epam.leaveapproval.web.dto;

public record SessionResponseDto(
        UserSummaryDto currentUser,
        boolean hasDirectReports,
        String csrfToken
) {
}
