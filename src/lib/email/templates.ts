// Email wording. Plain text, short sentences. Pure functions (see email.test.ts).
import type { Email } from "./index";

export function supplierApplicationReceived(p: { to: string; businessName: string }): Email {
  return {
    tag: "supplier-application-received",
    to: p.to,
    subject: "We've received your supplier application",
    text: [
      `Thanks for applying to join the Start My Business supplier panel as ${p.businessName}.`,
      "",
      "Our team will check your details. Once you're approved, you'll be able to receive requests for quotes from our customers.",
      "",
      "You can sign in at any time to see where your application is up to.",
      "",
      "Start My Business",
    ].join("\n"),
  };
}

export function staffNewSupplierApplication(p: { to: string; businessName: string; email: string; categories: string[] }): Email {
  return {
    tag: "staff-new-supplier-application",
    to: p.to,
    subject: `New supplier application: ${p.businessName}`,
    text: [
      `${p.businessName} (${p.email}) has applied to join the supplier panel.`,
      `Services: ${p.categories.length ? p.categories.join(", ") : "none chosen"}`,
      "",
      "Review it in the staff console under Suppliers.",
    ].join("\n"),
  };
}

// ---------- Procurement (Phase 1) ----------
// Each email says what happened and links to the page where the person acts on it.
const sign = ["", "Start My Business"];
const lines = (...l: (string | null | false)[]) => [...l.filter((x): x is string => typeof x === "string"), ...sign].join("\n");

export function rfqInvite(p: { to: string; title: string; category: string; deadline: string; link: string }): Email {
  return {
    tag: "rfq-invite",
    to: p.to,
    subject: `Request for quote: ${p.title}`,
    text: lines(
      `You've been asked to quote for "${p.title}" (${p.category}).`,
      `Quotes are due by ${p.deadline}.`,
      "",
      `Read the scope and send a fixed-price quote: ${p.link}`
    ),
  };
}

export function quoteReceived(p: { to: string; title: string; supplierName: string; link: string }): Email {
  return {
    tag: "quote-received",
    to: p.to,
    subject: `New quote for ${p.title}`,
    text: lines(`${p.supplierName} has sent a quote for "${p.title}".`, "", `Compare quotes: ${p.link}`),
  };
}

export function jobAwarded(p: { to: string; title: string; standard: boolean; link: string }): Email {
  return {
    tag: "job-awarded",
    to: p.to,
    subject: p.standard ? `New order: ${p.title}` : `You've won: ${p.title}`,
    text: lines(
      p.standard ? `You have a new order for "${p.title}" at the pre-agreed price.` : `Your quote for "${p.title}" has been accepted.`,
      "Mark each milestone complete in your portal as you deliver it.",
      "",
      `Open the job: ${p.link}`
    ),
  };
}

export function milestoneSubmitted(p: { to: string; title: string; milestone: string; link: string }): Email {
  return {
    tag: "milestone-submitted",
    to: p.to,
    subject: `Ready for review: ${p.milestone}`,
    text: lines(`The supplier has marked "${p.milestone}" complete on "${p.title}".`, "Accept it, or return it with a reason.", "", `Review it: ${p.link}`),
  };
}

export function milestoneReturned(p: { to: string; title: string; milestone: string; reason: string; link: string }): Email {
  return {
    tag: "milestone-returned",
    to: p.to,
    subject: `Returned for revision: ${p.milestone}`,
    text: lines(`The customer has returned "${p.milestone}" on "${p.title}".`, `Reason: ${p.reason}`, "", `Open the job: ${p.link}`),
  };
}

export function changeRaised(p: { to: string; title: string; from: "customer" | "supplier"; description: string; link: string }): Email {
  return {
    tag: "change-raised",
    to: p.to,
    subject: `Change request on ${p.title}`,
    text: lines(
      `The ${p.from === "customer" ? "client" : "supplier"} has raised a change request on "${p.title}":`,
      p.description,
      "",
      `Accept or reject it: ${p.link}`
    ),
  };
}

export function changeAnswered(p: { to: string; title: string; approved: boolean; link: string }): Email {
  return {
    tag: "change-answered",
    to: p.to,
    subject: `Change request ${p.approved ? "agreed" : "rejected"}: ${p.title}`,
    text: lines(
      p.approved ? `Your change request on "${p.title}" has been agreed. The price and dates are updated.` : `Your change request on "${p.title}" was rejected. The original price and dates stand.`,
      "",
      `Open it: ${p.link}`
    ),
  };
}

export function jobSignedOff(p: { to: string; title: string; link: string }): Email {
  return {
    tag: "job-signed-off",
    to: p.to,
    subject: `Signed off: ${p.title}`,
    text: lines(`The customer has signed off "${p.title}". Thank you.`, "Their ratings feed your scores on the platform.", "", `See the job: ${p.link}`),
  };
}

// ---------- Supplier compliance (Phase 2) ----------
export function supplierInvite(p: { to: string; businessName: string; link: string }): Email {
  return {
    tag: "supplier-invite",
    to: p.to,
    subject: "Join the Start My Business supplier panel",
    text: lines(
      `SMB has added ${p.businessName} to its supplier panel.`,
      "To start receiving requests for quotes, sign up with this email address, upload your insurance and registration documents, and accept the Supplier Code of Conduct.",
      "",
      `Sign up: ${p.link}`,
      "",
      "Questions? Reply to this email or write to compliance@startmybusiness.com."
    ),
  };
}

