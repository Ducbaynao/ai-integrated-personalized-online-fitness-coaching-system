package com.fitnesscoaching.platform.modules.auth.adapter.out.email;

import com.fitnesscoaching.platform.modules.auth.application.port.out.VerificationEmailPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.MimeMessageHelper;
import jakarta.mail.MessagingException;
import java.io.UnsupportedEncodingException;
import org.springframework.mail.javamail.JavaMailSender;

/** SMTP transport shared by explicit real SMTP and development Mailpit configuration. */
public class SmtpVerificationEmailSender implements VerificationEmailPort {

    private static final Logger log = LoggerFactory.getLogger(SmtpVerificationEmailSender.class);

    private final JavaMailSender mailSender;
    private final String from;

    public SmtpVerificationEmailSender(JavaMailSender mailSender, String from) {
        this.mailSender = mailSender;
        this.from = from;
    }

    @Override
    public void sendVerificationEmail(String recipientEmail, String rawVerificationToken) {
        sendCode(recipientEmail, rawVerificationToken, false);
    }

    @Override
    public void sendPasswordResetEmail(String recipientEmail, String otp) {
        sendCode(recipientEmail, otp, true);
    }

    private void sendCode(String recipientEmail, String otp, boolean reset) {
        String title = reset ? "Đặt lại mật khẩu" : "Xác minh email";
        String intro = reset ? "Bạn đã yêu cầu đặt lại mật khẩu GymStar." : "Chào mừng bạn đến với GymStar!";
        String action = reset ? "đặt mật khẩu mới" : "kích hoạt tài khoản";
        String footer = reset ? "Nếu bạn không yêu cầu đổi mật khẩu, hãy bỏ qua email này. Mật khẩu hiện tại vẫn được giữ nguyên."
                : "Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này.";
        try {
            var message = mailSender.createMimeMessage();
            var helper = new MimeMessageHelper(message, true, "UTF-8");
            helper.setFrom(from, "GymStar • AI Fitness Coaching");
            helper.setTo(recipientEmail);
            helper.setSubject(reset ? "Mã đặt lại mật khẩu | GymStar" : "Mã xác minh email của bạn | GymStar");
            String plain = """
                    %s
                    Nhập mã %s trong ứng dụng để %s.
                    Mã có hiệu lực trong 5 phút và chỉ dùng một lần.
                    Không chia sẻ mã này với bất kỳ ai. %s
                    """.formatted(intro, otp, action, footer);
            String html = """
                    <!doctype html>
                    <html lang="vi"><body style="margin:0;background:#f2f5f4;font-family:Arial,sans-serif;color:#101820">
                    <div style="display:none;max-height:0;overflow:hidden">{{title}} · Mã có hiệu lực trong 5 phút.</div>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#fff;border-radius:20px">
                    <tr><td align="center" style="background:#101820;border-radius:20px 20px 0 0;padding:26px;color:#fff;border-bottom:4px solid #bef264">
                    <b style="font-size:30px;font-style:italic">Gym<span style="color:#bef264">Star</span></b>
                    <div style="font-size:11px;letter-spacing:2px;margin-top:6px">AI FITNESS COACHING</div></td></tr>
                    <tr><td align="center" style="padding:30px 24px">
                    <h1 style="font-size:26px;margin:0 0 12px">{{title}}</h1>
                    <p style="font-size:16px;line-height:24px;color:#475569;margin:0 0 24px">{{intro}}<br>Nhập mã dưới đây trong ứng dụng để {{action}}.</p>
                    <div style="background:#f0fdf4;border:1px solid #bbefcc;border-radius:14px;padding:22px 0;color:#166534">
                    <b style="font-size:12px;letter-spacing:2px">MÃ XÁC MINH</b>
                    <div dir="ltr" style="font:bold 36px/52px monospace;letter-spacing:6px;padding-left:6px">{{otp}}</div>
                    <span style="font-size:15px">Có hiệu lực trong <b>5 phút</b></span></div>
                    <p style="font-size:14px;line-height:22px;margin:24px 0 0">Mã chỉ dùng một lần. <b>Không chia sẻ mã với bất kỳ ai.</b></p>
                    </td></tr><tr><td align="center" style="padding:20px;border-top:1px solid #e2e8f0;font-size:13px;line-height:21px;color:#526174">
                    {{footer}}<br>GymStar · AI Fitness Coaching</td></tr>
                    </table></td></tr></table></body></html>
                    """.replace("{{otp}}", otp).replace("{{title}}", title)
                    .replace("{{intro}}", intro).replace("{{action}}", action).replace("{{footer}}", footer);
            helper.setText(plain, html);
            mailSender.send(message);
        } catch (MailException | MessagingException | UnsupportedEncodingException exception) {
            // Provider exceptions can retain the entire failed message, including its token.
            // The application service logs this exception after commit: expose only a safe summary.
            throw new MailSendException("Verification SMTP delivery failed; check SMTP availability, TLS and credentials.");
        }
        log.info("Verification email accepted by SMTP for recipient: {}", maskEmail(recipientEmail));
    }

    private String maskEmail(String email) {
        if (email == null || !email.contains("@")) {
            return "***";
        }
        int atIndex = email.indexOf('@');
        String name = email.substring(0, atIndex);
        String domain = email.substring(atIndex);
        if (name.length() <= 2) {
            return name.charAt(0) + "***" + domain;
        }
        return name.charAt(0) + "***" + name.charAt(name.length() - 1) + domain;
    }
}
