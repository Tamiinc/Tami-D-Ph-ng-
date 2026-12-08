import nodemailer from 'nodemailer';
import { logServerError, logServerEvent } from './firebaseServer.js';

export type AccountOtpPurpose =
  | 'deactivate'
  | 'delete_permanent'
  | 'reactivate'
  | 'recover_delete';

export interface EmailDeliveryMessage {
  to: string;
  purpose: AccountOtpPurpose;
  otpCode: string;
  accountName?: string;
  expiresInMinutes: number;
  scheduledDeletionDateText?: string;
}

export interface EmailTransportAdapter {
  sendOtpEmail: (msg: EmailDeliveryMessage) => Promise<{ provider: string; messageId?: string }>;
}

export class EmailDeliveryError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.code = code;
    this.status = status;
  }
}

export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const visibleLocal =
    local.length <= 2 ? `${local[0] || '*'}*` : `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}`;
  const domainParts = domain.split('.');
  const domainMain = domainParts[0] || '';
  const domainRest = domainParts.slice(1).join('.');
  const maskedDomainMain =
    domainMain.length <= 2
      ? `${domainMain[0] || '*'}*`
      : `${domainMain.slice(0, 2)}${'*'.repeat(Math.min(4, domainMain.length - 2))}`;
  return `${visibleLocal}@${maskedDomainMain}${domainRest ? `.${domainRest}` : ''}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildAccountOtpEmailContent(msg: EmailDeliveryMessage): {
  subject: string;
  text: string;
  html: string;
} {
  const greetingName = escapeHtml((msg.accountName || 'Thành viên Tami Chat').trim());
  const otpEsc = escapeHtml(msg.otpCode);
  const nowStr = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

  let subject = 'Mã xác thực OTP Tami Chat';
  let badgeTitle = 'Xác thực bảo mật tài khoản';
  let accentColor = '#ea580c';
  let warningText =
    'Nếu bạn không thực hiện yêu cầu này, hãy đổi mật khẩu ngay và liên hệ hỗ trợ Tami Chat.';
  let detailBlock = '';

  switch (msg.purpose) {
    case 'deactivate':
      subject = '[Tami Chat] Mã OTP xác nhận vô hiệu hóa tài khoản';
      badgeTitle = 'Yêu cầu vô hiệu hóa tài khoản';
      accentColor = '#d97706';
      detailBlock =
        'Tài khoản của bạn sẽ tạm thời được ẩn khỏi người dùng khác, đăng xuất khỏi mọi thiết bị và ngừng nhận tin nhắn/cuộc gọi mới. Dữ liệu vẫn được giữ nguyên để bạn kích hoạt lại bất cứ lúc nào (không kích hoạt xóa sau 30 ngày).';
      break;

    case 'delete_permanent':
      subject = '[Tami Chat - CẢNH BÁO] Mã OTP xác nhận XÓA VĨNH VIỄN tài khoản';
      badgeTitle = 'Cảnh báo xóa vĩnh viễn tài khoản';
      accentColor = '#dc2626';
      detailBlock =
        `Tài khoản của bạn sẽ được lên lịch xóa vĩnh viễn sau 30 ngày${
          msg.scheduledDeletionDateText ? ` (dự kiến hoàn tất: ${msg.scheduledDeletionDateText})` : ''
        }. Trong 30 ngày này, bạn vẫn có thể đăng nhập và xác thực email để hủy xóa. Sau khi thời hạn kết thúc và quá trình xóa hoàn tất, tài khoản sẽ KHÔNG THỂ khôi phục.`;
      break;

    case 'reactivate':
      subject = '[Tami Chat] Mã OTP kích hoạt lại tài khoản';
      badgeTitle = 'Kích hoạt lại tài khoản';
      accentColor = '#059669';
      detailBlock =
        'Xác minh mã OTP bên dưới để đưa tài khoản của bạn trở về trạng thái hoạt động bình thường trên Tami Chat.';
      break;

    case 'recover_delete':
      subject = '[Tami Chat] Mã OTP hủy xóa vĩnh viễn & khôi phục tài khoản';
      badgeTitle = 'Khôi phục tài khoản trong 30 ngày';
      accentColor = '#059669';
      detailBlock =
        'Xác minh mã OTP bên dưới để hủy lịch xóa vĩnh viễn và khôi phục toàn bộ quyền truy cập vào tài khoản Tami Chat của bạn.';
      break;
  }

  const text = [
    `Xin chào ${msg.accountName || 'bạn'},`,
    '',
    `${badgeTitle}`,
    detailBlock,
    '',
    `MÃ OTP CỦA BẠN: ${msg.otpCode}`,
    `Thời hạn hiệu lực: ${msg.expiresInMinutes} phút (chỉ sử dụng 1 lần).`,
    `Thời điểm gửi yêu cầu: ${nowStr} (GMT+7)`,
    '',
    warningText,
    '',
    'Trân trọng,',
    'Đội ngũ bảo mật Tami Chat',
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background:#0f1118;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f8fafc;">
  <div style="max-width:520px;margin:0 auto;background:#171b26;border:1px solid rgba(255,255,255,0.12);border-radius:20px;overflow:hidden;">
    <div style="padding:20px 24px;background:linear-gradient(135deg,${accentColor},#f59e0b);color:#ffffff;">
      <div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">Tami Chat Security</div>
      <h1 style="margin:6px 0 0;font-size:18px;font-weight:800;">${escapeHtml(badgeTitle)}</h1>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 12px;font-size:14px;color:#e2e8f0;">Xin chào <strong>${greetingName}</strong>,</p>
      <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#cbd5e1;">${escapeHtml(detailBlock)}</p>
      <div style="margin:20px 0;padding:18px;border-radius:16px;background:#0b0d14;border:1px solid rgba(255,255,255,0.12);text-align:center;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#94a3b8;margin-bottom:8px;">Mã xác thực OTP (1 lần)</div>
        <div style="font-size:32px;font-weight:900;letter-spacing:0.28em;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${otpEsc}</div>
        <div style="margin-top:8px;font-size:12px;color:#f59e0b;font-weight:600;">Có hiệu lực trong ${msg.expiresInMinutes} phút</div>
      </div>
      <p style="margin:0 0 10px;font-size:12px;color:#94a3b8;">Thời điểm yêu cầu: ${escapeHtml(nowStr)} (GMT+7)</p>
      <p style="margin:0;padding:12px 14px;border-radius:12px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);font-size:12px;line-height:1.5;color:#fecaca;">
        ${escapeHtml(warningText)} Tuyệt đối không chia sẻ mã OTP này với bất kỳ ai.
      </p>
    </div>
  </div>
</body>
</html>`.trim();

  return { subject, text, html };
}

