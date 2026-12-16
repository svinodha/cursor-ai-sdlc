package com.epam.leaveapproval.config;

import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class SeedDataInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SeedDataInitializer.class);

    private final JdbcTemplate jdbcTemplate;

    public SeedDataInitializer(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        seedIfEmpty();
    }

    @Transactional
    public void seedIfEmpty() {
        Integer existingEmployees = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM employees", Integer.class);
        if (existingEmployees != null && existingEmployees > 0) {
            log.info("Database already seeded with {} employees; skipping seed initialization.", existingEmployees);
            return;
        }

        log.info("Seeding initial employees, leave balances, and leave requests.");
        seedEmployees();
        seedLeaveBalances();
        seedLeaveRequests();
        jdbcTemplate.execute("ALTER TABLE leave_requests ALTER COLUMN id RESTART WITH 109");
    }

    private void seedEmployees() {
        String sql = "INSERT INTO employees (id, display_name, email, role, manager_id) VALUES (?, ?, ?, ?, ?)";
        jdbcTemplate.update(sql, "mgr-david", "David Patel", "david.patel@example.com", "MANAGER", null);
        jdbcTemplate.update(sql, "mgr-alice", "Alice Morgan", "alice.morgan@example.com", "MANAGER", "mgr-david");
        jdbcTemplate.update(sql, "emp-bob", "Bob Chen", "bob.chen@example.com", "EMPLOYEE", "mgr-alice");
        jdbcTemplate.update(sql, "emp-clara", "Clara Diaz", "clara.diaz@example.com", "EMPLOYEE", "mgr-alice");
        jdbcTemplate.update(sql, "emp-evan", "Evan Brooks", "evan.brooks@example.com", "EMPLOYEE", "mgr-david");
    }

    private void seedLeaveBalances() {
        String sql = """
                INSERT INTO leave_balances (employee_id, leave_type, remaining_balance, unit, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """;
        OffsetDateTime seedTime = OffsetDateTime.of(2026, 12, 1, 0, 0, 0, 0, ZoneOffset.UTC);
        jdbcTemplate.update(sql, "emp-bob", "ANNUAL", new BigDecimal("12.00"), "DAYS", seedTime);
        jdbcTemplate.update(sql, "emp-bob", "SICK", new BigDecimal("5.00"), "DAYS", seedTime);
        jdbcTemplate.update(sql, "emp-clara", "ANNUAL", new BigDecimal("2.00"), "DAYS", seedTime);
        jdbcTemplate.update(sql, "emp-clara", "SICK", new BigDecimal("4.00"), "DAYS", seedTime);
        jdbcTemplate.update(sql, "emp-evan", "ANNUAL", new BigDecimal("10.00"), "DAYS", seedTime);
        jdbcTemplate.update(sql, "mgr-alice", "ANNUAL", new BigDecimal("15.00"), "DAYS", seedTime);
    }

    private void seedLeaveRequests() {
        String sql = """
                INSERT INTO leave_requests
                    (id, employee_id, leave_type, start_date, end_date, duration, duration_unit, status,
                     submitted_at, manager_comment, approved_by, approved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """;

        jdbcTemplate.update(sql, 101L, "emp-bob", "ANNUAL",
                Date.valueOf(LocalDate.of(2026, 12, 21)), Date.valueOf(LocalDate.of(2026, 12, 23)),
                new BigDecimal("3.00"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-10T09:00:00Z"), null, null, null);

        jdbcTemplate.update(sql, 102L, "emp-bob", "SICK",
                Date.valueOf(LocalDate.of(2026, 12, 28)), Date.valueOf(LocalDate.of(2026, 12, 29)),
                new BigDecimal("1.50"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-11T10:30:00Z"), null, null, null);

        jdbcTemplate.update(sql, 103L, "emp-clara", "ANNUAL",
                Date.valueOf(LocalDate.of(2027, 1, 4)), Date.valueOf(LocalDate.of(2027, 1, 8)),
                new BigDecimal("5.00"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-12T11:15:00Z"), null, null, null);

        jdbcTemplate.update(sql, 104L, "emp-clara", "SICK",
                Date.valueOf(LocalDate.of(2026, 12, 22)), Date.valueOf(LocalDate.of(2026, 12, 25)),
                new BigDecimal("4.00"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-13T14:00:00Z"), null, null, null);

        jdbcTemplate.update(sql, 105L, "emp-evan", "ANNUAL",
                Date.valueOf(LocalDate.of(2026, 12, 29)), Date.valueOf(LocalDate.of(2026, 12, 30)),
                new BigDecimal("2.00"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-14T08:45:00Z"), null, null, null);

        jdbcTemplate.update(sql, 106L, "mgr-alice", "ANNUAL",
                Date.valueOf(LocalDate.of(2027, 1, 11)), Date.valueOf(LocalDate.of(2027, 1, 12)),
                new BigDecimal("2.00"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-14T16:00:00Z"), null, null, null);

        jdbcTemplate.update(sql, 107L, "emp-bob", "ANNUAL",
                Date.valueOf(LocalDate.of(2026, 11, 18)), Date.valueOf(LocalDate.of(2026, 11, 19)),
                new BigDecimal("2.00"), "DAYS", "APPROVED",
                OffsetDateTime.parse("2026-11-01T10:00:00Z"), "Enjoy your vacation!", "mgr-alice",
                OffsetDateTime.parse("2026-11-10T14:30:00Z"));

        jdbcTemplate.update(sql, 108L, "emp-bob", "SICK",
                Date.valueOf(LocalDate.of(2026, 10, 6)), Date.valueOf(LocalDate.of(2026, 10, 6)),
                new BigDecimal("1.00"), "DAYS", "APPROVED",
                OffsetDateTime.parse("2026-10-04T08:00:00Z"), null, "mgr-alice",
                OffsetDateTime.parse("2026-10-05T09:15:00Z"));
    }
}