export function documentRejected(p: { to: string; document: string; reason: string; link: string }): Email {
  return {
    tag: "document-rejected",
    to: p.to,
    subject: `Please upload your ${p.document} again`,
    text: lines(`We couldn't accept your ${p.document}.`, `Reason: ${p.reason}`, "", `Upload it again: ${p.link}`),
  };
}

export function supplierApproved(p: { to: string; businessName: string; link: string }): Email {
  return {
    tag: "supplier-approved",
    to: p.to,
    subject: "You're on the Start My Business supplier panel",
    text: lines(
      `${p.businessName} is approved. You can now receive requests for quotes from our customers.`,
      "Keep your documents in date: we'll remind you before anything expires.",
      "",
      `Open your portal: ${p.link}`
    ),
  };
}

export function expiryReminder(p: { to: string; document: string; expiresOn: string; days: number; link: string }): Email {
  return {
    tag: "expiry-reminder",
    to: p.to,
    subject: `Your ${p.document} expires on ${p.expiresOn}`,
    text: lines(
      `Your ${p.document} expires on ${p.expiresOn}, in ${p.days} ${p.days === 1 ? "day" : "days"}.`,
      "Please upload the renewed certificate at least 14 days before it expires (Supplier Code of Conduct, 7.2).",
      "If it expires, you won't receive new requests for quotes for the services that need it until the renewal is verified.",
      "",
      `Upload it: ${p.link}`
    ),
  };
}

export function documentExpired(p: { to: string; document: string; expiresOn: string; services: string[]; link: string }): Email {
  return {
    tag: "document-expired",
    to: p.to,
    subject: `Your ${p.document} has expired: new jobs paused`,
    text: lines(
      `Your ${p.document} expired on ${p.expiresOn}.`,
      p.services.length ? `Until a renewal is uploaded and verified, you won't receive new requests for quotes for: ${p.services.join(", ")}.` : null,
      "Work you're already doing carries on as agreed.",
      "",
      `Upload the renewal: ${p.link}`
    ),
  };
}

export function staffDocumentExpired(p: { to: string; supplierName: string; document: string; expiresOn: string; link: string }): Email {
  return {
    tag: "staff-document-expired",
    to: p.to,
    subject: `Expired: ${p.supplierName}'s ${p.document}`,
    text: lines(`${p.supplierName}'s ${p.document} expired on ${p.expiresOn}. They're out of the matching pool for the services that need it.`, "", `Review: ${p.link}`),
  };
}

export function supplierSuspended(p: { to: string; reason: string; link: string }): Email {
  return {
    tag: "supplier-suspended",
    to: p.to,
    subject: "You've been suspended from new jobs",
    text: lines(
      "SMB has suspended you from receiving new requests for quotes (Supplier Code of Conduct, section 14).",
      `Reason: ${p.reason}`,
      "Work you're already doing carries on. You have 10 business days to respond: reply to this email or write to compliance@startmybusiness.com.",
      "",
      `Your portal: ${p.link}`
    ),
  };
}

export function supplierReinstated(p: { to: string; link: string }): Email {
  return {
    tag: "supplier-reinstated",
    to: p.to,
    subject: "You can receive new jobs again",
    text: lines("SMB has lifted your suspension. You can receive requests for quotes again.", "", `Your portal: ${p.link}`),
  };
}

// ---------- Accountant portal (Phase 7) ----------
export function accountantInvite(p: { to: string; practice: string; link: string; days: number }): Email {
  return {
    tag: "accountant-invite",
    to: p.to,
    subject: `You're invited to the Start My Business accountant portal for ${p.practice}`,
    text: lines(
      `Start My Business has set up ${p.practice} in the accountant portal, and invited you to join.`,
      "In the portal you can bring in your client list, ask clients to agree to a free health check, send them their results, and see the work they order through SMB.",
      "",
      `Accept the invitation: ${p.link}`,
      `The link works for ${p.days} days, for this email address only.`
    ),
  };
}

export function clientConsentRequest(p: { to: string; contactName: string | null; client: string; practice: string; link: string }): Email {
  return {
    tag: "client-consent-request",
    to: p.to,
    subject: `${p.practice} would like to run a free health check on ${p.client}`,
    text: lines(
      p.contactName ? `Hello ${p.contactName},` : "Hello,",
      "",
      `${p.practice} works with Start My Business (SMB) and would like us to run a free health check on ${p.client}.`,
      "We check public information, such as your Companies House record, and share the findings with your accountant.",
      "",
      "Nothing happens unless you agree. You don't need an account.",
      "",
      `Read what we'd check and give your answer: ${p.link}`
    ),
  };
}

export function clientResults(p: { to: string; contactName: string | null; client: string; practice: string; overall: number | null; findings: string[]; link: string }): Email {
  return {
    tag: "client-results",
    to: p.to,
    subject: `Your health check results for ${p.client}`,
    text: lines(
      p.contactName ? `Hello ${p.contactName},` : "Hello,",
      "",
      `${p.practice} has sent you the results of your free health check.`,
      p.overall != null ? `Health score: ${p.overall} out of 100.` : null,
      p.findings.length ? "" : null,
      p.findings.length ? "What to look at first:" : null,
      ...p.findings.map((f) => `- ${f}`),
      "",
      `See your full results, and join Start My Business free to act on them: ${p.link}`
    ),
  };
}
