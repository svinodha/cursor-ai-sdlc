package com.epam.leaveapproval.config;

import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import com.epam.leaveapproval.repository.EmployeeRepository;
import jakarta.servlet.http.HttpSession;
import org.springframework.stereotype.Component;

@Component
public class SessionActorContextResolver implements ActorContextResolver {

    public static final String ACTIVE_USER_ID_ATTR = "ACTIVE_USER_ID";
    public static final String DEFAULT_USER_ID = "mgr-alice";

    private final EmployeeRepository employeeRepository;

    public SessionActorContextResolver(EmployeeRepository employeeRepository) {
        this.employeeRepository = employeeRepository;
    }

    @Override
    public Employee getCurrentActor(HttpSession session) {
        Object attr = session.getAttribute(ACTIVE_USER_ID_ATTR);
        String userId;
        if (attr == null) {
            userId = DEFAULT_USER_ID;
            session.setAttribute(ACTIVE_USER_ID_ATTR, userId);
        } else {
            userId = attr.toString();
        }

        return employeeRepository.findById(userId)
                .orElseThrow(() -> new LeaveApprovalException(
                        ErrorCode.UNAUTHORIZED,
                        "Active session user could not be resolved."));
    }

    @Override
    public Employee switchActor(HttpSession session, String userId) {
        if (userId == null || userId.isBlank()) {
            throw new LeaveApprovalException(
                    ErrorCode.VALIDATION_ERROR,
                    "userId must not be blank.");
        }

        Employee employee = employeeRepository.findById(userId.trim())
                .orElseThrow(() -> new LeaveApprovalException(
                        ErrorCode.USER_NOT_FOUND,
                        "User not found: " + userId.trim()));

        session.setAttribute(ACTIVE_USER_ID_ATTR, employee.id());
        return employee;
    }
}
