import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { Setting } from '../models/index.js';

let transporter = null;
let globalBranding = {
  appName: 'Laxika Enterprises',
  logoUrl: '',
  tagline: 'Trading * Distribution * Growth'
};

async function loadBranding() {
  try {
    const s = await Setting.findOne({ scope: 'PLATFORM' }).lean();
    if (s?.branding) globalBranding = s.branding;
  } catch {}
}
loadBranding();

function baseTemplate({ title, bodyHtml, ctaText, ctaUrl }) {
  let appName = globalBranding.appName;
  let tagline = globalBranding.tagline;
  if (!appName || appName === 'Business Sarthi') appName = 'Laxika Enterprises';
  if (!tagline || tagline === 'Driving Business Forward') tagline = 'Trading * Distribution * Growth';

  // Only use logoUrl if it is a clean HTTP/HTTPS URL (exclude base64 data URIs to prevent Gmail clipping)
  const validLogo = (globalBranding.logoUrl && globalBranding.logoUrl.startsWith('http')) ? globalBranding.logoUrl : null;

  return `
  <div style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f8fafc;padding:30px 15px;">
    <div style="max-width:580px;margin:auto;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.05);border:1px solid #e2e8f0;">
      <div style="background:#2563eb;padding:28px 24px;text-align:center;">
        ${validLogo ? `<img src="${validLogo}" alt="${appName}" style="max-height:50px;margin-bottom:10px;" /><br/>` : ''}
        <h1 style="color:#ffffff;margin:0;font-size:22px;font-weight:800;letter-spacing:-0.025em;">${appName}</h1>
        <p style="color:#bfdbfe;margin:4px 0 0 0;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1.5px;">${tagline}</p>
      </div>
      <div style="padding:32px 24px;">
        <h2 style="margin-top:0;color:#1e293b;font-size:18px;font-weight:700;">${title}</h2>
        <div style="color:#475569;font-size:15px;line-height:1.6;margin-top:14px;">${bodyHtml}</div>
        ${ctaUrl ? `
          <div style="margin-top:28px;text-align:center;">
            <a href="${ctaUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:600;font-size:15px;">${ctaText}</a>
          </div>` : ''}
      </div>
      <div style="padding:20px 24px;background:#f1f5f9;border-top:1px solid #e2e8f0;text-align:center;">
        <p style="margin:0;color:#94a3b8;font-size:12px;">
          © ${new Date().getFullYear()} ${appName}. All rights reserved.<br/>
          Trading * Distribution * Growth
        </p>
      </div>
    </div>
  </div>`;
}

