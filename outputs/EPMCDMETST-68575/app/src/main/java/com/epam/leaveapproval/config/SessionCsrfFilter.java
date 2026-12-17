package com.epam.leaveapproval.config;

import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.web.dto.ApiErrorDto;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.Collections;
import java.util.Set;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class SessionCsrfFilter extends OncePerRequestFilter {

    public static final String CSRF_TOKEN_ATTR = "CSRF_TOKEN";
    public static final String CSRF_HEADER_NAME = "X-CSRF-Token";

    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final ObjectMapper objectMapper;
    private final Clock clock;

    public SessionCsrfFilter(ObjectMapper objectMapper, Clock clock) {
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    public static String getOrCreateToken(HttpSession session) {
        Object existing = session.getAttribute(CSRF_TOKEN_ATTR);
        if (existing instanceof String token && !token.isBlank()) {
            return token;
        }
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        session.setAttribute(CSRF_TOKEN_ATTR, token);
        return token;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        String path = request.getRequestURI();
        String method = request.getMethod();

        if (path != null && path.startsWith("/api/") && MUTATING_METHODS.contains(method)) {
            HttpSession session = request.getSession(false);
            String expected = session == null ? null : (String) session.getAttribute(CSRF_TOKEN_ATTR);
            String provided = request.getHeader(CSRF_HEADER_NAME);

            if (!isTokenValid(expected, provided)) {
                response.setStatus(ErrorCode.CSRF_TOKEN_INVALID.getHttpStatus().value());
                response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                response.setCharacterEncoding(StandardCharsets.UTF_8.name());
                ApiErrorDto error = new ApiErrorDto(
                        ErrorCode.CSRF_TOKEN_INVALID.name(),
                        "Missing or invalid CSRF token.",
                        clock.instant(),
                        Collections.emptyMap());
                objectMapper.writeValue(response.getWriter(), error);
                return;
            }
        }

        filterChain.doFilter(request, response);
    }

    private boolean isTokenValid(String expected, String provided) {
        if (expected == null || expected.isBlank() || provided == null || provided.isBlank()) {
            return false;
        }
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8));
    }
}
