package com.epam.leaveapproval.web;

import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.epam.leaveapproval.config.SeedDataInitializer;
import com.epam.leaveapproval.config.SessionActorContextResolver;
import com.epam.leaveapproval.config.SessionCsrfFilter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class LeaveApprovalApiIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private SeedDataInitializer seedDataInitializer;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("DELETE FROM leave_requests");
        jdbcTemplate.execute("DELETE FROM leave_balances");
        jdbcTemplate.execute("DELETE FROM employees");
        seedDataInitializer.seedIfEmpty();
    }

    @Test
    void freshSessionInitializesToMgrAliceWithout401RaceAndSetsSecurityHeaders() throws Exception {
        mockMvc.perform(get("/api/session"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("X-Frame-Options", "DENY"))
                .andExpect(header().string("Content-Security-Policy", containsString("default-src 'self'")))
                .andExpect(jsonPath("$.currentUser.id").value("mgr-alice"))
                .andExpect(jsonPath("$.hasDirectReports").value(true))
                .andExpect(jsonPath("$.csrfToken", notNullValue()));

        // Direct hit to pending-requests on a brand new session also initializes to mgr-alice (Major #1)
        mockMvc.perform(get("/api/manager/pending-requests"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.managerId").value("mgr-alice"))
                .andExpect(jsonPath("$.requests", hasSize(4)))
                .andExpect(jsonPath("$.requests[*].id", containsInAnyOrder(101, 102, 103, 104)));
    }

    @Test
    void pendingRequestsUsesLeftJoinForMissingBalanceAndBlocksApprovalWith422() throws Exception {
        jdbcTemplate.update("""
                INSERT INTO leave_requests
                    (employee_id, leave_type, start_date, end_date, duration, duration_unit, status, submitted_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                "emp-bob", "PERSONAL",
                Date.valueOf(LocalDate.of(2027, 3, 10)), Date.valueOf(LocalDate.of(2027, 3, 10)),
                new BigDecimal("1.00"), "DAYS", "PENDING",
                OffsetDateTime.parse("2026-12-15T12:00:00Z"));
        Long newId = jdbcTemplate.queryForObject("SELECT MAX(id) FROM leave_requests", Long.class);

        SessionContext ctx = initSession();

        // Request with no balance row is still visible with currentBalance == null (Major #4)
        mockMvc.perform(get("/api/manager/pending-requests").session(ctx.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requests[?(@.id == " + newId + ")].leaveType", hasItem("PERSONAL")))
                .andExpect(jsonPath("$.requests[?(@.id == " + newId + ")].currentBalance", hasItem(nullValue())));

        // Attempting approval triggers 422 INSUFFICIENT_BALANCE
        mockMvc.perform(post("/api/manager/leave-requests/{id}/approve", newId)
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("INSUFFICIENT_BALANCE"));
    }

    @Test
    void endToEndApprovalRemovesFromPendingAndAppearsInEmployeeLeaveHistory() throws Exception {
        SessionContext ctx = initSession();

        // Approve #101 with comment
        mockMvc.perform(post("/api/manager/leave-requests/101/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"Approved (< 3 days) - enjoy!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message", containsString("#101")))
                .andExpect(jsonPath("$.request.status").value("APPROVED"))
                .andExpect(jsonPath("$.request.managerComment").value("Approved (< 3 days) - enjoy!"))
                .andExpect(jsonPath("$.request.approvedBy").value("mgr-alice"))
                .andExpect(jsonPath("$.request.approvedByName").value("Alice Morgan"))
                .andExpect(jsonPath("$.request.approvedAt", notNullValue()))
                .andExpect(jsonPath("$.updatedBalance.remainingBalance").value(9.0));

        // Removed from pending list (AC-8)
        mockMvc.perform(get("/api/manager/pending-requests").session(ctx.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requests[*].id", not(hasItem(101))));

        // Switch user to emp-bob and verify leave history (AC-6, AC-9, AC-10)
        mockMvc.perform(post("/api/session/switch-user")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"emp-bob\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentUser.id").value("emp-bob"))
                .andExpect(jsonPath("$.hasDirectReports").value(false));

        mockMvc.perform(get("/api/employee/leave-history").session(ctx.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employeeId").value("emp-bob"))
                .andExpect(jsonPath("$.balances[?(@.leaveType == 'ANNUAL')].remainingBalance", hasItem(9.0)))
                .andExpect(jsonPath("$.history[?(@.id == 101)].status", hasItem("APPROVED")))
                .andExpect(jsonPath("$.history[?(@.id == 101)].managerComment", hasItem("Approved (< 3 days) - enjoy!")))
                .andExpect(jsonPath("$.history[?(@.id == 101)].approvedBy", hasItem("mgr-alice")))
                .andExpect(jsonPath("$.history[?(@.id == 101)].approvedByName", hasItem("Alice Morgan")))
                .andExpect(jsonPath("$.history[?(@.id == 108)].managerComment", hasItem(nullValue())));
    }

    @Test
    void emptyBodyApproveRequestSucceedsWithNullComment() throws Exception {
        SessionContext ctx = initSession();

        mockMvc.perform(post("/api/manager/leave-requests/102/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.request.status").value("APPROVED"))
                .andExpect(jsonPath("$.request.managerComment").value(nullValue()))
                .andExpect(jsonPath("$.updatedBalance.remainingBalance").value(3.5));
    }

    @Test
    void enforcesCsrfTokenOnMutatingEndpoints() throws Exception {
        SessionContext ctx = initSession();

        // Missing header
        mockMvc.perform(post("/api/manager/leave-requests/101/approve")
                        .session(ctx.session())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CSRF_TOKEN_INVALID"));

        // Invalid token
        mockMvc.perform(post("/api/manager/leave-requests/101/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, "wrong-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CSRF_TOKEN_INVALID"));
    }

    @Test
    void enforcesDirectReportAuthorizationAndBlocksSelfApproval() throws Exception {
        SessionContext ctx = initSession();

        // Self-approval (#106 belongs to mgr-alice)
        mockMvc.perform(post("/api/manager/leave-requests/106/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("SELF_APPROVAL_FORBIDDEN"));

        // Cross-team denial (#105 belongs to emp-evan, managed by mgr-david)
        mockMvc.perform(post("/api/manager/leave-requests/105/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN_NOT_DIRECT_MANAGER"));

        // Non-manager employee denied
        mockMvc.perform(post("/api/session/switch-user")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"emp-bob\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/manager/leave-requests/104/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN_NOT_DIRECT_MANAGER"));
    }

    @Test
    void returnsExpectedErrorCodesForValidationBalanceConflictNotFoundAndUnauthorized() throws Exception {
        SessionContext ctx = initSession();

        // 400 HTML comment
        mockMvc.perform(post("/api/manager/leave-requests/101/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"<script>alert(1)</script>\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMENT_NOT_PLAIN_TEXT"));

        // 400 >500 chars
        String tooLong = "{\"comment\":\"" + "x".repeat(501) + "\"}";
        mockMvc.perform(post("/api/manager/leave-requests/101/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(tooLong))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMENT_TOO_LONG"));

        // 422 Insufficient balance (#103: Clara needs 5.00, has 2.00)
        mockMvc.perform(post("/api/manager/leave-requests/103/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("INSUFFICIENT_BALANCE"));

        // 409 Non-pending (#107 already APPROVED)
        mockMvc.perform(post("/api/manager/leave-requests/107/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("REQUEST_NOT_PENDING"));

        // 404 Unknown request
        mockMvc.perform(post("/api/manager/leave-requests/9999/approve")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("LEAVE_REQUEST_NOT_FOUND"));

        // 404 Unknown user in switcher
        mockMvc.perform(post("/api/session/switch-user")
                        .session(ctx.session())
                        .header(SessionCsrfFilter.CSRF_HEADER_NAME, ctx.csrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"unknown-user\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("USER_NOT_FOUND"));

        // 401 Corrupted / deleted session actor
        MockHttpSession staleSession = new MockHttpSession();
        staleSession.setAttribute(SessionActorContextResolver.ACTIVE_USER_ID_ATTR, "deleted-user");
        mockMvc.perform(get("/api/manager/pending-requests").session(staleSession))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
    }

    private SessionContext initSession() throws Exception {
        MockHttpSession session = new MockHttpSession();
        MvcResult result = mockMvc.perform(get("/api/session").session(session))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(result.getResponse().getContentAsString());
        return new SessionContext(session, json.get("csrfToken").asText());
    }

    private record SessionContext(MockHttpSession session, String csrfToken) {
    }
}
