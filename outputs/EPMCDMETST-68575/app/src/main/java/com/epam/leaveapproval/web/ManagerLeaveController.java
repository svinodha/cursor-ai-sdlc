package com.epam.leaveapproval.web;

import com.epam.leaveapproval.config.ActorContextResolver;
import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import com.epam.leaveapproval.service.LeaveApprovalService;
import com.epam.leaveapproval.web.dto.ApprovalResponseDto;
import com.epam.leaveapproval.web.dto.ApproveLeaveRequestDto;
import com.epam.leaveapproval.web.dto.PendingLeaveRequestDto;
import jakarta.servlet.http.HttpSession;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(path = "/api/manager", produces = MediaType.APPLICATION_JSON_VALUE)
public class ManagerLeaveController {

    private final ActorContextResolver actorContextResolver;
    private final LeaveApprovalService leaveApprovalService;

    public ManagerLeaveController(
            ActorContextResolver actorContextResolver,
            LeaveApprovalService leaveApprovalService) {
        this.actorContextResolver = actorContextResolver;
        this.leaveApprovalService = leaveApprovalService;
    }

    @GetMapping("/pending-requests")
    public Map<String, Object> getPendingRequests(HttpSession session) {
        Employee actor = actorContextResolver.getCurrentActor(session);
        List<PendingLeaveRequestDto> requests = leaveApprovalService.getPendingRequestsForManager(actor);
        return Map.of(
                "managerId", actor.id(),
                "requests", requests);
    }

    @PostMapping("/leave-requests/{requestId}/approve")
    public ApprovalResponseDto approveLeaveRequest(
            HttpSession session,
            @PathVariable("requestId") long requestId,
            @RequestBody(required = false) ApproveLeaveRequestDto body) {

        if (requestId <= 0) {
            throw new LeaveApprovalException(ErrorCode.VALIDATION_ERROR, "requestId must be a positive integer.");
        }

        Employee actor = actorContextResolver.getCurrentActor(session);
        String rawComment = body == null ? null : body.comment();
        return leaveApprovalService.approveLeaveRequest(actor, requestId, rawComment);
    }
}
