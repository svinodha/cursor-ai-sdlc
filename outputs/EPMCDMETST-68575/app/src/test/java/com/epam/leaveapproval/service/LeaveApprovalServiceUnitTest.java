package com.epam.leaveapproval.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.epam.leaveapproval.domain.CommentValidator;
import com.epam.leaveapproval.domain.DurationUnit;
import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.domain.EmployeeRole;
import com.epam.leaveapproval.domain.LeaveBalance;
import com.epam.leaveapproval.domain.LeaveRequest;
import com.epam.leaveapproval.domain.LeaveStatus;
import com.epam.leaveapproval.domain.LeaveType;
import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import com.epam.leaveapproval.repository.EmployeeRepository;
import com.epam.leaveapproval.repository.LeaveBalanceRepository;
import com.epam.leaveapproval.repository.LeaveRequestRepository;
import com.epam.leaveapproval.web.dto.ApprovalResponseDto;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class LeaveApprovalServiceUnitTest {

    private static final Instant FIXED_NOW = Instant.parse("2026-12-16T12:30:00Z");

    @Mock
    private LeaveRequestRepository leaveRequestRepository;

    @Mock
    private LeaveBalanceRepository leaveBalanceRepository;

    @Mock
    private EmployeeRepository employeeRepository;

    private LeaveApprovalService service;

    private final Employee mgrAlice = new Employee(
            "mgr-alice", "Alice Morgan", "alice@example.com", EmployeeRole.MANAGER, "mgr-david");
    private final Employee mgrDavid = new Employee(
            "mgr-david", "David Patel", "david@example.com", EmployeeRole.MANAGER, null);
    private final Employee empBob = new Employee(
            "emp-bob", "Bob Chen", "bob@example.com", EmployeeRole.EMPLOYEE, "mgr-alice");
    private final Employee empEvan = new Employee(
            "emp-evan", "Evan Brooks", "evan@example.com", EmployeeRole.EMPLOYEE, "mgr-david");

    @BeforeEach
    void setUp() {
        Clock fixedClock = Clock.fixed(FIXED_NOW, ZoneOffset.UTC);
        service = new LeaveApprovalService(
                leaveRequestRepository,
                leaveBalanceRepository,
                employeeRepository,
                new CommentValidator(),
                fixedClock);
    }

    @Test
    void approvesPendingRequestWithCommentAndDeductsDaysBalance() {
        LeaveRequest req = pendingRequest(101L, "emp-bob", LeaveType.ANNUAL, "3.00", DurationUnit.DAYS);
        LeaveBalance bal = balance("emp-bob", LeaveType.ANNUAL, "12.00", DurationUnit.DAYS);

        when(leaveRequestRepository.findByIdForUpdate(101L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));
        when(leaveBalanceRepository.findForUpdate("emp-bob", LeaveType.ANNUAL)).thenReturn(Optional.of(bal));
        when(leaveRequestRepository.approveIfPending(101L, "Enjoy!", "mgr-alice", FIXED_NOW)).thenReturn(1);
        when(leaveBalanceRepository.deductBalance("emp-bob", LeaveType.ANNUAL, new BigDecimal("3.00"), FIXED_NOW))
                .thenReturn(1);

        ApprovalResponseDto res = service.approveLeaveRequest(mgrAlice, 101L, "  Enjoy!  ");

        assertThat(res.message()).contains("#101").contains("Bob Chen");
        assertThat(res.request().status()).isEqualTo(LeaveStatus.APPROVED);
        assertThat(res.request().managerComment()).isEqualTo("Enjoy!");
        assertThat(res.request().approvedBy()).isEqualTo("mgr-alice");
        assertThat(res.request().approvedByName()).isEqualTo("Alice Morgan");
        assertThat(res.request().approvedAt()).isEqualTo(FIXED_NOW);
        assertThat(res.updatedBalance().remainingBalance()).isEqualByComparingTo("9.00");
        assertThat(res.updatedBalance().unit()).isEqualTo(DurationUnit.DAYS);
    }

    @Test
    void approvesPendingRequestWithBlankCommentStoredAsNull() {
        LeaveRequest req = pendingRequest(101L, "emp-bob", LeaveType.ANNUAL, "2.00", DurationUnit.DAYS);
        LeaveBalance bal = balance("emp-bob", LeaveType.ANNUAL, "12.00", DurationUnit.DAYS);

        when(leaveRequestRepository.findByIdForUpdate(101L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));
        when(leaveBalanceRepository.findForUpdate("emp-bob", LeaveType.ANNUAL)).thenReturn(Optional.of(bal));
        when(leaveRequestRepository.approveIfPending(101L, null, "mgr-alice", FIXED_NOW)).thenReturn(1);
        when(leaveBalanceRepository.deductBalance("emp-bob", LeaveType.ANNUAL, new BigDecimal("2.00"), FIXED_NOW))
                .thenReturn(1);

        ApprovalResponseDto res = service.approveLeaveRequest(mgrAlice, 101L, "   ");

        assertThat(res.request().managerComment()).isNull();
        assertThat(res.updatedBalance().remainingBalance()).isEqualByComparingTo("10.00");
    }

    @Test
    void approvesHoursDurationUnitRequest() {
        LeaveRequest req = pendingRequest(201L, "emp-bob", LeaveType.PERSONAL, "4.50", DurationUnit.HOURS);
        LeaveBalance bal = balance("emp-bob", LeaveType.PERSONAL, "16.00", DurationUnit.HOURS);

        when(leaveRequestRepository.findByIdForUpdate(201L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));
        when(leaveBalanceRepository.findForUpdate("emp-bob", LeaveType.PERSONAL)).thenReturn(Optional.of(bal));
        when(leaveRequestRepository.approveIfPending(201L, null, "mgr-alice", FIXED_NOW)).thenReturn(1);
        when(leaveBalanceRepository.deductBalance("emp-bob", LeaveType.PERSONAL, new BigDecimal("4.50"), FIXED_NOW))
                .thenReturn(1);

        ApprovalResponseDto res = service.approveLeaveRequest(mgrAlice, 201L, null);

        assertThat(res.request().durationUnit()).isEqualTo(DurationUnit.HOURS);
        assertThat(res.updatedBalance().remainingBalance()).isEqualByComparingTo("11.50");
        assertThat(res.updatedBalance().unit()).isEqualTo(DurationUnit.HOURS);
    }

    @Test
    void approvesWhenRemainingBalanceEqualsRequestedDuration() {
        LeaveRequest req = pendingRequest(104L, "emp-bob", LeaveType.SICK, "4.00", DurationUnit.DAYS);
        LeaveBalance bal = balance("emp-bob", LeaveType.SICK, "4.00", DurationUnit.DAYS);

        when(leaveRequestRepository.findByIdForUpdate(104L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));
        when(leaveBalanceRepository.findForUpdate("emp-bob", LeaveType.SICK)).thenReturn(Optional.of(bal));
        when(leaveRequestRepository.approveIfPending(104L, null, "mgr-alice", FIXED_NOW)).thenReturn(1);
        when(leaveBalanceRepository.deductBalance("emp-bob", LeaveType.SICK, new BigDecimal("4.00"), FIXED_NOW))
                .thenReturn(1);

        ApprovalResponseDto res = service.approveLeaveRequest(mgrAlice, 104L, null);

        assertThat(res.updatedBalance().remainingBalance()).isEqualByComparingTo("0.00");
    }

    @Test
    void rejectsInsufficientBalanceWithoutMutations() {
        LeaveRequest req = pendingRequest(103L, "emp-bob", LeaveType.ANNUAL, "5.00", DurationUnit.DAYS);
        LeaveBalance bal = balance("emp-bob", LeaveType.ANNUAL, "2.00", DurationUnit.DAYS);

        when(leaveRequestRepository.findByIdForUpdate(103L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));
        when(leaveBalanceRepository.findForUpdate("emp-bob", LeaveType.ANNUAL)).thenReturn(Optional.of(bal));

        assertThatThrownBy(() -> service.approveLeaveRequest(mgrAlice, 103L, "ok"))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.INSUFFICIENT_BALANCE);

        verify(leaveRequestRepository, never()).approveIfPending(any(Long.class), any(), any(), any());
        verify(leaveBalanceRepository, never()).deductBalance(any(), any(), any(), any());
    }

    @Test
    void rejectsMissingBalanceRowWithInsufficientBalance() {
        LeaveRequest req = pendingRequest(202L, "emp-bob", LeaveType.PERSONAL, "1.00", DurationUnit.DAYS);

        when(leaveRequestRepository.findByIdForUpdate(202L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));
        when(leaveBalanceRepository.findForUpdate("emp-bob", LeaveType.PERSONAL)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.approveLeaveRequest(mgrAlice, 202L, null))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.INSUFFICIENT_BALANCE);
    }

    @Test
    void rejectsDurationUnitMismatchWithInsufficientBalance() {
        LeaveRequest req = pendingRequest(203L, "emp-bob", LeaveType.ANNUAL, "2.00", DurationUnit.HOURS);
        LeaveBalance bal = balance("emp-bob", LeaveType.ANNUAL, "12.00", DurationUnit.DAYS);

        when(leaveRequestRepository.findByIdForUpdate(203L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));
        when(leaveBalanceRepository.findForUpdate("emp-bob", LeaveType.ANNUAL)).thenReturn(Optional.of(bal));

        assertThatThrownBy(() -> service.approveLeaveRequest(mgrAlice, 203L, null))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.INSUFFICIENT_BALANCE);

        verify(leaveRequestRepository, never()).approveIfPending(any(Long.class), any(), any(), any());
    }

    @Test
    void rejectsSelfApproval() {
        LeaveRequest req = pendingRequest(106L, "mgr-alice", LeaveType.ANNUAL, "2.00", DurationUnit.DAYS);
        when(leaveRequestRepository.findByIdForUpdate(106L)).thenReturn(Optional.of(req));

        assertThatThrownBy(() -> service.approveLeaveRequest(mgrAlice, 106L, null))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.SELF_APPROVAL_FORBIDDEN);
    }

    @Test
    void rejectsCrossTeamManager() {
        LeaveRequest req = pendingRequest(105L, "emp-evan", LeaveType.ANNUAL, "2.00", DurationUnit.DAYS);
        when(leaveRequestRepository.findByIdForUpdate(105L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-evan")).thenReturn(Optional.of(empEvan));

        assertThatThrownBy(() -> service.approveLeaveRequest(mgrAlice, 105L, null))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.FORBIDDEN_NOT_DIRECT_MANAGER);
    }

    @Test
    void rejectsNonManagerEmployee() {
        LeaveRequest req = pendingRequest(105L, "emp-evan", LeaveType.ANNUAL, "2.00", DurationUnit.DAYS);
        when(leaveRequestRepository.findByIdForUpdate(105L)).thenReturn(Optional.of(req));
        when(employeeRepository.findById("emp-evan")).thenReturn(Optional.of(empEvan));

        assertThatThrownBy(() -> service.approveLeaveRequest(empBob, 105L, null))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.FORBIDDEN_NOT_DIRECT_MANAGER);
    }

    @Test
    void rejectsNonPendingRequest() {
        LeaveRequest approvedReq = new LeaveRequest(
                107L, "emp-bob", LeaveType.ANNUAL,
                LocalDate.of(2026, 11, 18), LocalDate.of(2026, 11, 19),
                new BigDecimal("2.00"), DurationUnit.DAYS, LeaveStatus.APPROVED,
                Instant.parse("2026-11-01T10:00:00Z"), "Done", "mgr-alice",
                Instant.parse("2026-11-10T14:30:00Z"));
        when(leaveRequestRepository.findByIdForUpdate(107L)).thenReturn(Optional.of(approvedReq));
        when(employeeRepository.findById("emp-bob")).thenReturn(Optional.of(empBob));

        assertThatThrownBy(() -> service.approveLeaveRequest(mgrAlice, 107L, null))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.REQUEST_NOT_PENDING);

        verifyNoInteractions(leaveBalanceRepository);
    }

    @Test
    void rejectsUnknownRequest() {
        when(leaveRequestRepository.findByIdForUpdate(999L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.approveLeaveRequest(mgrDavid, 999L, null))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.LEAVE_REQUEST_NOT_FOUND);
    }

    @Test
    void failsFastOnInvalidCommentBeforeLockingDatabase() {
        assertThatThrownBy(() -> service.approveLeaveRequest(mgrAlice, 101L, "<script>alert(1)</script>"))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.COMMENT_NOT_PLAIN_TEXT);

        verifyNoInteractions(leaveRequestRepository, leaveBalanceRepository, employeeRepository);
    }

    private LeaveRequest pendingRequest(
            long id, String empId, LeaveType type, String duration, DurationUnit unit) {
        return new LeaveRequest(
                id, empId, type,
                LocalDate.of(2026, 12, 21), LocalDate.of(2026, 12, 23),
                new BigDecimal(duration), unit, LeaveStatus.PENDING,
                Instant.parse("2026-12-10T09:00:00Z"), null, null, null);
    }

    private LeaveBalance balance(String empId, LeaveType type, String remaining, DurationUnit unit) {
        return new LeaveBalance(1L, empId, type, new BigDecimal(remaining), unit, FIXED_NOW);
    }
}
