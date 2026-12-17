package com.epam.leaveapproval.service;

import com.epam.leaveapproval.domain.CommentValidator;
import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.domain.LeaveBalance;
import com.epam.leaveapproval.domain.LeaveRequest;
import com.epam.leaveapproval.domain.LeaveStatus;
import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import com.epam.leaveapproval.repository.EmployeeRepository;
import com.epam.leaveapproval.repository.LeaveBalanceRepository;
import com.epam.leaveapproval.repository.LeaveRequestRepository;
import com.epam.leaveapproval.web.dto.ApprovalResponseDto;
import com.epam.leaveapproval.web.dto.EmployeeLeaveHistoryResponseDto;
import com.epam.leaveapproval.web.dto.LeaveBalanceDto;
import com.epam.leaveapproval.web.dto.LeaveHistoryItemDto;
import com.epam.leaveapproval.web.dto.PendingLeaveRequestDto;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LeaveApprovalService {

    private static final Logger log = LoggerFactory.getLogger(LeaveApprovalService.class);

    private final LeaveRequestRepository leaveRequestRepository;
    private final LeaveBalanceRepository leaveBalanceRepository;
    private final EmployeeRepository employeeRepository;
    private final CommentValidator commentValidator;
    private final Clock clock;

    public LeaveApprovalService(
            LeaveRequestRepository leaveRequestRepository,
            LeaveBalanceRepository leaveBalanceRepository,
            EmployeeRepository employeeRepository,
            CommentValidator commentValidator,
            Clock clock) {
        this.leaveRequestRepository = leaveRequestRepository;
        this.leaveBalanceRepository = leaveBalanceRepository;
        this.employeeRepository = employeeRepository;
        this.commentValidator = commentValidator;
        this.clock = clock;
    }

    public List<PendingLeaveRequestDto> getPendingRequestsForManager(Employee actor) {
        return leaveRequestRepository.findPendingForManager(actor.id()).stream()
                .map(row -> new PendingLeaveRequestDto(
                        row.id(),
                        row.employeeId(),
                        row.employeeName(),
                        row.leaveType(),
                        row.startDate(),
                        row.endDate(),
                        row.duration(),
                        row.durationUnit(),
                        row.status(),
                        row.submittedAt(),
                        row.currentBalance()))
                .toList();
    }

    public EmployeeLeaveHistoryResponseDto getEmployeeLeaveHistory(Employee actor) {
        List<LeaveBalanceDto> balances = leaveBalanceRepository.findByEmployeeId(actor.id()).stream()
                .map(b -> new LeaveBalanceDto(b.leaveType(), b.remainingBalance(), b.unit()))
                .toList();

        List<LeaveHistoryItemDto> history = leaveRequestRepository.findHistoryForEmployee(actor.id()).stream()
                .map(row -> new LeaveHistoryItemDto(
                        row.id(),
                        row.leaveType(),
                        row.startDate(),
                        row.endDate(),
                        row.duration(),
                        row.durationUnit(),
                        row.status(),
                        row.submittedAt(),
                        row.managerComment(),
                        row.approvedBy(),
                        row.approvedByName(),
                        row.approvedAt()))
                .toList();

        return new EmployeeLeaveHistoryResponseDto(actor.id(), actor.displayName(), balances, history);
    }

    @Transactional
    public ApprovalResponseDto approveLeaveRequest(Employee actor, long requestId, String rawComment) {
        // Step 1: Validate comment before locking DB rows
        String normalizedComment;
        try {
            normalizedComment = commentValidator.normalizeAndValidate(rawComment);
        } catch (LeaveApprovalException ex) {
            log.info("Approval outcome=VALIDATION_FAILED requestId={} actorId={} code={} commentLength={}",
                    requestId, actor.id(), ex.getErrorCode(), rawComment == null ? 0 : rawComment.length());
            throw ex;
        }
        int commentLength = normalizedComment == null ? 0 : normalizedComment.length();

        // Step 2: Lock leave request row
        LeaveRequest request = leaveRequestRepository.findByIdForUpdate(requestId)
                .orElseThrow(() -> {
                    log.info("Approval outcome=NOT_FOUND requestId={} actorId={}", requestId, actor.id());
                    return new LeaveApprovalException(
                            ErrorCode.LEAVE_REQUEST_NOT_FOUND,
                            "Leave request #" + requestId + " was not found.");
                });

        // Step 3: Load requesting employee and enforce direct-report authorization (block self-approval)
        if (request.employeeId().equals(actor.id())) {
            log.info("Approval outcome=DENIED reason=SELF_APPROVAL requestId={} actorId={} employeeId={}",
                    requestId, actor.id(), request.employeeId());
            throw new LeaveApprovalException(
                    ErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Managers cannot approve their own leave requests.");
        }

        Employee requester = employeeRepository.findById(request.employeeId())
                .orElseThrow(() -> new LeaveApprovalException(
                        ErrorCode.INVALID_LEAVE_DATA,
                        "Requesting employee record is missing for request #" + requestId + "."));

        if (requester.managerId() == null || !requester.managerId().equals(actor.id())) {
            log.info("Approval outcome=DENIED reason=NOT_DIRECT_MANAGER requestId={} actorId={} employeeId={}",
                    requestId, actor.id(), request.employeeId());
            throw new LeaveApprovalException(
                    ErrorCode.FORBIDDEN_NOT_DIRECT_MANAGER,
                    "You are not authorized to approve leave requests for " + requester.displayName() + ".");
        }

        // Step 4: Verify request status is PENDING
        if (request.status() != LeaveStatus.PENDING) {
            log.info("Approval outcome=CONFLICT status={} requestId={} actorId={} employeeId={}",
                    request.status(), requestId, actor.id(), request.employeeId());
            throw new LeaveApprovalException(
                    ErrorCode.REQUEST_NOT_PENDING,
                    "Leave request #" + requestId + " is no longer pending (current status: " + request.status() + ").",
                    Map.of("currentStatus", request.status().name()));
        }

        // Step 5: Validate stored request duration
        if (request.duration() == null || request.duration().compareTo(BigDecimal.ZERO) <= 0) {
            throw new LeaveApprovalException(
                    ErrorCode.INVALID_LEAVE_DATA,
                    "Leave request #" + requestId + " has an invalid duration.");
        }

        // Step 6: Lock employee leave balance row and validate balance & unit
        LeaveBalance balance = leaveBalanceRepository.findForUpdate(request.employeeId(), request.leaveType())
                .orElseThrow(() -> {
                    log.info("Approval outcome=INSUFFICIENT_BALANCE reason=MISSING_BALANCE requestId={} actorId={} employeeId={} leaveType={}",
                            requestId, actor.id(), request.employeeId(), request.leaveType());
                    return new LeaveApprovalException(
                            ErrorCode.INSUFFICIENT_BALANCE,
                            "Insufficient " + request.leaveType() + " leave balance: no balance record found for "
                                    + requester.displayName() + ".",
                            Map.of(
                                    "leaveType", request.leaveType().name(),
                                    "requestedDuration", request.duration(),
                                    "remainingBalance", BigDecimal.ZERO,
                                    "unit", request.durationUnit().name()));
                });

        if (balance.unit() != request.durationUnit()) {
            log.info("Approval outcome=INSUFFICIENT_BALANCE reason=UNIT_MISMATCH requestId={} actorId={} employeeId={} leaveType={}",
                    requestId, actor.id(), request.employeeId(), request.leaveType());
            throw new LeaveApprovalException(
                    ErrorCode.INSUFFICIENT_BALANCE,
                    "Leave balance unit (" + balance.unit() + ") does not match request duration unit ("
                            + request.durationUnit() + ").",
                    Map.of(
                            "leaveType", request.leaveType().name(),
                            "requestedDuration", request.duration(),
                            "requestUnit", request.durationUnit().name(),
                            "balanceUnit", balance.unit().name()));
        }

        if (balance.remainingBalance().compareTo(request.duration()) < 0) {
            log.info("Approval outcome=INSUFFICIENT_BALANCE requestId={} actorId={} employeeId={} leaveType={}",
                    requestId, actor.id(), request.employeeId(), request.leaveType());
            throw new LeaveApprovalException(
                    ErrorCode.INSUFFICIENT_BALANCE,
                    String.format("Insufficient %s leave balance: requested %s %s, remaining %s %s.",
                            request.leaveType(),
                            request.duration().toPlainString(),
                            request.durationUnit(),
                            balance.remainingBalance().toPlainString(),
                            balance.unit()),
                    Map.of(
                            "leaveType", request.leaveType().name(),
                            "requestedDuration", request.duration(),
                            "remainingBalance", balance.remainingBalance(),
                            "unit", balance.unit().name()));
        }

        // Step 7: Atomic conditional updates
        Instant now = clock.instant();
        int updatedRequests = leaveRequestRepository.approveIfPending(
                request.id(), normalizedComment, actor.id(), now);
        if (updatedRequests != 1) {
            log.info("Approval outcome=CONFLICT reason=GUARDED_UPDATE_FAILED requestId={} actorId={} employeeId={}",
                    requestId, actor.id(), request.employeeId());
            throw new LeaveApprovalException(
                    ErrorCode.REQUEST_NOT_PENDING,
                    "Leave request #" + requestId + " was already processed.");
        }

        int updatedBalances = leaveBalanceRepository.deductBalance(
                request.employeeId(), request.leaveType(), request.duration(), now);
        if (updatedBalances != 1) {
            log.info("Approval outcome=INSUFFICIENT_BALANCE reason=GUARDED_DEDUCT_FAILED requestId={} actorId={} employeeId={}",
                    requestId, actor.id(), request.employeeId());
            throw new LeaveApprovalException(
                    ErrorCode.INSUFFICIENT_BALANCE,
                    "Insufficient " + request.leaveType() + " leave balance to complete approval.");
        }

        BigDecimal newBalance = balance.remainingBalance().subtract(request.duration());

        log.info("Approval outcome=APPROVED requestId={} actorId={} employeeId={} leaveType={} commentLength={}",
                requestId, actor.id(), request.employeeId(), request.leaveType(), commentLength);

        ApprovalResponseDto.ApprovedRequestDto approvedRequestDto = new ApprovalResponseDto.ApprovedRequestDto(
                request.id(),
                request.employeeId(),
                requester.displayName(),
                request.leaveType(),
                request.startDate(),
                request.endDate(),
                request.duration(),
                request.durationUnit(),
                LeaveStatus.APPROVED,
                request.submittedAt(),
                normalizedComment,
                actor.id(),
                actor.displayName(),
                now);

        LeaveBalanceDto updatedBalanceDto = new LeaveBalanceDto(
                request.leaveType(),
                newBalance,
                balance.unit());

        String confirmationMessage = String.format(
                "Leave request #%d for %s has been approved.",
                request.id(),
                requester.displayName());

        return new ApprovalResponseDto(confirmationMessage, approvedRequestDto, updatedBalanceDto);
    }
}
