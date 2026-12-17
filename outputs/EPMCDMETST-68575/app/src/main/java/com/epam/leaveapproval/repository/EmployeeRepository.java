package com.epam.leaveapproval.repository;

import com.epam.leaveapproval.domain.Employee;
import com.epam.leaveapproval.domain.EmployeeRole;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class EmployeeRepository {

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public EmployeeRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public List<Employee> findAllOrdered() {
        String sql = """
                SELECT id, display_name, email, role, manager_id
                FROM employees
                ORDER BY CASE WHEN role = 'MANAGER' THEN 0 ELSE 1 END, display_name ASC
                """;
        return jdbcTemplate.query(sql, (rs, rowNum) -> mapEmployee(rs));
    }

    public Optional<Employee> findById(String id) {
        String sql = """
                SELECT id, display_name, email, role, manager_id
                FROM employees
                WHERE id = :id
                """;
        List<Employee> results = jdbcTemplate.query(sql, Map.of("id", id), (rs, rowNum) -> mapEmployee(rs));
        return results.stream().findFirst();
    }

    public boolean hasDirectReports(String managerId) {
        String sql = """
                SELECT COUNT(*)
                FROM employees
                WHERE manager_id = :managerId
                """;
        Integer count = jdbcTemplate.queryForObject(sql, Map.of("managerId", managerId), Integer.class);
        return count != null && count > 0;
    }

    private Employee mapEmployee(ResultSet rs) throws SQLException {
        return new Employee(
                rs.getString("id"),
                rs.getString("display_name"),
                rs.getString("email"),
                EmployeeRole.valueOf(rs.getString("role")),
                rs.getString("manager_id")
        );
    }
}
