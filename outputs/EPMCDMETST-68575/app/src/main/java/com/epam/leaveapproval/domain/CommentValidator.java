package com.epam.leaveapproval.domain;

import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

@Component
public class CommentValidator {

    public static final int MAX_LENGTH = 500;

    private static final Pattern CONTROL_CHARS_PATTERN =
            Pattern.compile("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]");

    private static final Pattern HTML_CONSTRUCT_PATTERN =
            Pattern.compile("<!--|<!|<\\?");

    private static final Pattern SIMPLE_TAG_PATTERN =
            Pattern.compile("</?[a-zA-Z][a-zA-Z0-9-]*\\s*/?>");

    private static final Pattern ATTR_TAG_PATTERN =
            Pattern.compile(
                    "<[a-zA-Z][a-zA-Z0-9-]*"
                            + "(?:\\s+[a-zA-Z_:][a-zA-Z0-9_.:-]*(?:\\s*=\\s*(?:\"[^\"]*\"?|'[^']*'?|[^\\s\"'=<>`]+))?)*"
                            + "\\s+[a-zA-Z_:][a-zA-Z0-9_.:-]*\\s*=\\s*(?:\"[^\"]*\"?|'[^']*'?|[^\\s\"'=<>`]+)"
                            + "(?:\\s+[a-zA-Z_:][a-zA-Z0-9_.:-]*(?:\\s*=\\s*(?:\"[^\"]*\"?|'[^']*'?|[^\\s\"'=<>`]+))?)*"
                            + "\\s*/?>?");

    public String normalizeAndValidate(String rawComment) {
        if (rawComment == null) {
            return null;
        }

        String normalized = rawComment
                .replace("\r\n", "\n")
                .replace("\r", "\n")
                .trim();

        if (normalized.isEmpty()) {
            return null;
        }

        if (CONTROL_CHARS_PATTERN.matcher(normalized).find()) {
            throw new LeaveApprovalException(
                    ErrorCode.COMMENT_NOT_PLAIN_TEXT,
                    "Comment must contain plain text only (control characters are not allowed).");
        }

        if (containsHtmlMarkup(normalized)) {
            throw new LeaveApprovalException(
                    ErrorCode.COMMENT_NOT_PLAIN_TEXT,
                    "Comment must be plain text only and cannot contain HTML or XML markup.");
        }

        if (normalized.length() > MAX_LENGTH) {
            throw new LeaveApprovalException(
                    ErrorCode.COMMENT_TOO_LONG,
                    "Comment cannot exceed " + MAX_LENGTH + " characters.",
                    Map.of("maxLength", MAX_LENGTH, "actualLength", normalized.length()));
        }

        return normalized;
    }

    private boolean containsHtmlMarkup(String text) {
        return HTML_CONSTRUCT_PATTERN.matcher(text).find()
                || SIMPLE_TAG_PATTERN.matcher(text).find()
                || ATTR_TAG_PATTERN.matcher(text).find();
    }
}
