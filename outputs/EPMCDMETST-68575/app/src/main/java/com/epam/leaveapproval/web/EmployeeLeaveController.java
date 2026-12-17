package com.epam.leaveapproval.web;

import com.epam.leaveapproval.config.ActorContextResolver;
import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.service.LeaveApprovalService;
import com.epam.leaveapproval.web.dto.EmployeeLeaveHistoryResponseDto;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(path = "/api/employee", produces = MediaType.APPLICATION_JSON_VALUE)
public class EmployeeLeaveController {

    private final ActorContextResolver actorContextResolver;
    private final LeaveApprovalService leaveApprovalService;

    public EmployeeLeaveController(
            ActorContextResolver actorContextResolver,
            LeaveApprovalService leaveApprovalService) {
        this.actorContextResolver = actorContextResolver;
        this.leaveApprovalService = leaveApprovalService;
    }

    @GetMapping("/leave-history")
    public EmployeeLeaveHistoryResponseDto getLeaveHistory(HttpSession session) {
        Employee actor = actorContextResolver.getCurrentActor(session);
        return leaveApprovalService.getEmployeeLeaveHistory(actor);
    }
}
