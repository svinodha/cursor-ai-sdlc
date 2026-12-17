package com.epam.leaveapproval.repository;

import com.epam.leaveapproval.domain.DurationUnit;
import com.epam.leaveapproval.domain.LeaveRequest;
import com.epam.leaveapproval.domain.LeaveStatus;
import com.epam.leaveapproval.domain.LeaveType;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class LeaveRequestRepository {

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public LeaveRequestRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public List<PendingLeaveRequestRow> findPendingForManager(String managerId) {
        String sql = """
                SELECT lr.id,
                       lr.employee_id,
                       e.display_name AS employee_name,
                       lr.leave_type,
                       lr.start_date,
                       lr.end_date,
                       lr.duration,
                       lr.duration_unit,
                       lr.status,
                       lr.submitted_at,
                       lb.remaining_balance AS current_balance
                FROM leave_requests lr
                INNER JOIN employees e
                    ON e.id = lr.employee_id
                LEFT JOIN leave_balances lb
                    ON lb.employee_id = lr.employee_id
                   AND lb.leave_type = lr.leave_type
                WHERE e.manager_id = :managerId
                  AND lr.employee_id <> :managerId
                  AND lr.status = 'PENDING'
                ORDER BY lr.submitted_at ASC, lr.id ASC
                """;
        return jdbcTemplate.query(sql, Map.of("managerId", managerId), (rs, rowNum) -> mapPendingRow(rs));
    }

    public List<LeaveHistoryRow> findHistoryForEmployee(String employeeId) {
        String sql = """
                SELECT lr.id,
                       lr.leave_type,
                       lr.start_date,
                       lr.end_date,
                       lr.duration,
                       lr.duration_unit,
                       lr.status,
                       lr.submitted_at,
                       lr.manager_comment,
                       lr.approved_by,
                       approver.display_name AS approved_by_name,
                       lr.approved_at
                FROM leave_requests lr
                LEFT JOIN employees approver
                    ON approver.id = lr.approved_by
                WHERE lr.employee_id = :employeeId
                ORDER BY lr.submitted_at DESC, lr.id DESC
                """;
        return jdbcTemplate.query(sql, Map.of("employeeId", employeeId), (rs, rowNum) -> mapHistoryRow(rs));
    }

    public Optional<LeaveRequest> findByIdForUpdate(long id) {
        String sql = """
                SELECT id, employee_id, leave_type, start_date, end_date, duration, duration_unit,
                       status, submitted_at, manager_comment, approved_by, approved_at
                FROM leave_requests
                WHERE id = :id
                FOR UPDATE
                """;
        List<LeaveRequest> results = jdbcTemplate.query(sql, Map.of("id", id), (rs, rowNum) -> mapLeaveRequest(rs));
        return results.stream().findFirst();
    }

    public int approveIfPending(long id, String comment, String approvedBy, Instant approvedAt) {
        String sql = """
                UPDATE leave_requests
                SET status = 'APPROVED',
                    manager_comment = :comment,
                    approved_by = :approvedBy,
                    approved_at = :approvedAt
                WHERE id = :id
                  AND status = 'PENDING'
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("comment", comment, Types.VARCHAR)
                .addValue("approvedBy", approvedBy)
                .addValue("approvedAt", OffsetDateTime.ofInstant(approvedAt, ZoneOffset.UTC));
        return jdbcTemplate.update(sql, params);
    }

    private PendingLeaveRequestRow mapPendingRow(ResultSet rs) throws SQLException {
        OffsetDateTime submittedAt = rs.getObject("submitted_at", OffsetDateTime.class);
        return new PendingLeaveRequestRow(
                rs.getLong("id"),
                rs.getString("employee_id"),
                rs.getString("employee_name"),
                LeaveType.valueOf(rs.getString("leave_type")),
                rs.getObject("start_date", LocalDate.class),
                rs.getObject("end_date", LocalDate.class),
                rs.getBigDecimal("duration"),
                DurationUnit.valueOf(rs.getString("duration_unit")),
                LeaveStatus.valueOf(rs.getString("status")),
                submittedAt == null ? null : submittedAt.toInstant(),
                rs.getBigDecimal("current_balance")
        );
    }

    private LeaveHistoryRow mapHistoryRow(ResultSet rs) throws SQLException {
        OffsetDateTime submittedAt = rs.getObject("submitted_at", OffsetDateTime.class);
        OffsetDateTime approvedAt = rs.getObject("approved_at", OffsetDateTime.class);
        return new LeaveHistoryRow(
                rs.getLong("id"),
                LeaveType.valueOf(rs.getString("leave_type")),
                rs.getObject("start_date", LocalDate.class),
                rs.getObject("end_date", LocalDate.class),
                rs.getBigDecimal("duration"),
                DurationUnit.valueOf(rs.getString("duration_unit")),
                LeaveStatus.valueOf(rs.getString("status")),
                submittedAt == null ? null : submittedAt.toInstant(),
                rs.getString("manager_comment"),
                rs.getString("approved_by"),
                rs.getString("approved_by_name"),
                approvedAt == null ? null : approvedAt.toInstant()
        );
    }

    private LeaveRequest mapLeaveRequest(ResultSet rs) throws SQLException {
        OffsetDateTime submittedAt = rs.getObject("submitted_at", OffsetDateTime.class);
        OffsetDateTime approvedAt = rs.getObject("approved_at", OffsetDateTime.class);
        return new LeaveRequest(
                rs.getLong("id"),
                rs.getString("employee_id"),
                LeaveType.valueOf(rs.getString("leave_type")),
                rs.getObject("start_date", LocalDate.class),
                rs.getObject("end_date", LocalDate.class),
                rs.getBigDecimal("duration"),
                DurationUnit.valueOf(rs.getString("duration_unit")),
                LeaveStatus.valueOf(rs.getString("status")),
                submittedAt == null ? null : submittedAt.toInstant(),
                rs.getString("manager_comment"),
                rs.getString("approved_by"),
                approvedAt == null ? null : approvedAt.toInstant()
        );
    }

    public record PendingLeaveRequestRow(
            long id,
            String employeeId,
            String employeeName,
            LeaveType leaveType,
            LocalDate startDate,
            LocalDate endDate,
            BigDecimal duration,
            DurationUnit durationUnit,
            LeaveStatus status,
            Instant submittedAt,
            BigDecimal currentBalance
    ) {
    }

    public record LeaveHistoryRow(
            long id,
            LeaveType leaveType,
            LocalDate startDate,
            LocalDate endDate,
            BigDecimal duration,
            DurationUnit durationUnit,
            LeaveStatus status,
            Instant submittedAt,
            String managerComment,
            String approvedBy,
            String approvedByName,
            Instant approvedAt
    ) {
    }
}
