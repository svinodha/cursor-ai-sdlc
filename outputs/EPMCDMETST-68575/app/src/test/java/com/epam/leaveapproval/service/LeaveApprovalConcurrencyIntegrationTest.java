package com.epam.leaveapproval.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

import com.epam.leaveapproval.config.SeedDataInitializer;
import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.domain.LeaveType;
import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import com.epam.leaveapproval.repository.EmployeeRepository;
import com.epam.leaveapproval.repository.LeaveBalanceRepository;
import com.epam.leaveapproval.web.dto.ApprovalResponseDto;
import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

@SpringBootTest
@ActiveProfiles("test")
class LeaveApprovalConcurrencyIntegrationTest {

    @Autowired
    private LeaveApprovalService leaveApprovalService;

    @Autowired
    private EmployeeRepository employeeRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private SeedDataInitializer seedDataInitializer;

    @MockitoSpyBean
    private LeaveBalanceRepository leaveBalanceRepository;

    private Employee mgrAlice;

    @BeforeEach
    void setUp() {
        reset(leaveBalanceRepository);
        jdbcTemplate.execute("DELETE FROM leave_requests");
        jdbcTemplate.execute("DELETE FROM leave_balances");
        jdbcTemplate.execute("DELETE FROM employees");
        seedDataInitializer.seedIfEmpty();
        mgrAlice = employeeRepository.findById("mgr-alice").orElseThrow();
    }

    @AfterEach
    void tearDown() {
        reset(leaveBalanceRepository);
    }

    @Test
    void concurrentApprovalsOnSameRequestOnlyApproveOnceAndDeductOnce() throws Exception {
        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);

        List<Future<Object>> futures = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            final String comment = "Concurrent approval #" + i;
            futures.add(executor.submit(() -> {
                ready.countDown();
                start.await();
                try {
                    return leaveApprovalService.approveLeaveRequest(mgrAlice, 101L, comment);
                } catch (LeaveApprovalException ex) {
                    return ex;
                }
            }));
        }

        ready.await();
        start.countDown();

        List<ApprovalResponseDto> successes = new ArrayList<>();
        List<LeaveApprovalException> failures = new ArrayList<>();
        for (Future<Object> future : futures) {
            Object result = future.get();
            if (result instanceof ApprovalResponseDto dto) {
                successes.add(dto);
            } else if (result instanceof LeaveApprovalException ex) {
                failures.add(ex);
            }
        }
        executor.shutdown();

        assertThat(successes).hasSize(1);
        assertThat(failures).hasSize(1);
        assertThat(failures.get(0).getErrorCode()).isEqualTo(ErrorCode.REQUEST_NOT_PENDING);

        BigDecimal remaining = jdbcTemplate.queryForObject(
                "SELECT remaining_balance FROM leave_balances WHERE employee_id = 'emp-bob' AND leave_type = 'ANNUAL'",
                BigDecimal.class);
        assertThat(remaining).isEqualByComparingTo("9.00");

        String status = jdbcTemplate.queryForObject(
                "SELECT status FROM leave_requests WHERE id = 101",
                String.class);
        assertThat(status).isEqualTo("APPROVED");
    }

    @Test
    void concurrentApprovalsExceedingBalanceAllowOnlyOneAndNeverGoNegative() throws Exception {
        // Insert a new pending ANNUAL request for emp-bob without explicit ID (also verifies sequence RESTART WITH 109)
        jdbcTemplate.update("""
                INSERT INTO leave_requests
                    (employee_id, leave_type, start_date, end_date, duration, duration_unit, status, submitted_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                "emp-bob", "ANNUAL",
                Date.valueOf(LocalDate.of(2027, 2, 1)), Date.valueOf(LocalDate.of(2027, 2, 12)),
                new BigDecimal("10.00"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-15T09:00:00Z"));

        Long secondRequestId = jdbcTemplate.queryForObject(
                "SELECT MAX(id) FROM leave_requests", Long.class);
        assertThat(secondRequestId).isNotNull().isGreaterThanOrEqualTo(109L);

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);

        long[] requestIds = {101L, secondRequestId};
        List<Future<Object>> futures = new ArrayList<>();
        for (long reqId : requestIds) {
            futures.add(executor.submit(() -> {
                ready.countDown();
                start.await();
                try {
                    return leaveApprovalService.approveLeaveRequest(mgrAlice, reqId, "Approved");
                } catch (LeaveApprovalException ex) {
                    return ex;
                }
            }));
        }

        ready.await();
        start.countDown();

        List<ApprovalResponseDto> successes = new ArrayList<>();
        List<LeaveApprovalException> failures = new ArrayList<>();
        for (Future<Object> future : futures) {
            Object result = future.get();
            if (result instanceof ApprovalResponseDto dto) {
                successes.add(dto);
            } else if (result instanceof LeaveApprovalException ex) {
                failures.add(ex);
            }
        }
        executor.shutdown();

        assertThat(successes).hasSize(1);
        assertThat(failures).hasSize(1);
        assertThat(failures.get(0).getErrorCode()).isEqualTo(ErrorCode.INSUFFICIENT_BALANCE);

        BigDecimal remaining = jdbcTemplate.queryForObject(
                "SELECT remaining_balance FROM leave_balances WHERE employee_id = 'emp-bob' AND leave_type = 'ANNUAL'",
                BigDecimal.class);
        BigDecimal expectedRemaining = new BigDecimal("12.00")
                .subtract(successes.get(0).request().duration());
        assertThat(remaining).isEqualByComparingTo(expectedRemaining);
        assertThat(remaining).isGreaterThanOrEqualTo(BigDecimal.ZERO);
    }

    @Test
    void rollsBackRequestStatusWhenBalanceDeductionFails() {
        doThrow(new DataAccessResourceFailureException("Simulated DB failure during deduction"))
                .when(leaveBalanceRepository)
                .deductBalance(eq("emp-bob"), eq(LeaveType.ANNUAL), any(BigDecimal.class), any());

        assertThatThrownBy(() -> leaveApprovalService.approveLeaveRequest(mgrAlice, 101L, "Should roll back"))
                .isInstanceOf(DataAccessResourceFailureException.class);

        String status = jdbcTemplate.queryForObject(
                "SELECT status FROM leave_requests WHERE id = 101", String.class);
        String comment = jdbcTemplate.queryForObject(
                "SELECT manager_comment FROM leave_requests WHERE id = 101", String.class);
        String approvedBy = jdbcTemplate.queryForObject(
                "SELECT approved_by FROM leave_requests WHERE id = 101", String.class);
        BigDecimal remaining = jdbcTemplate.queryForObject(
                "SELECT remaining_balance FROM leave_balances WHERE employee_id = 'emp-bob' AND leave_type = 'ANNUAL'",
                BigDecimal.class);

        assertThat(status).isEqualTo("PENDING");
        assertThat(comment).isNull();
        assertThat(approvedBy).isNull();
        assertThat(remaining).isEqualByComparingTo("12.00");
    }
}
