package com.epam.leaveapproval.service;

import com.epam.leaveapproval.config.ActorContextResolver;
import com.epam.leaveapproval.config.SessionCsrfFilter;
import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.repository.EmployeeRepository;
import com.epam.leaveapproval.web.dto.SessionResponseDto;
import com.epam.leaveapproval.web.dto.UserSummaryDto;
import jakarta.servlet.http.HttpSession;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class SessionService {

    private final EmployeeRepository employeeRepository;
    private final ActorContextResolver actorContextResolver;

    public SessionService(EmployeeRepository employeeRepository, ActorContextResolver actorContextResolver) {
        this.employeeRepository = employeeRepository;
        this.actorContextResolver = actorContextResolver;
    }

    public List<UserSummaryDto> listUsers() {
        return employeeRepository.findAllOrdered().stream()
                .map(UserSummaryDto::from)
                .toList();
    }

    public SessionResponseDto getCurrentSession(HttpSession session) {
        Employee actor = actorContextResolver.getCurrentActor(session);
        String csrfToken = SessionCsrfFilter.getOrCreateToken(session);
        boolean hasDirectReports = employeeRepository.hasDirectReports(actor.id());
        return new SessionResponseDto(UserSummaryDto.from(actor), hasDirectReports, csrfToken);
    }

    public SessionResponseDto switchUser(HttpSession session, String userId) {
        Employee actor = actorContextResolver.switchActor(session, userId);
        String csrfToken = SessionCsrfFilter.getOrCreateToken(session);
        boolean hasDirectReports = employeeRepository.hasDirectReports(actor.id());
        return new SessionResponseDto(UserSummaryDto.from(actor), hasDirectReports, csrfToken);
    }
}