export async function sendEmail({ from, to, subject, title, bodyHtml, ctaText, ctaUrl, attachments }) {
  const html = baseTemplate({ title: title || subject, bodyHtml, ctaText, ctaUrl });

  const defaultFrom = 'Laxika Enterprises <onboarding@laxikaenterprises.com.np>';
  const fromEmail = from || process.env.EMAIL_FROM || defaultFrom;

  // --- METHOD 1: RESEND API (Primary for Architecture) ---
  const RESEND_API_KEY = process.env.RESEND_API_KEY;

  if (RESEND_API_KEY) {
    try {
      const formattedAttachments = attachments?.map(a => ({
        filename: a.filename,
        content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : a.content
      }));

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${RESEND_API_KEY}`
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [to],
          subject: subject,
          html,
          attachments: formattedAttachments?.length ? formattedAttachments : undefined,
        })
      });
      const result = await response.json();
      if (response.ok) {
        console.log(`📧 Email sent via Resend API from ${fromEmail} to ${to}`);
        return result;
      }
      console.error(`❌ Resend Error: ${result.message}`);
    } catch (e) {
      console.error(`📧 Resend failed:`, e.message);
    }
  }

  // --- METHOD 2: SMTP FALLBACK ---
  if (env.smtp.user && env.smtp.pass) {
    try {
      if (!transporter) {
        const isGmail = env.smtp.host?.includes('gmail.com') || env.smtp.user?.includes('gmail.com');
        transporter = nodemailer.createTransport({
          host: env.smtp.host,
          port: env.smtp.port,
          secure: env.smtp.secure,
          auth: {
            user: env.smtp.user,
            pass: env.smtp.pass,
          },
          service: isGmail ? 'gmail' : undefined,
          tls: { rejectUnauthorized: false }
        });
      }

      const info = await transporter.sendMail({
        from: fromEmail,
        to,
        subject,
        html,
        attachments: attachments?.map(a => ({ filename: a.filename, content: a.content })),
      });

      console.log(`📧 Email sent via SMTP: ${info.messageId}`);
      return info;
    } catch (e) {
      console.error(`📧 SMTP failed:`, e.message);
    }
  }
        from: env.smtp.from || 'Laxika Enterprises <accounts@laxikaenterprises.com.np>',
        to,
        subject,
        html,
        attachments: attachments?.map(a => ({ filename: a.filename, content: a.content })),
      });

      console.log(`📧 Email sent via SMTP: ${info.messageId}`);
      return info;
    } catch (e) {
      console.error(`📧 SMTP failed:`, e.message);
    }
  }

  console.warn(`📧 [email skipped] No SMTP credentials or Resend API Key found.`);
}

export const emails = {
  companyCreated: (to, { companyName, ownerEmail, tempPassword }) =>
    sendEmail({
      to,
      subject: 'Welcome to Laxika Enterprises 🎉',
      title: `Your company workspace is ready`,
      bodyHtml: `Hi there!<br/><br/>
        An account for <b>${companyName}</b> has been created on Laxika Enterprises.<br/><br/>
        <b>Login Email:</b> ${ownerEmail}<br/>
        <b>Temporary Password:</b> <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px;font-weight:bold;">${tempPassword}</code><br/><br/>
        For security reasons, you will be required to change this password upon your first login.`,
      ctaText: 'Login to Dashboard',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  stockistCreated: (to, { stockistName, ownerEmail, tempPassword }) =>
    sendEmail({
      to,
      subject: 'Welcome to Laxika Enterprises 🎉',
      title: `Your Stockist workspace is ready`,
      bodyHtml: `Hi there!<br/><br/>
        An account for Stockist <b>${stockistName}</b> has been created on Laxika Enterprises.<br/><br/>
        <b>Login Email:</b> ${ownerEmail}<br/>
        <b>Temporary Password:</b> <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px;font-weight:bold;">${tempPassword}</code><br/><br/>
        For security reasons, you will be required to change this password upon your first login.`,
      ctaText: 'Login to Dashboard',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  staffCreated: (to, { name, companyName, tempPassword }) =>
    sendEmail({
      to,
      subject: 'Welcome to Laxika Enterprises',
      title: `Welcome aboard, ${name}!`,
      bodyHtml: `Your account for <b>${companyName}</b> has been successfully created.<br/><br/>
        <b>Username/Email:</b> ${to}<br/>
        <b>Temporary Password:</b> <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px;font-weight:bold;">${tempPassword}</code><br/><br/>
        Please login using the link below and update your password immediately.`,
      ctaText: 'Open Staff Panel',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  passwordReset: (to, { name, resetUrl }) =>
    sendEmail({
      to,
      subject: 'Reset Your Password',
      title: `Password Reset Request`,
      bodyHtml: `Hi ${name},<br/><br/>
        We received a request to reset your Laxika Enterprises password. Click the button below to choose a new one.<br/><br/>
        This link will expire in <b>5 minutes</b>.`,
      ctaText: 'Reset Password',
      ctaUrl: resetUrl,
    }),

  passwordResetSuccess: (to, { name }) =>
    sendEmail({
      to,
      subject: 'Your Password Has Been Updated',
      title: 'Security Alert: Password Changed',
      bodyHtml: `Hi ${name},<br/><br/>
        This is to confirm that the password for your Laxika Enterprises account was successfully updated on <b>${new Date().toLocaleString()}</b>.<br/><br/>
        If you did not perform this action, please contact support immediately to lock your account.`,
    }),

  packageAssigned: (to, { companyName, packageName }) =>
    sendEmail({
      to,
      subject: 'Subscription Plan Updated',
      title: 'Package Successfully Assigned',
      bodyHtml: `Hello,<br/><br/>
        We are pleased to inform you that your company <b>${companyName}</b> has been moved to the <b>${packageName}</b> plan.<br/><br/>
        Your new features and limits are now active.`,
      ctaText: 'View Package Details',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  saleSubmitted: (to, { staffName, productName, amount, quantity }) =>
    sendEmail({
      to,
      subject: 'New Sale Recorded',
      title: 'Sale Submission Notification',
      bodyHtml: `A new sale has been submitted by <b>${staffName}</b>.<br/><br/>
        <b>Product:</b> ${productName}<br/>
        <b>Quantity:</b> ${quantity}<br/>
        <b>Total Amount:</b> NPR ${amount.toLocaleString()}`,
      ctaText: 'View Sales Report',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  leaveDecision: (to, { name, status, type, fromDate, toDate, note }) =>
    sendEmail({
      to,
      subject: `Leave Request ${status}`,
      title: `Your Leave Request was ${status}`,
      bodyHtml: `Hi ${name},<br/><br/>
        Your request for <b>${type}</b> leave from <b>${fromDate}</b> to <b>${toDate}</b> has been <b>${status.toLowerCase()}</b>.<br/><br/>
        ${note ? `<b>Reviewer's Note:</b> ${note}` : ''}`,
      ctaText: 'View Leave Status',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  payrollGenerated: (to, { name, month, netSalary, currency }) =>
    sendEmail({
      to,
      subject: `Salary Slip - ${month}`,
      title: 'Monthly Payroll Ready',
      bodyHtml: `Hi ${name},<br/><br/>
        Your salary slip for <b>${month}</b> has been generated.<br/><br/>
        <b>Net Payable:</b> ${currency} ${netSalary.toLocaleString()}<br/><br/>
        You can download the full PDF slip from the employee dashboard.`,
      ctaText: 'View Payroll',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  staffRoleChanged: (to, { name, oldPosition, newPosition, effectiveDate, remarks }) =>
    sendEmail({
      to,
      subject: 'Position Update Notification',
      title: 'Official Designation Update',
      bodyHtml: `Hi ${name},<br/><br/>
        This email is to formally notify you of a change in your official designation/position.<br/><br/>
        <table style="width:100%;border-collapse:collapse;margin:20px 0;font-size:14px;">
          <tr><td style="padding:8px 0;color:#64748b;">Previous Position:</td><td style="padding:8px 0;font-weight:600;">${oldPosition}</td></tr>
          <tr><td style="padding:8px 0;color:#64748b;">New Position:</td><td style="padding:8px 0;font-weight:600;color:#2563eb;">${newPosition}</td></tr>
          <tr><td style="padding:8px 0;color:#64748b;">Effective Date:</td><td style="padding:8px 0;font-weight:600;">${effectiveDate}</td></tr>
        </table>
        ${remarks ? `<p><b>Remarks:</b> ${remarks}</p>` : ''}<br/>
        Thank you for your valuable contribution to the team.`,
    }),

  deviceResetRequested: (to, { ownerName, staffName, staffEmail }) =>
    sendEmail({
      to,
      subject: 'Device Reset Request - Security Action Required',
      title: 'Action Required: Device Reset',
      bodyHtml: `Hi ${ownerName},<br/><br/>
        An employee, <b>${staffName}</b> (${staffEmail}), has requested a device reset for their account.<br/><br/>
        For security reasons, they cannot login from a new device until you authorize this reset from the employee management panel.<br/><br/>
        If you authorize this, they will be able to register their next login device as their new primary device.`,
      ctaText: 'Open Employee Management',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  newInquiryNotification: (to, { name, email, phone, companyName, subject, message }) =>
    sendEmail({
      to,
      subject: `New Website Inquiry: ${subject}`,
      title: 'New Website Inquiry Received',
      bodyHtml: `A new inquiry has been submitted through the website contact form.<br/><br/>
        <b>Name:</b> ${name}<br/>
        <b>Email:</b> ${email}<br/>
        <b>Phone:</b> ${phone || 'N/A'}<br/>
        <b>Company:</b> ${companyName || 'N/A'}<br/>
        <b>Subject:</b> ${subject}<br/>
        <b>Message:</b><br/>${message}<br/><br/>
        Please login to the Super Admin panel to manage this inquiry.`,
      ctaText: 'View Inquiry',
      ctaUrl: `${env.clientUrl}/login`, // Ideally deep link to inquiry
    }),

  inquiryConfirmation: (to, { name }) =>
    sendEmail({
      to,
      subject: 'Thank you for contacting Laxika Enterprises',
      title: `Hello ${name},`,
      bodyHtml: `Thank you for your interest in Laxika Enterprises. We have received your inquiry and our team will review it shortly.`,
    }),

  inquiryReply: (to, { name, subject, message }) =>
    sendEmail({
      to,
      subject: `Re: ${subject} - Laxika Enterprises Support`,
      title: `Update on your inquiry`,
      bodyHtml: `Hi ${name},<br/><br/>Our team has responded to your inquiry:<br/><br/>
        <div style="background:#f1f5f9;padding:16px;border-radius:8px;">${message}</div>`,
    }),

  newTicketNotification: (to, { ticketNumber, subject, category, priority, companyName }) =>
    sendEmail({
      to,
      subject: `New Support Ticket: ${ticketNumber}`,
      title: 'New Support Ticket Created',
      bodyHtml: `A new support ticket has been created.<br/><br/>
        <b>Ticket #:</b> ${ticketNumber}<br/>
        <b>Company:</b> ${companyName}<br/>
        <b>Category:</b> ${category}<br/>
        <b>Priority:</b> ${priority}<br/>
        <b>Subject:</b> ${subject}<br/><br/>
        Please login to the Super Admin panel to manage this ticket.`,
      ctaText: 'View Ticket',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  ticketReplyNotification: (to, { ticketNumber, subject, message }) =>
    sendEmail({
      to,
      subject: `Update on Ticket ${ticketNumber}: ${subject}`,
      title: 'New Support Response',
      bodyHtml: `Hi there,<br/><br/>There is a new response to your support ticket <b>${ticketNumber}</b>:<br/><br/>
        <div style="background:#f1f5f9;padding:16px;border-radius:8px;">${message}</div>`,
      ctaText: 'View Full Conversation',
      ctaUrl: `${env.clientUrl}/login`,
    }),

  outletCreated: (to, { outletName, contactPerson, phone, companyName }) =>
    sendEmail({
      from: 'Laxika Enterprises <onboarding@laxikaenterprises.com.np>',
      to,
      subject: `Welcome to Laxika Enterprises Family! 🎉`,
      title: `Welcome to the Laxika Enterprises Family!`,
      bodyHtml: `Dear <b>${contactPerson || outletName}</b>,<br/><br/>
        We are thrilled to welcome <b>${outletName}</b> into the <b>Laxika Enterprises</b> family as an official authorized partner.<br/><br/>
        <div style="background:#f8fafc;border-left:4px solid #2563eb;padding:16px;border-radius:8px;margin:20px 0;">
          <b>Outlet Name:</b> ${outletName}<br/>
          <b>Contact Person:</b> ${contactPerson || 'N/A'}<br/>
          <b>Phone:</b> ${phone || 'N/A'}<br/>
          <b>Partnered With:</b> ${companyName || 'Laxika Enterprises'}
        </div>
        Our team is dedicated to providing you with premium quality products, timely order fulfillment, and dedicated support for continuous mutual growth.<br/><br/>
        If you have any questions or need immediate assistance, please feel free to reach out to our team.<br/><br/>
        <i>Trading * Distribution * Growth</i>`,
      ctaText: 'Visit Laxika Enterprises',
      ctaUrl: env.clientUrl,
    }),

  monthlyLedger: (to, { outletName, monthYear, companyName, pdfBuffer }) =>
    sendEmail({
      from: 'Laxika Enterprises Accounts <accounts@laxikaenterprises.com.np>',
      to,
      subject: `Monthly Account Statement (${monthYear}) - ${outletName}`,
      title: `Monthly Transaction Ledger — ${monthYear}`,
      bodyHtml: `Dear Partner,<br/><br/>
        Please find attached the official monthly transaction ledger and account statement for <b>${outletName}</b> for the period of <b>${monthYear}</b>.<br/><br/>
        The attached PDF statement includes an itemized breakdown of all <b>Sales Bills</b>, <b>Payments Recorded</b>, and <b>Sales Returns</b> along with your closing balance.<br/><br/>
        If you notice any discrepancies or have payment queries, please contact our accounts department.<br/><br/>
        Thank you for being a valued partner of <b>${companyName || 'Laxika Enterprises'}</b>.`,
      attachments: pdfBuffer ? [{ filename: `Ledger_${outletName.replace(/\s+/g, '_')}_${monthYear.replace(/\s+/g, '_')}.pdf`, content: pdfBuffer }] : []
    }),
};
