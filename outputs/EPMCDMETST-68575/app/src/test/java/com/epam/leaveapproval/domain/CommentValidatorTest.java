package com.epam.leaveapproval.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.epam.leaveapproval.exception.ErrorCode;
import com.epam.leaveapproval.exception.LeaveApprovalException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class CommentValidatorTest {

    private CommentValidator validator;

    @BeforeEach
    void setUp() {
        validator = new CommentValidator();
    }

    @Test
    void returnsNullForNullEmptyOrWhitespaceOnly() {
        assertThat(validator.normalizeAndValidate(null)).isNull();
        assertThat(validator.normalizeAndValidate("")).isNull();
        assertThat(validator.normalizeAndValidate("   \t\r\n   ")).isNull();
    }

    @Test
    void trimsWhitespaceAndNormalizesLineEndings() {
        String input = "  Approved.\r\nEnjoy your trip!\rSee you Monday.  ";
        assertThat(validator.normalizeAndValidate(input))
                .isEqualTo("Approved.\nEnjoy your trip!\nSee you Monday.");
    }

    @Test
    void acceptsExactly500CharactersIncludingNormalizedCrlf() {
        String exact500 = "a".repeat(500);
        assertThat(validator.normalizeAndValidate(exact500)).hasSize(500);

        // 498 'a' + "\r\n" + "b" = 501 raw chars, but 500 after CRLF -> LF normalization
        String crlf500 = "a".repeat(498) + "\r\nb";
        assertThat(validator.normalizeAndValidate(crlf500)).hasSize(500);
    }

    @Test
    void rejects501CharactersWithCommentTooLong() {
        String over500 = "a".repeat(501);
        assertThatThrownBy(() -> validator.normalizeAndValidate(over500))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.COMMENT_TOO_LONG);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "Approved (< 3 days)",
            "a<b and c>d",
            "a < b and c > d",
            "1<2 && 3>2",
            "x<y",
            "Line 1\n\tIndented line 2",
            "Budget > $500 & team coverage OK"
    })
    void acceptsLegitimatePlainTextWithMathAndSymbols(String validComment) {
        assertThat(validator.normalizeAndValidate(validComment)).isEqualTo(validComment.trim());
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "<script>alert(1)</script>",
            "<b>ok</b>",
            "<img onerror=1>",
            "<script src=\"x\"",
            "<!-- hidden comment -->",
            "<!DOCTYPE html>",
            "<?xml version=\"1.0\"?>",
            "<a href='https://evil.example'>click</a>",
            "Hello <br/> world"
    })
    void rejectsHtmlAndXmlMarkup(String markup) {
        assertThatThrownBy(() -> validator.normalizeAndValidate(markup))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.COMMENT_NOT_PLAIN_TEXT);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "Bad\u0000null",
            "Bell\u0007char",
            "Escape\u001Bseq",
            "Delete\u007Fchar"
    })
    void rejectsControlCharacters(String withControlChar) {
        assertThatThrownBy(() -> validator.normalizeAndValidate(withControlChar))
                .isInstanceOf(LeaveApprovalException.class)
                .extracting(e -> ((LeaveApprovalException) e).getErrorCode())
                .isEqualTo(ErrorCode.COMMENT_NOT_PLAIN_TEXT);
    }
}
