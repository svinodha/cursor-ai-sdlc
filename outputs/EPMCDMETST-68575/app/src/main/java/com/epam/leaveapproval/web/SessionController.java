package com.epam.leaveapproval.web;

import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import com.epam.leaveapproval.service.SessionService;
import com.epam.leaveapproval.web.dto.SessionResponseDto;
import com.epam.leaveapproval.web.dto.SwitchUserRequestDto;
import com.epam.leaveapproval.web.dto.UserSummaryDto;
import jakarta.servlet.http.HttpSession;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(path = "/api", produces = MediaType.APPLICATION_JSON_VALUE)
public class SessionController {

    private final SessionService sessionService;

    public SessionController(SessionService sessionService) {
        this.sessionService = sessionService;
    }

    @GetMapping("/users")
    public Map<String, List<UserSummaryDto>> listUsers() {
        return Map.of("users", sessionService.listUsers());
    }

    @GetMapping("/session")
    public SessionResponseDto getSession(HttpSession session) {
        return sessionService.getCurrentSession(session);
    }

    @PostMapping(path = "/session/switch-user", consumes = MediaType.APPLICATION_JSON_VALUE)
    public SessionResponseDto switchUser(HttpSession session, @RequestBody(required = false) SwitchUserRequestDto body) {
        if (body == null || body.userId() == null || body.userId().isBlank()) {
            throw new LeaveApprovalException(ErrorCode.VALIDATION_ERROR, "userId must not be blank.");
        }
        return sessionService.switchUser(session, body.userId());
    }
}
