"""TRAXIS email notification service.

Design rules (from the access-flow spec):
- ADMIN EMAIL LOOKUP and ACTUAL EMAIL DELIVERY are separate concerns.
- Business state is committed first; notifications are best-effort.
- A missing/failed email provider NEVER blocks or loses the request.
- Credentials come from env only (EMAIL_PROVIDER / EMAIL_FROM / EMAIL_API_KEY);
  never from the frontend and never hard-coded.
"""
from __future__ import annotations

import json
import logging
import os
import urllib.request

logger = logging.getLogger("traxis.email")

EMAIL_PROVIDER = os.environ.get("EMAIL_PROVIDER", "").strip().lower()   # resend | "" (none)
EMAIL_FROM = os.environ.get("EMAIL_FROM", "TRAXIS <no-reply@traxis.in>").strip()
EMAIL_API_KEY = os.environ.get("EMAIL_API_KEY", "").strip()

# Result: status is one of SENT / FAILED / NOT_CONFIGURED
class SendResult:
    __slots__ = ("status", "error")

    def __init__(self, status: str, error: str | None = None):
        self.status = status
        self.error = error

    def as_dict(self) -> dict:
        return {"notification_status": self.status, "notification_error": self.error}


def _deliver_resend(to: str, subject: str, body_html: str, body_text: str) -> SendResult:
    if not EMAIL_API_KEY:
        return SendResult("FAILED", "EMAIL_API_KEY not configured for provider=resend")
    payload = {
        "from": EMAIL_FROM,
        "to": [to],
        "subject": subject,
        "html": body_html,
        "text": body_text,
    }
    try:
        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Authorization": f"Bearer {EMAIL_API_KEY}",
                     "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            resp.read()
            return SendResult("SENT")
    except Exception as e:  # noqa: BLE001
        logger.warning("email delivery failed: %s", e)
        return SendResult("FAILED", f"resend error: {str(e)[:160]}")


def _deliver_dev(to: str, subject: str, body_text: str) -> SendResult:
    """Local-development fallback: never pretend it was sent; surface it loudly."""
    logger.info(
        "\n========== TRAXIS DEV EMAIL (NOT SENT — no EMAIL_PROVIDER) ==========\n"
        "TO: %s\nSUBJECT: %s\n\n%s\n===================================================================",
        to, subject, body_text,
    )
    return SendResult("NOT_CONFIGURED",
                      "EMAIL_PROVIDER not configured; message shown in server logs")


def send(to: str, subject: str, body_text: str, body_html: str | None = None) -> SendResult:
    to = (to or "").strip()
    if not to:
        return SendResult("FAILED", "missing recipient")
    if EMAIL_PROVIDER == "resend":
        return _deliver_resend(to, subject, body_html or body_text, body_text)
    if EMAIL_PROVIDER in ("console", "log", "dev"):
        return _deliver_dev(to, subject, body_text)
    return _deliver_dev(to, subject, body_text)  # unconfigured => dev fallback


# ------------------------------------------------------------------ templates
def access_request_notification(to_admin: str, org_name: str, applicant: str,
                                role: str, reason: str) -> SendResult:
    subject = f"[TRAXIS] {applicant} requested access to {org_name}"
    txt = (f"{applicant} requested access to {org_name} as {role}.\n"
           f"Reason: {reason}\n\nOpen Administration → Access Requests in TRAXIS "
           f"to approve or reject. If you cannot see it, ensure you hold access_requests.approve.")
    return send(to_admin, subject, txt)


def approval_notification(to_applicant: str, org_name: str, role: str) -> SendResult:
    subject = f"[TRAXIS] You now have access to {org_name}"
    return send(to_applicant, subject, f"Your request was approved. Role: {role}. Sign in to TRAXIS.")


def rejection_notification(to_applicant: str, org_name: str, reason: str | None) -> SendResult:
    subject = f"[TRAXIS] Access request for {org_name} was declined"
    return send(to_applicant, subject, f"Your request to join {org_name} was not approved.\n{reason or ''}")


def invitation_notification(to_email: str, org_name: str, token: str, dev_url: str | None = None) -> SendResult:
    link = dev_url or f"https://app.traxis.in/invite/{token}"
    subject = f"[TRAXIS] You're invited to {org_name}"
    return send(to_email, subject, f"Accept your invitation to {org_name}:\n{link}\nThis link expires in 7 days.")
