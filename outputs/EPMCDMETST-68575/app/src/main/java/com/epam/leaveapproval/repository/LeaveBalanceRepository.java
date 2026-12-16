package com.epam.leaveapproval.repository;

import com.epam.leaveapproval.domain.DurationUnit;
import com.epam.leaveapproval.domain.LeaveBalance;
import com.epam.leaveapproval.domain.LeaveType;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class LeaveBalanceRepository {

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public LeaveBalanceRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public List<LeaveBalance> findByEmployeeId(String employeeId) {
        String sql = """
                SELECT id, employee_id, leave_type, remaining_balance, unit, updated_at
                FROM leave_balances
                WHERE employee_id = :employeeId
                ORDER BY leave_type ASC
                """;
        return jdbcTemplate.query(sql, Map.of("employeeId", employeeId), (rs, rowNum) -> mapBalance(rs));
    }

    public Optional<LeaveBalance> findForUpdate(String employeeId, LeaveType leaveType) {
        String sql = """
                SELECT id, employee_id, leave_type, remaining_balance, unit, updated_at
                FROM leave_balances
                WHERE employee_id = :employeeId
                  AND leave_type = :leaveType
                FOR UPDATE
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("employeeId", employeeId)
                .addValue("leaveType", leaveType.name());
        List<LeaveBalance> results = jdbcTemplate.query(sql, params, (rs, rowNum) -> mapBalance(rs));
        return results.stream().findFirst();
    }

    public int deductBalance(String employeeId, LeaveType leaveType, BigDecimal duration, Instant updatedAt) {
        String sql = """
                UPDATE leave_balances
                SET remaining_balance = remaining_balance - :duration,
                    updated_at = :updatedAt
                WHERE employee_id = :employeeId
                  AND leave_type = :leaveType
                  AND remaining_balance >= :duration
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("duration", duration)
                .addValue("updatedAt", OffsetDateTime.ofInstant(updatedAt, ZoneOffset.UTC))
                .addValue("employeeId", employeeId)
                .addValue("leaveType", leaveType.name());
        return jdbcTemplate.update(sql, params);
    }

    private LeaveBalance mapBalance(ResultSet rs) throws SQLException {
        OffsetDateTime updatedAt = rs.getObject("updated_at", OffsetDateTime.class);
        return new LeaveBalance(
                rs.getLong("id"),
                rs.getString("employee_id"),
                LeaveType.valueOf(rs.getString("leave_type")),
                rs.getBigDecimal("remaining_balance"),
                DurationUnit.valueOf(rs.getString("unit")),
                updatedAt == null ? null : updatedAt.toInstant()
        );
    }
}
