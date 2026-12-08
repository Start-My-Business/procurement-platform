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