export function createProductionEmailTransport(): EmailTransportAdapter {
  return {
    async sendOtpEmail(msg: EmailDeliveryMessage) {
      const { subject, text, html } = buildAccountOtpEmailContent(msg);
      const maskedTo = maskEmailAddress(msg.to);

      // 1. Resend API (preferred if configured)
      const resendKey = process.env.RESEND_API_KEY?.trim();
      const configuredFrom =
        process.env.SMTP_FROM?.trim() ||
        process.env.SMTP_USER?.trim() ||
        'Tami Chat Security <no-reply@tamichat.app>';

      if (resendKey) {
        try {
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: configuredFrom,
              to: [msg.to],
              subject,
              text,
              html,
            }),
          });
          const raw = await res.text().catch(() => '');
          let parsed: { id?: string; message?: string; error?: { message?: string } } = {};
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            // Keep raw
          }
          if (!res.ok) {
            throw new EmailDeliveryError(
              'EMAIL_SEND_FAILED',
              `Không thể gửi email OTP qua Resend (${res.status}): ${parsed?.message || parsed?.error?.message || raw.slice(0, 140)}`,
              502
            );
          }
          logServerEvent('account_otp_email_sent', {
            provider: 'resend',
            purpose: msg.purpose,
            to: maskedTo,
            messageId: parsed.id || null,
          });
          return { provider: 'resend', messageId: parsed.id };
        } catch (err) {
          if (err instanceof EmailDeliveryError) throw err;
          logServerError('account_otp_resend_error', err, { purpose: msg.purpose, to: maskedTo });
          throw new EmailDeliveryError(
            'EMAIL_SEND_FAILED',
            'Lỗi kết nối máy chủ gửi email OTP (Resend).',
            502
          );
        }
      }

      // 2. Nodemailer SMTP fallback
      const smtpHost = process.env.SMTP_HOST?.trim();
      const smtpUser = process.env.SMTP_USER?.trim();
      const smtpPass = process.env.SMTP_PASS?.trim();
      const smtpPort = Number(process.env.SMTP_PORT || 587);
      const smtpSecure =
        String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || smtpPort === 465;

      if (smtpHost && smtpUser && smtpPass) {
        try {
          const transporter = nodemailer.createTransport({
            host: smtpHost,
            port: Number.isFinite(smtpPort) ? smtpPort : 587,
            secure: smtpSecure,
            auth: {
              user: smtpUser,
              pass: smtpPass,
            },
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 12_000,
          });
          const info = await transporter.sendMail({
            from: process.env.SMTP_FROM?.trim() || smtpUser,
            to: msg.to,
            subject,
            text,
            html,
          });
          logServerEvent('account_otp_email_sent', {
            provider: 'smtp',
            purpose: msg.purpose,
            to: maskedTo,
            messageId: info.messageId || null,
          });
          return { provider: 'smtp', messageId: info.messageId };
        } catch (err: any) {
          logServerError('account_otp_smtp_error', err, { purpose: msg.purpose, to: maskedTo });
          throw new EmailDeliveryError(
            'EMAIL_SEND_FAILED',
            `Không thể gửi email OTP qua SMTP: ${err?.message || 'Lỗi kết nối SMTP.'}`,
            502
          );
        }
      }

      // 3. Fail closed: never allow unverified OTP bypass when no email provider is configured
      throw new EmailDeliveryError(
        'EMAIL_PROVIDER_NOT_CONFIGURED',
        'Máy chủ chưa cấu hình dịch vụ gửi email OTP (cần RESEND_API_KEY hoặc SMTP_HOST/SMTP_USER/SMTP_PASS).',
        503
      );
    },
  };
}
